import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { isRegionalSyncDue, runRegionalMarketSync } from "@/lib/regional-market-sync";

import {
  createAgreementPdfFileName,
  generateSignedAgreementsPdfBytes,
  uint8ArrayToBase64,
} from "@/lib/agreement-pdf";
import {
  normalizeUsStateCode,
  SEPARATE_ROLE_ACCOUNT_MESSAGE,
  type RegistrationAccountType,
} from "@/lib/auth-form-schemas";
import type { ProfileAgreements, SignedAgreementRecord } from "@/types/database";

const REQUIRED_SIDES_BY_TYPE: Record<string, string[]> = {
  us_drivers_license: ["front", "back"],
  us_state_id: ["front", "back"],
  us_passport: ["identity_page"],
  us_passport_card: ["front", "back"],
  permanent_resident_card: ["front", "back"],
};

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function getServerEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

function getServiceClient(): SupabaseClient {
  const url = getServerEnv("VITE_SUPABASE_URL") || getServerEnv("SUPABASE_URL");
  const serviceKey = getServerEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    throw new Error("Server missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function verifyAccessToken(
  adminClient: SupabaseClient,
  accessToken: string,
): Promise<{ id: string; email?: string | undefined }> {
  if (!accessToken) {
    throw new Error("Authentication required.");
  }
  const { data, error } = await adminClient.auth.getUser(accessToken);
  if (error || !data.user) {
    throw new Error("Invalid or expired session.");
  }
  return { id: data.user.id, email: data.user.email };
}

async function getUserRoleCodes(adminClient: SupabaseClient, userId: string): Promise<string[]> {
  const { data, error } = await adminClient
    .from("user_roles")
    .select("revoked_at, roles!inner(code)")
    .eq("user_id", userId)
    .is("revoked_at", null);

  if (error || !data) return [];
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

function detectImageFormat(
  bytes: Uint8Array,
): { mime: "image/jpeg" | "image/png" | "image/webp"; ext: string } | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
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

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function getActiveAdminRecipients(
  adminClient: SupabaseClient,
): Promise<Array<{ email: string; name: string }>> {
  const seen = new Set<string>();
  const recipients: Array<{ email: string; name: string }> = [];

  const envAdmin = getServerEnv("ADMIN_NOTIFICATION_EMAIL");
  if (envAdmin) {
    seen.add(envAdmin.toLowerCase());
    recipients.push({ email: envAdmin, name: "OpenBid Admin" });
  }

  const { data: roleRows } = await adminClient
    .from("user_roles")
    .select(
      "roles!inner(code), profiles!user_roles_user_id_fkey(email, full_legal_name, display_name)",
    )
    .in("roles.code", ["admin", "super_admin"])
    .is("revoked_at", null);

  for (const row of (roleRows ?? []) as Array<Record<string, unknown>>) {
    const prof = row["profiles"] as
      | { email?: string | null; full_legal_name?: string | null; display_name?: string | null }
      | null
      | undefined;
    const email = prof?.email?.trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push({
      email,
      name: prof?.full_legal_name || prof?.display_name || "OpenBid Admin",
    });
  }

  return recipients;
}

async function sendBrevoEmail(payload: {
  toEmail: string;
  toName?: string | undefined;
  subject: string;
  title: string;
  paragraphs: string[];
  ctaLabel?: string | undefined;
  ctaUrl?: string | undefined;
  attachments?: Array<{ name: string; content: string }> | undefined;
}) {
  const apiKey = getServerEnv("BREVO_API_KEY");
  const senderEmail = getServerEnv("BREVO_SENDER_EMAIL") || "harishkadhi18022001@gmail.com";
  const senderName = getServerEnv("BREVO_SENDER_NAME") || "OpenBid Marketplace";
  if (!apiKey) return;

  const paragraphsHtml = payload.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.6;">${escapeHtml(p)}</p>`,
    )
    .join("");
  const buttonHtml =
    payload.ctaLabel && payload.ctaUrl
      ? `<div style="margin:24px 0;"><a href="${escapeHtml(payload.ctaUrl)}" style="display:inline-block;background:#1d3557;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">${escapeHtml(payload.ctaLabel)}</a></div>`
      : "";

  const htmlContent = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;"><div style="font-size:18px;font-weight:700;color:#1d3557;margin-bottom:20px;">OpenBid</div><h1 style="margin:0 0 16px;font-size:20px;color:#0f172a;">${escapeHtml(payload.title)}</h1>${paragraphsHtml}${buttonHtml}</div></body></html>`;

  const body: Record<string, unknown> = {
    sender: { email: senderEmail, name: senderName },
    to: [{ email: payload.toEmail, name: payload.toName || payload.toEmail }],
    subject: payload.subject,
    htmlContent,
    textContent: `${payload.title}\n\n${payload.paragraphs.join("\n\n")}${payload.ctaUrl ? `\n\n${payload.ctaLabel ?? "Open"}: ${payload.ctaUrl}` : ""}`,
  };

  if (payload.attachments && payload.attachments.length > 0) {
    body["attachment"] = payload.attachments;
  }

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Brevo API error (${res.status}): ${errText}`);
  }
}

// -----------------------------------------------------------------------------
// 0. Auth Emails via Brevo REST API (No SMTP / No Edge Functions required)
// -----------------------------------------------------------------------------
export const registerWithBrevoServerFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      fullName: string;
      email: string;
      password: string;
      accountType: RegistrationAccountType;
      stateCode: string;
      origin: string;
      buyerAgreementAccepted?: boolean | undefined;
      buyerSignature?: string | undefined;
      sellerAgreementAccepted?: boolean | undefined;
      sellerSignature?: string | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    // Runtime guard: the type is narrowed, but payloads from older clients may still send "both".
    const rawAccountType: string = String(data.accountType ?? "");
    if (rawAccountType !== "buyer" && rawAccountType !== "seller") {
      return { error: SEPARATE_ROLE_ACCOUNT_MESSAGE };
    }
    const cleanStateCode = normalizeUsStateCode(data.stateCode);
    if (!cleanStateCode) {
      return { error: "Select a valid US state to enroll your account in." };
    }

    const requiresBuyer = data.accountType === "buyer";
    const requiresSeller = data.accountType === "seller";
    const buyerSignature = (data.buyerSignature ?? "").trim();
    const sellerSignature = (data.sellerSignature ?? "").trim();

    if (requiresBuyer && (!data.buyerAgreementAccepted || buyerSignature.length < 2)) {
      return {
        error:
          "Please accept and sign the Binding Buyer Auction Agreement committing to buy any property you win.",
      };
    }

    if (requiresSeller && (!data.sellerAgreementAccepted || sellerSignature.length < 2)) {
      return {
        error:
          "Please accept and sign the Binding Seller Exclusivity & Sale Agreement committing to sell to the winning bidder and not sell apart.",
      };
    }

    const signedAt = new Date().toISOString();
    const agreements: ProfileAgreements = {};
    const signedSummaries: string[] = [];
    let buyerAgreementRecord: SignedAgreementRecord | undefined;
    let sellerAgreementRecord: SignedAgreementRecord | undefined;

    if (requiresBuyer) {
      buyerAgreementRecord = {
        accepted: true,
        signature: buyerSignature,
        signed_at: signedAt,
        version: "2026-v1",
        summary:
          "Buyer commits to purchase and complete closing on any property won through auction bidding on OpenBid.",
      };
      agreements.buyer_agreement = buyerAgreementRecord;
      signedSummaries.push(
        `Buyer Agreement (${buyerSignature.startsWith("data:") ? "Drawn e-signature" : buyerSignature})`,
      );
    }

    if (requiresSeller) {
      sellerAgreementRecord = {
        accepted: true,
        signature: sellerSignature,
        signed_at: signedAt,
        version: "2026-v1",
        summary:
          "Seller commits to sell the property if won by a buyer via bidding and will not sell the property apart outside the OpenBid auction.",
      };
      agreements.seller_agreement = sellerAgreementRecord;
      signedSummaries.push(
        `Seller Agreement (${sellerSignature.startsWith("data:") ? "Drawn e-signature" : sellerSignature})`,
      );
    }

    const eSignatureSummary = signedSummaries.join(" | ");
    const adminClient = getServiceClient();
    const cleanOrigin = data.origin || getServerEnv("VITE_APP_URL") || "http://localhost:8081";

    const { data: linkData, error } = await adminClient.auth.admin.generateLink({
      type: "signup",
      email: data.email,
      password: data.password,
      options: {
        redirectTo: `${cleanOrigin}/verify-email`,
        data: {
          full_legal_name: data.fullName,
          account_type: data.accountType,
          state_code: cleanStateCode,
          terms_accepted: true,
          privacy_acknowledged: true,
          e_signature: eSignatureSummary,
          agreements,
        },
      },
    });

    if (error || !linkData?.properties?.email_otp) {
      return { error: error?.message || "Unable to create account." };
    }

    const generatedPdf = await generateSignedAgreementsPdfBytes({
      fullName: data.fullName,
      email: data.email,
      accountType: data.accountType,
      stateCode: cleanStateCode,
      signedAt,
      referenceId: linkData.user?.id,
      buyerAgreement: buyerAgreementRecord,
      sellerAgreement: sellerAgreementRecord,
    });

    let storedPdfPath: string | undefined;
    if (linkData.user?.id) {
      const storagePath = `signed-agreements/${linkData.user.id}/${generatedPdf.fileName}`;
      const { error: uploadErr } = await adminClient.storage
        .from("identity-documents")
        .upload(storagePath, generatedPdf.bytes, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (!uploadErr) {
        storedPdfPath = storagePath;
        agreements.pdf_path = storagePath;
      }
      agreements.pdf_file_name = generatedPdf.fileName;

      const { error: profileError } = await adminClient
        .from("profiles")
        .update({
          e_signature: eSignatureSummary,
          preferences: { state_code: cleanStateCode, agreements },
        })
        .eq("id", linkData.user.id);

      if (profileError) {
        return { error: `Account created but failed to record signed agreements: ${profileError.message}` };
      }
    }

    // Send executed PDF copy to all active Admin / Super Admin accounts via Brevo
    let adminNotified = Boolean(storedPdfPath);
    try {
      const adminRecipients = await getActiveAdminRecipients(adminClient);
      await Promise.allSettled(
        adminRecipients.map((adminRecipient) =>
          sendBrevoEmail({
            toEmail: adminRecipient.email,
            toName: adminRecipient.name,
            subject: `New Signed ${data.accountType.toUpperCase()} Agreement PDF — ${data.fullName}`,
            title: "Executed Registration Agreement Packet",
            paragraphs: [
              `A newly registered OpenBid user has signed their marketplace agreement(s).`,
              `Account Holder: ${data.fullName} (${data.email})`,
              `Account Type: ${data.accountType}`,
              `Enrolled State: ${cleanStateCode}`,
              `Signed Agreements: ${signedSummaries.join(" & ")}`,
              `Signed At (UTC): ${signedAt}`,
              "The signed agreement PDF is attached to this email and stored in the Admin Portal -> Signed Agreements tab.",
            ],
            ctaLabel: "Open Admin Agreements",
            ctaUrl: `${cleanOrigin}/admin`,
            attachments: [{ name: generatedPdf.fileName, content: generatedPdf.base64 }],
          }),
        ),
      );
      if (adminRecipients.length > 0) {
        adminNotified = true;
      }
    } catch {
      // Admin portal still holds the uploaded PDF + profile record even if an email relay declines.
    }

    const otpCode = linkData.properties.email_otp;

    try {
      await sendBrevoEmail({
        toEmail: data.email,
        toName: data.fullName,
        subject: `Your OpenBid verification code: ${otpCode}`,
        title: "Verify your email address",
        paragraphs: [
          `Welcome, ${data.fullName}. Enter the verification code below on OpenBid to confirm your email address:`,
          `Verification Code: ${otpCode}`,
          `Enrolled State: ${cleanStateCode}`,
          `Recorded Agreements: ${signedSummaries.join(" & ")} (a signed PDF copy is attached for your records).`,
          "After verifying your email, you will upload your government ID for manual review and complete your marketplace profile.",
        ],
        attachments: [{ name: generatedPdf.fileName, content: generatedPdf.base64 }],
      });
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to send verification email via Brevo." };
    }

    return {
      ok: true,
      pdfBase64: generatedPdf.base64,
      pdfFileName: generatedPdf.fileName,
      adminNotified,
    };
  });

export const resendVerificationBrevoServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; origin: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const cleanOrigin = data.origin || getServerEnv("VITE_APP_URL") || "http://localhost:8081";

    const { data: linkData, error } = await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: data.email,
      options: {
        redirectTo: `${cleanOrigin}/verify-email`,
      },
    });

    if (error || !linkData?.properties?.email_otp) {
      return { error: error?.message || "Unable to generate verification code." };
    }

    const otpCode = linkData.properties.email_otp;

    try {
      await sendBrevoEmail({
        toEmail: data.email,
        subject: `Your OpenBid verification code: ${otpCode}`,
        title: "Verify your email address",
        paragraphs: [
          "Enter the verification code below on OpenBid to verify your email address:",
          `Verification Code: ${otpCode}`,
        ],
      });
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to send email via Brevo." };
    }

    return { ok: true };
  });

export const requestPasswordResetBrevoServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; origin: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const cleanOrigin = data.origin || getServerEnv("VITE_APP_URL") || "http://localhost:8081";

    const { data: linkData, error } = await adminClient.auth.admin.generateLink({
      type: "recovery",
      email: data.email,
      options: {
        redirectTo: `${cleanOrigin}/reset-password`,
      },
    });

    if (error || !linkData?.properties?.email_otp) {
      // Do not leak whether an email exists
      return { ok: true };
    }

    const otpCode = linkData.properties.email_otp;

    try {
      await sendBrevoEmail({
        toEmail: data.email,
        subject: `Your OpenBid password reset code: ${otpCode}`,
        title: "Reset your password",
        paragraphs: [
          "We received a request to reset your OpenBid password.",
          `Enter this verification code on OpenBid to set a new password: ${otpCode}`,
          "This code expires shortly for your security.",
        ],
      });
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Failed to send reset email via Brevo." };
    }

    return { ok: true };
  });

// -----------------------------------------------------------------------------
// 1. Submit Government ID (Private Storage + Pending Review)
// -----------------------------------------------------------------------------
export const submitIdentityServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: FormData) => data)
  .handler(async ({ data: formData }) => {
    const accessToken = String(formData.get("accessToken") ?? "");
    const documentType = String(formData.get("documentType") ?? "").trim();
    const attestationConfirmed = String(formData.get("attestationConfirmed") ?? "") === "true";

    const requiredSides = REQUIRED_SIDES_BY_TYPE[documentType];
    if (!requiredSides) {
      return { error: "Unsupported government ID document type." };
    }
    if (!attestationConfirmed) {
      return { error: "Identity attestation confirmation is required." };
    }

    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, accessToken);

    const { data: existingSubs } = await adminClient
      .from("identity_submissions")
      .select("id, status")
      .eq("user_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(1);

    const latestSub = existingSubs?.[0];
    if (latestSub && ["pending_review", "under_review", "verified"].includes(latestSub.status)) {
      return {
        error: `Cannot submit new documents while current verification status is ${latestSub.status}.`,
      };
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
        return { error: `Missing required document image for side: ${side}` };
      }
      if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_SIZE_BYTES) {
        return { error: `File for ${side} exceeds 10 MB limit or is empty.` };
      }
      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const detected = detectImageFormat(bytes);
      if (!detected) {
        return {
          error: `Invalid image content for ${side}. File signature must be JPEG, PNG, or WebP.`,
        };
      }
      const hashBuf = await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer);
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
      return { error: "Failed to record identity submission." };
    }

    const uploadedPaths: string[] = [];
    try {
      for (const file of validatedFiles) {
        const objectPath = `${user.id}/${submissionId}/${crypto.randomUUID()}.${file.ext}`;
        const { error: uploadErr } = await adminClient.storage
          .from("identity-documents")
          .upload(objectPath, file.bytes, { contentType: file.mime, upsert: false });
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
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await adminClient.storage.from("identity-documents").remove(uploadedPaths);
      }
      await adminClient.from("identity_submissions").delete().eq("id", submissionId);
      return { error: err instanceof Error ? err.message : "Identity submission failed." };
    }

    if (user.email) {
      const siteUrl = getServerEnv("VITE_APP_URL") || "http://localhost:3000";
      await sendBrevoEmail({
        toEmail: user.email,
        subject: "Your government ID submission is Pending Review | OpenBid",
        title: "Identity Submission Received",
        paragraphs: [
          "We have received your government ID submission. Your current verification status is Pending Review.",
          "An authorized reviewer will manually inspect your submission. Property browsing remains restricted until verification is approved.",
        ],
        ctaLabel: "Check Verification Status",
        ctaUrl: `${new URL(siteUrl).origin}/onboarding/identity`,
      });
    }

    return { submission };
  });

// -----------------------------------------------------------------------------
// 2. Admin: Get Short-Lived Signed Document URL (60s)
// -----------------------------------------------------------------------------
export const adminGetDocumentUrlServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; documentId: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, user.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return { error: "Forbidden: Reviewer authorization required." };
    }

    const { data: doc, error: docErr } = await adminClient
      .from("identity_documents")
      .select("id, storage_path, document_side, mime_type")
      .eq("id", data.documentId)
      .single();

    if (docErr || !doc) {
      return { error: "Document not found." };
    }

    const { data: signed, error: signErr } = await adminClient.storage
      .from("identity-documents")
      .createSignedUrl(doc.storage_path, 60);

    if (signErr || !signed?.signedUrl) {
      return { error: "Failed to generate temporary document view URL." };
    }

    return { signedUrl: signed.signedUrl };
  });

// -----------------------------------------------------------------------------
// 3. Admin: Record Review Decision + Append Audit + Brevo Email
// -----------------------------------------------------------------------------
const ACTION_TO_STATUS = {
  start_review: "under_review",
  approve: "verified",
  request_resubmission: "needs_resubmission",
  reject: "rejected",
  escalate: "escalated",
} as const;

export const adminReviewIdentityServerFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      accessToken: string;
      submissionId: string;
      action: keyof typeof ACTION_TO_STATUS;
      reason?: string | undefined;
      userInstructions?: string | undefined;
      internalNotes?: string | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, user.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return { error: "Forbidden: Reviewer authorization required." };
    }

    const newStatus = ACTION_TO_STATUS[data.action];
    const reason = data.reason?.trim() || null;
    const userInstructions = data.userInstructions?.trim() || null;
    const internalNotes = data.internalNotes?.trim() || null;

    if (
      (data.action === "request_resubmission" ||
        data.action === "reject" ||
        data.action === "escalate") &&
      (!reason || reason.length < 5)
    ) {
      return { error: "A decision reason (at least 5 characters) is required." };
    }

    if (data.action === "request_resubmission" && (!userInstructions || userInstructions.length < 5)) {
      return { error: "User instructions are required for resubmission requests." };
    }

    const { data: submission, error: fetchErr } = await adminClient
      .from("identity_submissions")
      .select("id, user_id, status")
      .eq("id", data.submissionId)
      .single();

    if (fetchErr || !submission) {
      return { error: "Identity submission not found." };
    }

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
      .eq("id", data.submissionId)
      .select()
      .single();

    if (updateErr || !updated) {
      return { error: "Failed to update submission status." };
    }

    await adminClient.from("identity_review_audit").insert({
      submission_id: data.submissionId,
      reviewer_id: user.id,
      previous_status: submission.status,
      new_status: newStatus,
      reason,
      user_instructions: userInstructions,
      internal_notes: internalNotes,
    });

    if (data.action !== "start_review") {
      const { data: applicant } = await adminClient
        .from("profiles")
        .select("email, full_legal_name, display_name")
        .eq("id", submission.user_id)
        .single();

      if (applicant?.email) {
        const applicantName = applicant.full_legal_name || applicant.display_name || "Account Holder";
        const siteUrl = getServerEnv("VITE_APP_URL") || "http://localhost:3000";
        const origin = new URL(siteUrl).origin;

        await sendBrevoEmail({
          toEmail: applicant.email,
          toName: applicantName,
          subject: `Identity verification status: ${newStatus.replace("_", " ")} | OpenBid`,
          title: "Identity Verification Update",
          paragraphs: [
            `Hello ${applicantName}, your government ID submission status is now: ${newStatus.replace("_", " ")}.`,
            ...(reason ? [`Reason: ${reason}`] : []),
            ...(userInstructions ? [`Next steps: ${userInstructions}`] : []),
          ],
          ctaLabel: newStatus === "verified" ? "Browse Properties" : "View Status",
          ctaUrl: newStatus === "verified" ? `${origin}/properties` : `${origin}/onboarding/identity`,
        });
      }
    }

    return { submission: updated };
  });

// -----------------------------------------------------------------------------
// 4a. Super Admin: keep only PRIMARY_ADMIN_EMAIL as Admin / Super Admin
// -----------------------------------------------------------------------------
async function cleanupAdminsKeepingPrimary(
  adminClient: SupabaseClient,
  callerId: string,
): Promise<{ ok: true; message: string } | { error: string }> {
  const { data: primary } = await adminClient
    .from("profiles")
    .select("id, email")
    .ilike("email", PRIMARY_ADMIN_EMAIL)
    .maybeSingle();
  if (!primary?.id) {
    return {
      error: `Primary admin ${PRIMARY_ADMIN_EMAIL} has no registered profile. Cleanup aborted to avoid locking out all admins.`,
    };
  }
  const primaryId = String(primary.id);

  const { data: roleDefs } = await adminClient
    .from("roles")
    .select("id, code")
    .in("code", ["admin", "super_admin"]);
  const roleIds = (roleDefs ?? []).map((r) => Number(r.id));
  if (roleIds.length === 0) return { error: "Admin roles are not configured." };

  const now = new Date().toISOString();

  // 1. Make sure the primary account holds exactly one active row per elevated role.
  for (const roleId of roleIds) {
    const { data: rows } = await adminClient
      .from("user_roles")
      .select("user_id, role_id, assigned_at, revoked_at")
      .eq("user_id", primaryId)
      .eq("role_id", roleId)
      .order("assigned_at", { ascending: true });
    const allRows = rows ?? [];
    const active = allRows.filter((r) => r.revoked_at == null);

    if (active.length === 0) {
      const latest = allRows[allRows.length - 1];
      if (latest) {
        await adminClient
          .from("user_roles")
          .update({ revoked_at: null })
          .eq("user_id", primaryId)
          .eq("role_id", roleId)
          .eq("assigned_at", latest.assigned_at);
      } else {
        await adminClient.from("user_roles").insert({
          user_id: primaryId,
          role_id: roleId,
          assigned_by: callerId,
          assigned_at: now,
          revoked_at: null,
        });
      }
    } else {
      // Keep the earliest active row; revoke duplicates.
      for (const dup of active.slice(1)) {
        await adminClient
          .from("user_roles")
          .update({ revoked_at: now })
          .eq("user_id", primaryId)
          .eq("role_id", roleId)
          .eq("assigned_at", dup.assigned_at);
      }
    }
  }

  // 2. Revoke every other active admin / super_admin assignment.
  const { data: revoked, error: revokeErr } = await adminClient
    .from("user_roles")
    .update({ revoked_at: now })
    .in("role_id", roleIds)
    .neq("user_id", primaryId)
    .is("revoked_at", null)
    .select("user_id");
  if (revokeErr) return { error: "Failed to revoke non-primary admin roles." };

  const affectedUsers = new Set((revoked ?? []).map((r) => String(r.user_id))).size;
  return {
    ok: true,
    message: `Cleanup complete: only ${PRIMARY_ADMIN_EMAIL} remains Admin / Super Admin (${affectedUsers} other account(s) revoked).`,
  };
}

// -----------------------------------------------------------------------------
// 4. Super Admin: Manage Roles & Browsing Policy
// -----------------------------------------------------------------------------
export const adminManageRolesServerFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      accessToken: string;
      operation:
        | "list_admins"
        | "assign_role"
        | "revoke_role"
        | "set_browsing_policy"
        | "cleanup_admins";
      email?: string | undefined;
      role?: "admin" | "super_admin" | undefined;
      requireVerifiedId?: boolean | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, user.id);
    if (!roles.includes("super_admin")) {
      return { error: "Forbidden: Super Admin authorization required." };
    }

    if (data.operation === "list_admins") {
      const { data: roleRows, error } = await adminClient
        .from("user_roles")
        .select(
          "user_id, assigned_at, roles!inner(code), profiles!user_roles_user_id_fkey(full_legal_name, display_name, email)",
        )
        .in("roles.code", ["admin", "super_admin"])
        .is("revoked_at", null)
        .order("assigned_at", { ascending: true });

      if (error) return { error: "Failed to list admin roles." };
      // user_roles may hold several active rows for the same user+role (e.g. a composite key
      // that includes assigned_at). Show each user+role pair only once (earliest assignment).
      const seenUserRole = new Set<string>();
      const uniqueRows = (roleRows ?? []).filter((r: Record<string, unknown>) => {
        const key = `${String(r["user_id"] ?? "")}:${extractRoleCode(r["roles"]) ?? "admin"}`;
        if (seenUserRole.has(key)) return false;
        seenUserRole.add(key);
        return true;
      });
      const normalized = uniqueRows.map((r: Record<string, unknown>) => {
        const roleObj = r["roles"] as { code?: string } | Array<{ code?: string }> | undefined;
        const code = Array.isArray(roleObj) ? roleObj[0]?.code : roleObj?.code;
        const prof = r["profiles"] as
          | { full_legal_name?: string | null; display_name?: string | null; email?: string }
          | null
          | undefined;
        return {
          user_id: String(r["user_id"] ?? ""),
          assigned_at: String(r["assigned_at"] ?? ""),
          role: code ?? "admin",
          profiles: prof
            ? {
                full_legal_name: prof.full_legal_name ?? null,
                display_name: prof.display_name ?? null,
                email: prof.email ?? "",
              }
            : null,
        };
      });
      return { admins: normalized };
    }

    if (data.operation === "assign_role" || data.operation === "revoke_role") {
      const targetEmail = data.email?.trim().toLowerCase();
      const targetRole = data.role;
      if (!targetEmail || (targetRole !== "admin" && targetRole !== "super_admin")) {
        return { error: "Valid email and role (admin or super_admin) required." };
      }
      const [{ data: targetProfile }, { data: roleRow }] = await Promise.all([
        adminClient.from("profiles").select("id, email").ilike("email", targetEmail).single(),
        adminClient.from("roles").select("id, code").eq("code", targetRole).single(),
      ]);
      if (!targetProfile) return { error: "No registered user found with that email address." };
      if (!roleRow) return { error: `Role ${targetRole} not found.` };

      if (data.operation === "assign_role") {
        const { data: existing } = await adminClient
          .from("user_roles")
          .select("user_id")
          .eq("user_id", targetProfile.id)
          .eq("role_id", roleRow.id)
          .is("revoked_at", null)
          .limit(1);

        if (!existing || existing.length === 0) {
          const { error: insErr } = await adminClient.from("user_roles").insert({
            user_id: targetProfile.id,
            role_id: roleRow.id,
            assigned_by: user.id,
            assigned_at: new Date().toISOString(),
            revoked_at: null,
          });
          if (insErr) return { error: "Failed to assign role." };
        }
        return { ok: true, message: `Assigned ${targetRole} to ${targetProfile.email}` };
      } else {
        if (targetProfile.id === user.id && targetRole === "super_admin") {
          return { error: "You cannot revoke your own super_admin role." };
        }
        if (
          String(targetProfile.email ?? "").toLowerCase() === PRIMARY_ADMIN_EMAIL &&
          targetRole === "super_admin"
        ) {
          return { error: "The primary administrator's super_admin role cannot be revoked." };
        }
        // Revoke every active (possibly duplicated) row for this user + role together.
        const { error: revErr } = await adminClient
          .from("user_roles")
          .update({ revoked_at: new Date().toISOString() })
          .eq("user_id", targetProfile.id)
          .eq("role_id", roleRow.id)
          .is("revoked_at", null);
        if (revErr) return { error: "Failed to revoke role." };
        return { ok: true, message: `Revoked ${targetRole} from ${targetProfile.email}` };
      }
    }

    if (data.operation === "cleanup_admins") {
      return cleanupAdminsKeepingPrimary(adminClient, user.id);
    }

    if (data.operation === "set_browsing_policy") {
      const enabled = Boolean(data.requireVerifiedId);
      const { error: setErr } = await adminClient.from("app_settings").upsert({
        key: "require_verified_id_for_browsing",
        value_json: { enabled },
        updated_by: user.id,
      });
      if (setErr) return { error: "Failed to update browsing policy." };
      return { ok: true, requireVerifiedId: enabled };
    }

    return { error: "Unsupported operation." };
  });

// -----------------------------------------------------------------------------
// 5. Signed Agreement PDFs: Admin Listing & Owner/Admin PDF Download
// -----------------------------------------------------------------------------
export const adminListSignedAgreementsServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, user.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return { error: "Forbidden: Reviewer authorization required." };
    }

    const { data: rows, error } = await adminClient
      .from("profiles")
      .select("id, full_legal_name, display_name, email, account_type, e_signature, preferences, updated_at")
      .not("preferences->agreements", "is", null)
      .order("updated_at", { ascending: false });

    if (error) {
      return { error: "Failed to load signed agreements." };
    }

    const records = (rows ?? []).map((row) => {
      const prefs = (row.preferences as { agreements?: ProfileAgreements } | null) ?? null;
      const agreements = prefs?.agreements ?? null;
      const signedAt =
        agreements?.buyer_agreement?.signed_at ??
        agreements?.seller_agreement?.signed_at ??
        String(row.updated_at ?? "");
      return {
        userId: String(row.id),
        fullLegalName: String(row.full_legal_name || row.display_name || "Account Holder"),
        email: String(row.email || ""),
        accountType: String(row.account_type || "buyer") as "buyer" | "seller" | "both",
        hasBuyerAgreement: Boolean(agreements?.buyer_agreement?.accepted),
        hasSellerAgreement: Boolean(agreements?.seller_agreement?.accepted),
        pdfFileName: agreements?.pdf_file_name ?? null,
        hasStoredPdf: Boolean(agreements?.pdf_path),
        signedAt,
      };
    });

    return { records };
  });

export const getAgreementPdfServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; targetUserId?: string | undefined }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const caller = await verifyAccessToken(adminClient, data.accessToken);
    const targetId = data.targetUserId || caller.id;

    if (targetId !== caller.id) {
      const roles = await getUserRoleCodes(adminClient, caller.id);
      if (!roles.includes("admin") && !roles.includes("super_admin")) {
        return { error: "Forbidden: Only the owner or an admin can download this agreement PDF." };
      }
    }

    const { data: profile, error: profErr } = await adminClient
      .from("profiles")
      .select("id, full_legal_name, display_name, email, account_type, preferences, created_at")
      .eq("id", targetId)
      .single();

    if (profErr || !profile) {
      return { error: "Profile not found." };
    }

    const prefs =
      (profile.preferences as { agreements?: ProfileAgreements; state_code?: unknown } | null) ??
      null;
    const agreements = prefs?.agreements;
    const profileStateCode = normalizeUsStateCode(prefs?.state_code) ?? undefined;
    if (!agreements || (!agreements.buyer_agreement?.accepted && !agreements.seller_agreement?.accepted)) {
      return { error: "No signed agreements found for this account." };
    }

    const fullName = String(profile.full_legal_name || profile.display_name || "Account Holder");
    const accountType = (profile.account_type || "buyer") as "buyer" | "seller" | "both";
    const signedAt =
      agreements.buyer_agreement?.signed_at ??
      agreements.seller_agreement?.signed_at ??
      String(profile.created_at ?? new Date().toISOString());

    const fallbackName =
      agreements.pdf_file_name || createAgreementPdfFileName(fullName, accountType, signedAt);

    if (agreements.pdf_path) {
      const { data: fileBlob, error: dlErr } = await adminClient.storage
        .from("identity-documents")
        .download(agreements.pdf_path);

      if (!dlErr && fileBlob) {
        const arrayBuf = await fileBlob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        return {
          pdfBase64: uint8ArrayToBase64(bytes),
          fileName: fallbackName,
        };
      }
    }

    const regenerated = await generateSignedAgreementsPdfBytes({
      fullName,
      email: String(profile.email || ""),
      accountType,
      stateCode: profileStateCode,
      signedAt,
      referenceId: targetId,
      buyerAgreement: agreements.buyer_agreement,
      sellerAgreement: agreements.seller_agreement,
    });

    return {
      pdfBase64: regenerated.base64,
      fileName: fallbackName,
    };
  });

// -----------------------------------------------------------------------------
// 6. Admin: Download a submitted ID document image (base64 -> local Blob download)
// -----------------------------------------------------------------------------
function slugifyForFileName(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "applicant"
  );
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const adminDownloadDocumentServerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; documentId: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const user = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, user.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return { error: "Forbidden: Reviewer authorization required." };
    }

    const { data: doc, error: docErr } = await adminClient
      .from("identity_documents")
      .select("id, user_id, storage_path, document_side, mime_type")
      .eq("id", data.documentId)
      .single();

    if (docErr || !doc) {
      return { error: "Document not found." };
    }

    const { data: fileBlob, error: dlErr } = await adminClient.storage
      .from("identity-documents")
      .download(String(doc.storage_path));

    if (dlErr || !fileBlob) {
      return { error: "Failed to download document from private storage." };
    }

    const { data: applicant } = await adminClient
      .from("profiles")
      .select("full_legal_name, display_name")
      .eq("id", doc.user_id)
      .maybeSingle();

    const mimeType = String(doc.mime_type || fileBlob.type || "image/jpeg");
    const ext =
      EXTENSION_BY_MIME[mimeType] ?? String(doc.storage_path).split(".").pop() ?? "jpg";
    const applicantName = String(
      applicant?.full_legal_name || applicant?.display_name || "applicant",
    );
    const side = String(doc.document_side || "document").replaceAll("_", "-");
    const bytes = new Uint8Array(await fileBlob.arrayBuffer());

    return {
      fileBase64: uint8ArrayToBase64(bytes),
      fileName: `${slugifyForFileName(applicantName)}-${side}.${ext}`,
      mimeType,
    };
  });

// -----------------------------------------------------------------------------
// 7. Admin: User management (list / create / delete Buyer & Seller accounts)
// -----------------------------------------------------------------------------
export const PRIMARY_ADMIN_EMAIL = "vtabadmin@vtab.com";

export interface AdminManagedUserRow {
  id: string;
  fullName: string;
  email: string;
  accountType: string;
  stateCode: string | null;
  roles: string[];
  identityStatus: string;
  createdAt: string;
}

function extractRoleCode(rolesValue: unknown): string | undefined {
  if (Array.isArray(rolesValue)) {
    const first = rolesValue[0] as { code?: unknown } | undefined;
    return typeof first?.code === "string" ? first.code : undefined;
  }
  const code = (rolesValue as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

export const adminManageUsersServerFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      accessToken: string;
      operation: "list_users" | "create_user" | "delete_user";
      fullName?: string | undefined;
      email?: string | undefined;
      password?: string | undefined;
      accountType?: RegistrationAccountType | undefined;
      stateCode?: string | undefined;
      targetUserId?: string | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const caller = await verifyAccessToken(adminClient, data.accessToken);
    const callerRoles = await getUserRoleCodes(adminClient, caller.id);
    if (!callerRoles.includes("admin") && !callerRoles.includes("super_admin")) {
      return { error: "Forbidden: Admin authorization required." };
    }

    if (data.operation === "list_users") {
      const [profilesRes, rolesRes, submissionsRes] = await Promise.all([
        adminClient
          .from("profiles")
          .select("id, full_legal_name, display_name, email, account_type, preferences, created_at")
          .order("created_at", { ascending: false }),
        adminClient
          .from("user_roles")
          .select("user_id, revoked_at, roles!inner(code)")
          .is("revoked_at", null),
        adminClient
          .from("identity_submissions")
          .select("user_id, status, submitted_at")
          .order("submitted_at", { ascending: false }),
      ]);

      if (profilesRes.error) {
        return { error: "Failed to load user accounts." };
      }

      const rolesByUser = new Map<string, Set<string>>();
      for (const row of (rolesRes.data ?? []) as Array<Record<string, unknown>>) {
        const userId = String(row["user_id"] ?? "");
        const code = extractRoleCode(row["roles"]);
        if (!userId || !code) continue;
        const set = rolesByUser.get(userId) ?? new Set<string>();
        set.add(code);
        rolesByUser.set(userId, set);
      }

      // Rows are ordered newest-first, so the first status seen per user is the latest.
      const statusByUser = new Map<string, string>();
      for (const row of (submissionsRes.data ?? []) as Array<Record<string, unknown>>) {
        const userId = String(row["user_id"] ?? "");
        if (userId && !statusByUser.has(userId)) {
          statusByUser.set(userId, String(row["status"] ?? "not_started"));
        }
      }

      const users: AdminManagedUserRow[] = (profilesRes.data ?? []).map((row) => {
        const prefs = (row.preferences as { state_code?: unknown } | null) ?? null;
        const id = String(row.id);
        return {
          id,
          fullName: String(row.full_legal_name || row.display_name || "Account Holder"),
          email: String(row.email || ""),
          accountType: String(row.account_type || "buyer"),
          stateCode: normalizeUsStateCode(prefs?.state_code),
          roles: Array.from(rolesByUser.get(id) ?? []).sort(),
          identityStatus: statusByUser.get(id) ?? "not_started",
          createdAt: String(row.created_at ?? ""),
        };
      });

      return { users };
    }

    if (data.operation === "create_user") {
      const fullName = (data.fullName ?? "").trim();
      const email = (data.email ?? "").trim().toLowerCase();
      const password = data.password ?? "";
      const accountType: string = String(data.accountType ?? "");
      const stateCode = normalizeUsStateCode(data.stateCode);

      if (fullName.length < 2 || fullName.length > 100) {
        return { error: "Enter the user's full legal name (2-100 characters)." };
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
        return { error: "Enter a valid email address." };
      }
      if (password.length < 8 || password.length > 128) {
        return { error: "Temporary password must be 8-128 characters." };
      }
      if (accountType !== "buyer" && accountType !== "seller") {
        return { error: SEPARATE_ROLE_ACCOUNT_MESSAGE };
      }
      if (!stateCode) {
        return { error: "Select a valid US state for this account." };
      }

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_legal_name: fullName,
          account_type: accountType,
          state_code: stateCode,
          terms_accepted: true,
          privacy_acknowledged: true,
        },
      });

      if (createErr || !created?.user) {
        return { error: createErr?.message || "Unable to create user account." };
      }
      const newUserId = created.user.id;

      // handle_new_user() creates the profile row; make sure the enrolled state is recorded.
      const { data: existingProfile } = await adminClient
        .from("profiles")
        .select("preferences")
        .eq("id", newUserId)
        .maybeSingle();
      const existingPrefs =
        (existingProfile?.preferences as Record<string, unknown> | null | undefined) ?? {};
      const { error: profileErr } = await adminClient
        .from("profiles")
        .update({
          full_legal_name: fullName,
          account_type: accountType,
          preferences: { ...existingPrefs, state_code: stateCode },
        })
        .eq("id", newUserId);
      if (profileErr) {
        return {
          error: `User created but failed to record profile details: ${profileErr.message}`,
        };
      }

      // Ensure the matching buyer/seller role exists (the signup trigger normally adds it).
      const { data: roleRow } = await adminClient
        .from("roles")
        .select("id")
        .eq("code", accountType)
        .single();
      if (roleRow) {
        const { data: activeRole } = await adminClient
          .from("user_roles")
          .select("user_id")
          .eq("user_id", newUserId)
          .eq("role_id", roleRow.id)
          .is("revoked_at", null)
          .limit(1);
        if (!activeRole || activeRole.length === 0) {
          await adminClient.from("user_roles").insert({
            user_id: newUserId,
            role_id: roleRow.id,
            assigned_by: caller.id,
            assigned_at: new Date().toISOString(),
            revoked_at: null,
          });
        }
      }

      return { ok: true, message: `Created ${accountType} account for ${email} (${stateCode}).` };
    }

    if (data.operation === "delete_user") {
      const targetUserId = (data.targetUserId ?? "").trim();
      if (!targetUserId) {
        return { error: "Select a user account to remove." };
      }
      if (targetUserId === caller.id) {
        return { error: "You cannot delete your own account." };
      }

      const { data: target } = await adminClient
        .from("profiles")
        .select("id, email")
        .eq("id", targetUserId)
        .maybeSingle();
      const { data: authTarget } = await adminClient.auth.admin.getUserById(targetUserId);
      const targetEmail = String(target?.email || authTarget?.user?.email || "").toLowerCase();

      if (!target && !authTarget?.user) {
        return { error: "User account not found." };
      }
      if (targetEmail === PRIMARY_ADMIN_EMAIL) {
        return { error: "The primary administrator account cannot be deleted." };
      }
      const targetRoles = await getUserRoleCodes(adminClient, targetUserId);
      if (targetRoles.includes("super_admin")) {
        return { error: "Super Admin accounts cannot be deleted. Revoke the role first." };
      }

      // Remove private Storage objects (ID images + signed agreement PDFs) before the auth user.
      const storagePaths = new Set<string>();
      const { data: docRows } = await adminClient
        .from("identity_documents")
        .select("storage_path")
        .eq("user_id", targetUserId);
      for (const row of docRows ?? []) {
        if (row.storage_path) storagePaths.add(String(row.storage_path));
      }
      const agreementFolder = `signed-agreements/${targetUserId}`;
      const { data: agreementFiles } = await adminClient.storage
        .from("identity-documents")
        .list(agreementFolder);
      for (const file of agreementFiles ?? []) {
        if (file.name) storagePaths.add(`${agreementFolder}/${file.name}`);
      }
      if (storagePaths.size > 0) {
        await adminClient.storage.from("identity-documents").remove(Array.from(storagePaths));
      }

      const { error: deleteErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (deleteErr) {
        return { error: `Failed to delete user: ${deleteErr.message}` };
      }

      return { ok: true, message: `Removed account ${targetEmail || targetUserId}.` };
    }

    return { error: "Unsupported operation." };
  });

let dailyNineAmTimerStarted = false;

function scheduleNextNineAmSync() {
  if (dailyNineAmTimerStarted || typeof setTimeout === "undefined") return;
  dailyNineAmTimerStarted = true;

  const armNext = () => {
    const now = new Date();
    const next = new Date(now);
    next.setHours(9, 0, 0, 0);
    if (next <= now) {
      next.setDate(next.getDate() + 1);
    }
    const delayMs = Math.max(1000, next.getTime() - now.getTime());
    const timer = setTimeout(async () => {
      try {
        const adminClient = getServiceClient();
        if (await isRegionalSyncDue(adminClient)) {
          await runRegionalMarketSync(adminClient, "scheduled");
        }
      } catch {
        // Logged or retried on next window
      } finally {
        armNext();
      }
    }, delayMs);
    if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
      timer.unref();
    }
  };

  armNext();
}

/**
 * Daily 9:00 AM scheduled regional market data check: arms the server-side
 * 9:00 AM timer and runs immediately if today's 9:00 AM sync has not yet completed.
 */
export const ensureScheduledRegionalSyncFn = createServerFn({ method: "POST" }).handler(
  async () => {
    try {
      scheduleNextNineAmSync();
      const adminClient = getServiceClient();
      const due = await isRegionalSyncDue(adminClient);
      if (!due) {
        return { ok: true, triggered: false, message: "Today's 9:00 AM regional market sync already completed." };
      }
      const result = await runRegionalMarketSync(adminClient, "scheduled");
      return { triggered: true, ...result };
    } catch (err) {
      return {
        ok: false,
        triggered: false,
        message: err instanceof Error ? err.message : "Scheduled sync skipped.",
      };
    }
  },
);

/**
 * Admin-triggered manual sync of verified regional market statistics.
 */
export const adminTriggerRegionalSyncFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    const caller = await verifyAccessToken(adminClient, data.accessToken);
    const roles = await getUserRoleCodes(adminClient, caller.id);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return { ok: false, error: "Administrator access required." };
    }
    return runRegionalMarketSync(adminClient, "manual");
  });
