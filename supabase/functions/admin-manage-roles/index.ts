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
    if (!roles.includes("super_admin")) {
      return jsonResponse({ error: "Forbidden: Super Admin authorization required" }, 403);
    }

    const body = (await req.json()) as {
      operation?: "list_admins" | "assign_role" | "revoke_role" | "set_browsing_policy";
      email?: string;
      role?: "admin" | "super_admin";
      requireVerifiedId?: boolean;
    };

    if (body.operation === "list_admins") {
      const { data: roleRows, error } = await adminClient
        .from("user_roles")
        .select(
          "user_id, assigned_at, roles!inner(code), profiles!user_roles_user_id_fkey(full_legal_name, display_name, email)",
        )
        .in("roles.code", ["admin", "super_admin"])
        .is("revoked_at", null)
        .order("assigned_at", { ascending: true });

      if (error) {
        return jsonResponse({ error: "Failed to list admin roles" }, 500);
      }

      const normalized = (roleRows ?? []).map((r: Record<string, unknown>) => {
        const roleObj = r["roles"] as { code?: string } | Array<{ code?: string }> | undefined;
        const code = Array.isArray(roleObj) ? roleObj[0]?.code : roleObj?.code;
        return {
          user_id: r["user_id"],
          assigned_at: r["assigned_at"],
          role: code ?? "admin",
          profiles: r["profiles"],
        };
      });

      return jsonResponse({ admins: normalized });
    }

    if (body.operation === "assign_role" || body.operation === "revoke_role") {
      const targetEmail = body.email?.trim().toLowerCase();
      const targetRole = body.role;
      if (!targetEmail || (targetRole !== "admin" && targetRole !== "super_admin")) {
        return jsonResponse({ error: "Valid email and role (admin or super_admin) required" }, 400);
      }

      const [{ data: targetProfile }, { data: roleRow }] = await Promise.all([
        adminClient.from("profiles").select("id, email").ilike("email", targetEmail).single(),
        adminClient.from("roles").select("id, code").eq("code", targetRole).single(),
      ]);

      if (!targetProfile) {
        return jsonResponse({ error: "No registered user found with that email address" }, 404);
      }
      if (!roleRow) {
        return jsonResponse({ error: `Role ${targetRole} is not configured in roles table` }, 500);
      }

      if (body.operation === "assign_role") {
        const { data: activeExisting } = await adminClient
          .from("user_roles")
          .select("user_id")
          .eq("user_id", targetProfile.id)
          .eq("role_id", roleRow.id)
          .is("revoked_at", null)
          .limit(1);

        if (!activeExisting || activeExisting.length === 0) {
          const { error: insErr } = await adminClient.from("user_roles").insert({
            user_id: targetProfile.id,
            role_id: roleRow.id,
            assigned_by: user.id,
            assigned_at: new Date().toISOString(),
            revoked_at: null,
          });
          if (insErr) {
            return jsonResponse({ error: "Failed to assign role" }, 500);
          }
        }
        return jsonResponse({ ok: true, message: `Assigned ${targetRole} to ${targetProfile.email}` });
      } else {
        if (targetProfile.id === user.id && targetRole === "super_admin") {
          return jsonResponse({ error: "You cannot revoke your own super_admin role." }, 400);
        }
        const { error: revErr } = await adminClient
          .from("user_roles")
          .update({ revoked_at: new Date().toISOString() })
          .eq("user_id", targetProfile.id)
          .eq("role_id", roleRow.id);
        if (revErr) {
          return jsonResponse({ error: "Failed to revoke role" }, 500);
        }
        return jsonResponse({ ok: true, message: `Revoked ${targetRole} from ${targetProfile.email}` });
      }
    }

    if (body.operation === "set_browsing_policy") {
      const enabled = Boolean(body.requireVerifiedId);
      const { error: setErr } = await adminClient
        .from("app_settings")
        .upsert({
          key: "require_verified_id_for_browsing",
          value_json: { enabled },
          updated_by: user.id,
        });
      if (setErr) {
        return jsonResponse({ error: "Failed to update browsing policy" }, 500);
      }
      return jsonResponse({ ok: true, requireVerifiedId: enabled });
    }

    return jsonResponse({ error: "Unsupported operation" }, 400);
  } catch (error) {
    console.error("admin-manage-roles error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ error: "Role management action failed" }, 500);
  }
});
