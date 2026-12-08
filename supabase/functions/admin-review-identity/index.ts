import { buildBrandedEmailHtml, sendBrevoEmail } from "../_shared/brevo.ts";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAuthenticatedUser, getServiceClient, getUserRoles } from "../_shared/supabase-admin.ts";

type ReviewAction = "start_review" | "approve" | "request_resubmission" | "reject" | "escalate";

const ACTION_TO_STATUS: Record<ReviewAction, string> = {
  start_review: "under_review",
  approve: "verified",
  request_resubmission: "needs_resubmission",
  reject: "rejected",
  escalate: "escalated",
};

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

    const body = (await req.json()) as {
      submissionId?: string;
      action?: ReviewAction;
      reason?: string;
      userInstructions?: string;
      internalNotes?: string;
    };

    const submissionId = body.submissionId?.trim();
    const action = body.action;
    const reason = body.reason?.trim() || null;
    const userInstructions = body.userInstructions?.trim() || null;
    const internalNotes = body.internalNotes?.trim() || null;

    if (!submissionId || !action || !(action in ACTION_TO_STATUS)) {
      return jsonResponse({ error: "Invalid submissionId or review action" }, 400);
    }

    if (
      (action === "request_resubmission" || action === "reject" || action === "escalate") &&
      (!reason || reason.length < 5)
    ) {
      return jsonResponse({ error: "A decision reason (at least 5 characters) is required." }, 400);
    }

    if (action === "request_resubmission" && (!userInstructions || userInstructions.length < 5)) {
      return jsonResponse({ error: "User instructions are required for resubmission requests." }, 400);
    }

    const { data: submission, error: fetchErr } = await adminClient
      .from("identity_submissions")
      .select("id, user_id, status")
      .eq("id", submissionId)
      .single();

    if (fetchErr || !submission) {
      return jsonResponse({ error: "Identity submission not found" }, 404);
    }

    const previousStatus = submission.status as string;
    const newStatus = ACTION_TO_STATUS[action];

    const { data: updated, error: updateErr } = await adminClient
      .from("identity_submissions")
      .update({
        status: newStatus,
        reviewer_id: user.id,
        reviewed_at: new Date().toISOString(),
        decision_reason: reason,
        user_instructions: userInstructions,
        internal_notes: internalNotes,
      })
      .eq("id", submissionId)
      .select()
      .single();

    if (updateErr || !updated) {
      return jsonResponse({ error: "Failed to update submission status" }, 500);
    }

    const { error: auditErr } = await adminClient.from("identity_review_audit").insert({
      submission_id: submissionId,
      reviewer_id: user.id,
      previous_status: previousStatus,
      new_status: newStatus,
      reason,
      user_instructions: userInstructions,
      internal_notes: internalNotes,
    });

    if (auditErr) {
      return jsonResponse({ error: "Failed to record audit entry" }, 500);
    }

    // Notify applicant via Brevo for terminal/actionable decisions (skip internal start_review)
    if (action !== "start_review") {
      const { data: applicant } = await adminClient
        .from("profiles")
        .select("email, full_legal_name, display_name")
        .eq("id", submission.user_id)
        .single();

      if (applicant?.email) {
        const applicantName = applicant.full_legal_name || applicant.display_name || "Account Holder";
        const siteUrl = Deno.env.get("SITE_URL")?.trim() || "http://localhost:3000";
        const origin = new URL(siteUrl).origin;

        let subject = "Identity verification status updated | OpenBid";
        let title = "Identity Verification Update";
        let paragraphs: string[] = [];
        let ctaLabel = "View Status";
        let ctaUrl = `${origin}/onboarding/identity`;

        if (newStatus === "verified") {
          subject = "Identity verified — you can now browse properties | OpenBid";
          title = "Identity Verification Approved";
          paragraphs = [
            `Hello ${applicantName}, your government ID review is complete and your account is now verified.`,
            "You can now continue onboarding and browse matching auction properties on OpenBid.",
          ];
          ctaLabel = "Browse Properties";
          ctaUrl = `${origin}/properties`;
        } else if (newStatus === "needs_resubmission") {
          subject = "Action required: please resubmit your government ID | OpenBid";
          title = "Resubmission Requested";
          paragraphs = [
            `Hello ${applicantName}, an identity reviewer requested a new upload for your verification.`,
            `Reason: ${reason ?? "See instructions below."}`,
            `Next steps: ${userInstructions ?? "Please upload clear, uncropped images of your ID."}`,
          ];
          ctaLabel = "Resubmit Government ID";
        } else if (newStatus === "rejected") {
          subject = "Identity verification update | OpenBid";
          title = "Identity Submission Not Approved";
          paragraphs = [
            `Hello ${applicantName}, your government ID submission was not approved under our verification policy.`,
            `Reason: ${reason ?? "Does not meet review requirements."}`,
          ];
        } else if (newStatus === "escalated") {
          subject = "Identity verification under additional review | OpenBid";
          title = "Submission Escalated for Secondary Review";
          paragraphs = [
            `Hello ${applicantName}, your identity submission has been escalated for additional review.`,
            "Property browsing remains restricted until the secondary review is completed.",
          ];
        }

        await sendBrevoEmail({
          toEmail: applicant.email,
          toName: applicantName,
          subject,
          htmlContent: buildBrandedEmailHtml(title, paragraphs, ctaLabel, ctaUrl),
          textContent: `${title}\n\n${paragraphs.join("\n\n")}\n\n${ctaLabel}: ${ctaUrl}`,
        }).catch((err) => {
          console.warn("Brevo review email warning:", err instanceof Error ? err.message : "unknown");
        });
      }
    }

    return jsonResponse({ submission: updated });
  } catch (error) {
    console.error("admin-review-identity error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ error: "Review action failed" }, 500);
  }
});
