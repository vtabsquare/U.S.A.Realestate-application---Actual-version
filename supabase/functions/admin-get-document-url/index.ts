import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAuthenticatedUser, getServiceClient, getUserRoles } from "../_shared/supabase-admin.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    const adminClient = getServiceClient();
    const roles = await getUserRoles(adminClient, user.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return jsonResponse({ error: "Forbidden: Reviewer authorization required" }, 403);
    }

    const { documentId } = (await req.json()) as { documentId?: string };
    if (!documentId) {
      return jsonResponse({ error: "documentId is required" }, 400);
    }

    const { data: doc, error: docErr } = await adminClient
      .from("identity_documents")
      .select("id, storage_path, document_side, mime_type")
      .eq("id", documentId)
      .single();

    if (docErr || !doc) {
      return jsonResponse({ error: "Document not found" }, 404);
    }

    // Generate short-lived (60 second) signed URL; NEVER log the signed URL
    const { data: signed, error: signErr } = await adminClient.storage
      .from("identity-documents")
      .createSignedUrl(doc.storage_path, 60);

    if (signErr || !signed?.signedUrl) {
      return jsonResponse({ error: "Failed to generate temporary document view URL" }, 500);
    }

    return jsonResponse({
      signedUrl: signed.signedUrl,
      expiresInSeconds: 60,
      documentSide: doc.document_side,
      mimeType: doc.mime_type,
    });
  } catch (error) {
    console.error("admin-get-document-url error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ error: "Failed to fetch document access URL" }, 500);
  }
});
