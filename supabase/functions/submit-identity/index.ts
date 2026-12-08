import { buildBrandedEmailHtml, sendBrevoEmail } from "../_shared/brevo.ts";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAuthenticatedUser, getServiceClient } from "../_shared/supabase-admin.ts";

const REQUIRED_SIDES_BY_TYPE: Record<string, string[]> = {
  us_drivers_license: ["front", "back"],
  us_state_id: ["front", "back"],
  us_passport: ["identity_page"],
  us_passport_card: ["front", "back"],
  permanent_resident_card: ["front", "back"],
};

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function detectImageFormat(bytes: Uint8Array): { mime: "image/jpeg" | "image/png" | "image/webp"; ext: string } | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    const formData = await req.formData();
    const documentType = String(formData.get("documentType") ?? "").trim();
    const attestationConfirmed = String(formData.get("attestationConfirmed") ?? "") === "true";

    const requiredSides = REQUIRED_SIDES_BY_TYPE[documentType];
    if (!requiredSides) {
      return jsonResponse({ error: "Unsupported government ID document type" }, 400);
    }
    if (!attestationConfirmed) {
      return jsonResponse({ error: "Identity attestation confirmation is required" }, 400);
    }

    const adminClient = getServiceClient();

    // Prevent submitting another duplicate while already verified or actively pending_review/under_review
    const { data: existingSubs } = await adminClient
      .from("identity_submissions")
      .select("id, status")
      .eq("user_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(1);

    const latestSub = existingSubs?.[0];
    if (latestSub && ["pending_review", "under_review", "verified"].includes(latestSub.status)) {
      return jsonResponse(
        { error: `Cannot submit new documents while current verification status is ${latestSub.status}.` },
        409,
      );
    }

    const validatedFiles: Array<{
      side: string;
      bytes: Uint8Array;
      mime: "image/jpeg" | "image/png" | "image/webp";
      ext: string;
      sha256: string;
    }> = [];

    for (const side of requiredSides) {
      const fileEntry = formData.get(side);
      if (!(fileEntry instanceof File)) {
        return jsonResponse({ error: `Missing required document image for side: ${side}` }, 400);
      }
      if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_SIZE_BYTES) {
        return jsonResponse({ error: `File for ${side} exceeds 10 MB limit or is empty` }, 400);
      }
      const allowedDeclaredMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
      if (fileEntry.type && !allowedDeclaredMimes.includes(fileEntry.type.toLowerCase())) {
        return jsonResponse({ error: `Unsupported file type for ${side}. Use JPEG, PNG, or WebP.` }, 400);
      }

      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const detected = detectImageFormat(bytes);
      if (!detected) {
        return jsonResponse(
          { error: `Invalid image content for ${side}. File signature must be JPEG, PNG, or WebP.` },
          400,
        );
      }

      const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
      const sha256 = Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      validatedFiles.push({
        side,
        bytes,
        mime: detected.mime,
        ext: detected.ext,
        sha256,
      });
    }

    // Create submission strictly in pending_review status
    const submissionId = crypto.randomUUID();
    const { data: submission, error: subErr } = await adminClient
      .from("identity_submissions")
      .insert({
        id: submissionId,
        user_id: user.id,
        document_type: documentType,
        status: "pending_review",
        attestation_confirmed: true,
      })
      .select()
      .single();

    if (subErr || !submission) {
      return jsonResponse({ error: "Failed to record identity submission" }, 500);
    }

    const uploadedPaths: string[] = [];

    try {
      for (const file of validatedFiles) {
        const objectPath = `${user.id}/${submissionId}/${crypto.randomUUID()}.${file.ext}`;
        const { error: uploadErr } = await adminClient.storage
          .from("identity-documents")
          .upload(objectPath, file.bytes, {
            contentType: file.mime,
            upsert: false,
          });

        if (uploadErr) {
          throw new Error(`Private storage upload failed for ${file.side}`);
        }
        uploadedPaths.push(objectPath);

        const { error: docErr } = await adminClient.from("identity_documents").insert({
          submission_id: submissionId,
          user_id: user.id,
          document_side: file.side,
          storage_path: objectPath,
          mime_type: file.mime,
          file_size_bytes: file.bytes.length,
          sha256_hash: file.sha256,
        });

        if (docErr) {
          throw new Error(`Document metadata insert failed for ${file.side}`);
        }
      }

      await adminClient.from("identity_review_audit").insert({
        submission_id: submissionId,
        reviewer_id: null,
        previous_status: latestSub?.status ?? "not_started",
        new_status: "pending_review",
        reason: "User submitted government ID for manual review.",
      });
    } catch (innerErr) {
      if (uploadedPaths.length > 0) {
        await adminClient.storage.from("identity-documents").remove(uploadedPaths);
      }
      await adminClient.from("identity_submissions").delete().eq("id", submissionId);
      throw innerErr;
    }

    // Send confirmation via Brevo without logging sensitive payloads
    if (user.email) {
      const siteUrl = Deno.env.get("SITE_URL")?.trim() || "http://localhost:3000";
      const statusUrl = `${new URL(siteUrl).origin}/onboarding/identity`;
      await sendBrevoEmail({
        toEmail: user.email,
        subject: "Your government ID submission is Pending Review | OpenBid",
        htmlContent: buildBrandedEmailHtml(
          "Identity Submission Received",
          [
            "We have received your government ID submission. Your current verification status is Pending Review.",
            "An authorized reviewer will manually inspect your submission. Property browsing remains restricted until verification is approved.",
          ],
          "Check Verification Status",
          statusUrl,
        ),
        textContent: `Identity Submission Received. Status: Pending Review. View status at ${statusUrl}`,
      }).catch((err) => {
        console.warn("Brevo confirmation email warning:", err instanceof Error ? err.message : "unknown");
      });
    }

    return jsonResponse({ submission }, 201);
  } catch (error) {
    console.error("submit-identity error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ error: "Identity submission failed" }, 500);
  }
});
