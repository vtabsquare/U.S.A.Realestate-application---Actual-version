import { createFileRoute } from "@tanstack/react-router";

import {
  adminApproveAiOnboardingFn,
  adminGetAiOnboardingDocumentUrlFn,
  adminGetDocumentUrlServerFn,
  adminListAiOnboardingApplicationsFn,
  adminListSignedAgreementsServerFn,
  adminManageRolesServerFn,
  adminManageUsersServerFn,
  adminRejectAiOnboardingFn,
  adminReviewIdentityServerFn,
  adminTriggerRegionalSyncFn,
  completeFirstTimePasswordFn,
  ensureScheduledRegionalSyncFn,
  extractAndVerifyIdDocumentFn,
  getAgreementPdfServerFn,
  registerWithBrevoServerFn,
  requestFirstTimeOtpFn,
  requestPasswordResetBrevoServerFn,
  resendVerificationBrevoServerFn,
  submitAiOnboardingApplicationFn,
  submitIdentityServerFn,
  verifyFirstTimeOtpAndRedirectFn,
} from "@/lib/server-actions";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function bearerToken(request: Request): string {
  const auth = request.headers.get("authorization") ?? "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

export const Route = createFileRoute("/api/mobile/$action")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const action = params.action;
        try {
          if (action === "extract-id") {
            const formData = await request.formData();
            const res = await extractAndVerifyIdDocumentFn({ data: formData });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "submit-identity") {
            const token = bearerToken(request);
            const formData = await request.formData();
            if (token && !formData.get("accessToken")) {
              formData.set("accessToken", token);
            }
            const res = await submitIdentityServerFn({ data: formData });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "regional-sync") {
            const res = await ensureScheduledRegionalSyncFn();
            return jsonResponse(res, 200);
          }

          const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

          if (action === "register") {
            const res = await registerWithBrevoServerFn({
              data: body as Parameters<typeof registerWithBrevoServerFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          const origin = new URL(request.url).origin;

          if (action === "resend-verification") {
            const res = await resendVerificationBrevoServerFn({
              data: { email: String(body["email"] ?? ""), origin },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "request-password-reset") {
            const res = await requestPasswordResetBrevoServerFn({
              data: { email: String(body["email"] ?? ""), origin },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "agreement-pdf") {
            const accessToken = bearerToken(request) || String(body["accessToken"] ?? "");
            const targetUserId = body["targetUserId"] ? String(body["targetUserId"]) : undefined;
            const res = await getAgreementPdfServerFn({
              data: targetUserId ? { accessToken, targetUserId } : { accessToken },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "submit-ai-onboarding") {
            const res = await submitAiOnboardingApplicationFn({
              data: body as Parameters<typeof submitAiOnboardingApplicationFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "request-first-time-otp") {
            const res = await requestFirstTimeOtpFn({
              data: { email: String(body["email"] ?? "") },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "verify-first-time-otp") {
            const res = await verifyFirstTimeOtpAndRedirectFn({
              data: {
                email: String(body["email"] ?? ""),
                token: String(body["token"] ?? ""),
              },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "complete-first-time-password") {
            const accessToken = bearerToken(request) || String(body["accessToken"] ?? "");
            const res = await completeFirstTimePasswordFn({
              data: {
                accessToken,
                password: String(body["password"] ?? ""),
                confirmPassword: String(body["confirmPassword"] ?? ""),
              },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          const adminAccessToken = bearerToken(request) || String(body["accessToken"] ?? "");

          if (action === "admin-ai-list") {
            const res = await adminListAiOnboardingApplicationsFn({ data: { accessToken: adminAccessToken } });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-ai-doc-url") {
            const res = await adminGetAiOnboardingDocumentUrlFn({
              data: { accessToken: adminAccessToken, applicationId: String(body["applicationId"] ?? "") },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-ai-approve") {
            const res = await adminApproveAiOnboardingFn({
              data: { accessToken: adminAccessToken, applicationId: String(body["applicationId"] ?? "") },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-ai-reject") {
            const res = await adminRejectAiOnboardingFn({
              data: {
                accessToken: adminAccessToken,
                applicationId: String(body["applicationId"] ?? ""),
                reason: String(body["reason"] ?? ""),
              },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-doc-url") {
            const res = await adminGetDocumentUrlServerFn({
              data: { accessToken: adminAccessToken, documentId: String(body["documentId"] ?? "") },
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-identity-review") {
            const res = await adminReviewIdentityServerFn({
              data: { ...body, accessToken: adminAccessToken } as Parameters<typeof adminReviewIdentityServerFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-agreements-list") {
            const res = await adminListSignedAgreementsServerFn({ data: { accessToken: adminAccessToken } });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-users-manage") {
            const res = await adminManageUsersServerFn({
              data: { ...body, accessToken: adminAccessToken } as Parameters<typeof adminManageUsersServerFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-roles-manage") {
            const res = await adminManageRolesServerFn({
              data: { ...body, accessToken: adminAccessToken } as Parameters<typeof adminManageRolesServerFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          if (action === "admin-regional-sync") {
            const res = await adminTriggerRegionalSyncFn({
              data: { ...body, accessToken: adminAccessToken } as Parameters<typeof adminTriggerRegionalSyncFn>[0]["data"],
            });
            return jsonResponse(res, res && "error" in res ? 400 : 200);
          }

          return jsonResponse({ error: `Unknown mobile action: ${action}` }, 404);
        } catch (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : "Unexpected mobile API error." },
            500,
          );
        }
      },
    },
  },
});
