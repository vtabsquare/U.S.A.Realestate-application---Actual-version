import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getAuthenticatedUser(req: Request): Promise<{ id: string; email?: string } | null> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!url || !anonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) {
    return null;
  }
  return { id: data.user.id, email: data.user.email };
}

export async function getUserRoles(adminClient: SupabaseClient, userId: string): Promise<string[]> {
  const { data, error } = await adminClient
    .from("user_roles")
    .select("revoked_at, roles!inner(code)")
    .eq("user_id", userId)
    .is("revoked_at", null);

  if (error || !data) {
    return [];
  }

  const codes: string[] = [];
  for (const row of data as Array<{ roles?: { code?: string } | Array<{ code?: string }> }>) {
    if (Array.isArray(row.roles)) {
      for (const r of row.roles) {
        if (r.code) codes.push(r.code);
      }
    } else if (row.roles?.code) {
      codes.push(row.roles.code);
    }
  }
  return codes;
}
