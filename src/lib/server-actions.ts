import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { isRegionalSyncDue, runRegionalMarketSync } from "@/lib/regional-market-sync";

import {
  base64ToUint8Array,
  createAgreementPdfFileName,
  generateSignedAgreementsPdfBytes,
  uint8ArrayToBase64,
} from "@/lib/agreement-pdf";
import {
  normalizeUsStateCode,
  SEPARATE_ROLE_ACCOUNT_MESSAGE,
  type RegistrationAccountType,
} from "@/lib/auth-form-schemas";
import {
  aiOnboardingApplicationSchema,
  EMPTY_EXTRACTED_FIELDS,
  evaluateStripeMatch,
  firstTimeOtpSchema,
  mergeWithStripeRecord,
  normalizeDateOfBirth,
  normalizeDocumentNumber,
  normalizePersonName,
  prefilledKeysFrom,
  sanitizeExtractedFields,
  type AiFieldKey,
  type AiOnboardingStatus,
  type ExtractedIdFields,
  type FieldSource,
  type MockStripeIdentityRecordLike,
  type StripeMatchStatus,
} from "@/lib/ai-onboarding";
import { resolveApproximateUsLocation } from "@/lib/us-states";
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

      // Non-blocking shared DB-match + OCR fallback verification on primary document
      const primaryFile =
        validatedFiles.find((f) => f.side === "front" || f.side === "identity_page") ??
        validatedFiles[0];
      let verificationNote = "User submitted government ID for manual review.";
      if (primaryFile) {
        try {
          const check = await processIdentityDocumentWithDbAndOcr(
            adminClient,
            primaryFile.bytes,
            primaryFile.mime,
          );
          if (check.linkedRecord) {
            verificationNote = `User submitted government ID · Stripe DB ${check.stripeMatchStatus} (${check.linkedRecord.stripe_reference_id}).`;
          } else if (check.prefilledFieldKeys.length > 0) {
            verificationNote = `User submitted government ID · OCR extracted ${check.prefilledFieldKeys.length} field(s).`;
          }

          // Auto-populate Preferred US Location from Government ID if not already set.
          const detectedState = normalizeUsStateCode(check.mergedFields.stateCode);
          const detectedCity = check.mergedFields.city.trim();
          const detectedZip = check.mergedFields.zipCode.trim();
          if (detectedState && detectedCity) {
            const { data: existingLoc } = await adminClient
              .from("user_locations")
              .select("user_id")
              .eq("user_id", user.id)
              .maybeSingle();
            if (!existingLoc) {
              const resolved = resolveApproximateUsLocation(
                detectedState,
                detectedCity,
                detectedZip || undefined,
              );
              await adminClient.from("user_locations").upsert({
                user_id: user.id,
                entry_mode: "manual",
                location_label: resolved.label,
                state_code: detectedState,
                city: detectedCity,
                zip_code: detectedZip || null,
                latitude: resolved.latitude,
                longitude: resolved.longitude,
                radius_miles: 25,
                location_confirmed: true,
              });
            }
          }
        } catch {
          // Never block manual ID submission if DB/OCR enrichment fails.
        }
      }

      await adminClient.from("identity_review_audit").insert({
        submission_id: submissionId,
        reviewer_id: null,
        previous_status: latestSub?.status ?? "not_started",
        new_status: "pending_review",
        reason: verificationNote,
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

// =============================================================================
// 8. AI Document-First Onboarding Agent (additive — see database/006_ai_onboarding_agent.sql)
// =============================================================================
const AI_ONBOARDING_BUCKET = "identity-documents";
const AI_ONBOARDING_FOLDER = "agent-onboarding";
const EXTRACTION_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour to review & submit
const LOVABLE_AI_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const DEFAULT_LOVABLE_VISION_MODEL = "google/gemini-2.5-flash";

const BUYER_AGREEMENT_SUMMARY =
  "Buyer commits to purchase and complete closing on any property won through auction bidding on OpenBid.";
const SELLER_AGREEMENT_SUMMARY =
  "Seller commits to sell the property if won by a buyer via bidding and will not sell the property apart outside the OpenBid auction.";

const EXTENSION_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

interface ExtractionTokenPayload {
  v: 1;
  storagePath: string;
  aiFields: ExtractedIdFields;
  mergedFields: ExtractedIdFields;
  sources: Partial<Record<AiFieldKey, FieldSource>>;
  prefilledFieldKeys: AiFieldKey[];
  stripeMatchStatus: StripeMatchStatus;
  mockStripeRecordId: string | null;
  stripeReferenceId: string | null;
  file: { mime: string; size: number; sha256: string };
  model: string | null;
  issuedAt: number;
}

export interface AiOnboardingStripeSummary {
  id: string;
  fullLegalName: string;
  dateOfBirth: string;
  documentNumber: string;
  address: string;
  verificationStatus: "verified" | "requires_review";
  referenceId: string;
}

export interface AiOnboardingAdminRow {
  id: string;
  email: string;
  accountType: "buyer" | "seller";
  documentType: string;
  status: AiOnboardingStatus;
  stripeMatchStatus: StripeMatchStatus;
  aiFields: ExtractedIdFields;
  mergedFields: ExtractedIdFields;
  fieldSources: Partial<Record<AiFieldKey, FieldSource>>;
  prefilledFields: string[];
  submitted: {
    fullLegalName: string;
    dateOfBirth: string;
    documentNumber: string;
    addressLine: string;
    city: string;
    stateCode: string;
    zipCode: string;
  };
  stripeRecord: AiOnboardingStripeSummary | null;
  agreementAccepted: boolean;
  hasDrawnSignature: boolean;
  rejectionReason: string | null;
  reviewedAt: string | null;
  otpSentAt: string | null;
  authUserId: string | null;
  createdAt: string;
}

function textToBase64(value: string): string {
  return uint8ArrayToBase64(new TextEncoder().encode(value));
}

function base64ToText(value: string): string {
  return new TextDecoder().decode(base64ToUint8Array(value));
}

async function hmacHex(message: string): Promise<string> {
  const secret = getServerEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Server missing SUPABASE_SERVICE_ROLE_KEY.");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${secret}:openbid-ai-onboarding:v1`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Signs the extraction result so the client cannot tamper with AI / Stripe output before submit. */
async function signExtractionToken(payload: ExtractionTokenPayload): Promise<string> {
  const body = textToBase64(JSON.stringify(payload));
  return `${body}.${await hmacHex(body)}`;
}

async function verifyExtractionToken(token: string): Promise<ExtractionTokenPayload | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  if (!constantTimeEqual(await hmacHex(body), sig)) return null;
  try {
    const payload = JSON.parse(base64ToText(body)) as ExtractionTokenPayload;
    if (payload.v !== 1 || Date.now() - payload.issuedAt > EXTRACTION_TOKEN_TTL_MS) return null;
    if (!payload.storagePath.startsWith(`${AI_ONBOARDING_FOLDER}/`)) return null;
    return payload;
  } catch {
    return null;
  }
}

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

async function requireAdminCaller(
  adminClient: SupabaseClient,
  accessToken: string,
): Promise<{ id: string; email?: string | undefined }> {
  const caller = await verifyAccessToken(adminClient, accessToken);
  const roles = await getUserRoleCodes(adminClient, caller.id);
  if (!roles.includes("admin") && !roles.includes("super_admin")) {
    throw new Error("Forbidden: Admin authorization required.");
  }
  return caller;
}

function getAppOrigin(): string {
  const configured = getServerEnv("VITE_APP_URL") || "http://localhost:3000";
  try {
    return new URL(configured).origin;
  } catch {
    return "http://localhost:3000";
  }
}

const ID_OCR_SYSTEM_PROMPT =
  "You are an identity-document verification and OCR agent for a US real estate marketplace. First determine if the image clearly shows a US government-issued photo ID (driver's license, state ID, or passport — including clearly-marked sample/mock test IDs). Set isValidGovernmentId to false and provide a brief rejectionReason if the image is a random photo, selfie without an ID card, landscape, animal, receipt, blank image, or unrelated document. If isValidGovernmentId is true, report exactly what is printed. Never guess: use an empty string for anything unreadable or absent. Dates must be YYYY-MM-DD. stateCode is the 2-letter USPS code of the holder's address (for passports, leave address fields empty if not printed).";

function parseIdValidity(raw: unknown): { isValid: boolean; reason: string } {
  if (!raw || typeof raw !== "object") return { isValid: false, reason: "" };
  const rec = raw as Record<string, unknown>;
  if (rec["isValidGovernmentId"] === false) {
    const reason =
      typeof rec["rejectionReason"] === "string" && rec["rejectionReason"].trim()
        ? rec["rejectionReason"].trim()
        : "The uploaded image does not appear to be a valid US government-issued ID.";
    return { isValid: false, reason };
  }
  return { isValid: true, reason: "" };
}

async function extractIdFieldsWithGemini(
  bytes: Uint8Array,
  mime: string,
  geminiKey: string,
): Promise<{ fields: ExtractedIdFields; model: string } | { error: string; invalidId?: boolean }> {
  const model = getServerEnv("GEMINI_MODEL") || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: ID_OCR_SYSTEM_PROMPT }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: 'Verify whether this image is a valid US government ID and extract its fields. Return ONLY valid JSON with keys: isValidGovernmentId (boolean), rejectionReason (string, empty if valid), fullLegalName, dateOfBirth (YYYY-MM-DD), documentType ("us_drivers_license" | "us_state_id" | "us_passport" | ""), documentNumber, addressLine, city, stateCode (2-letter USPS code), zipCode (5-digit ZIP).',
              },
              {
                inlineData: {
                  mimeType: mime,
                  data: uint8ArrayToBase64(bytes),
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
        },
      }),
    });
  } catch {
    return { error: "Could not reach Gemini AI. Please fill in the fields manually." };
  }

  if (res.status === 429) {
    return { error: "Gemini AI is busy right now. Wait a moment and upload again, or fill in the fields manually." };
  }
  if (!res.ok) {
    return { error: `Gemini AI extraction failed (${res.status}). Please fill in the fields manually.` };
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  let raw: unknown = null;
  try {
    const match = /\{[\s\S]*\}/.exec(text);
    raw = match ? JSON.parse(match[0]) : JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!raw) {
    return { error: "Gemini AI could not read this ID. Try a sharper, well-lit photo." };
  }
  const validity = parseIdValidity(raw);
  if (!validity.isValid) {
    return { error: validity.reason, invalidId: true };
  }
  return { fields: sanitizeExtractedFields(raw), model };
}

/** Calls the Lovable AI gateway (or direct Gemini API if GEMINI_API_KEY is set) with the ID image. */
async function extractIdFieldsWithVisionAi(
  bytes: Uint8Array,
  mime: string,
): Promise<{ fields: ExtractedIdFields; model: string } | { error: string; invalidId?: boolean }> {
  const apiKey = getServerEnv("LOVABLE_API_KEY");
  if (!apiKey) {
    const geminiKey = getServerEnv("GEMINI_API_KEY");
    if (geminiKey) {
      return extractIdFieldsWithGemini(bytes, mime, geminiKey);
    }
    return {
      error:
        "AI extraction is not configured on the server (set GEMINI_API_KEY or LOVABLE_API_KEY). Please fill in the fields manually.",
    };
  }
  const model = getServerEnv("LOVABLE_AI_MODEL") || DEFAULT_LOVABLE_VISION_MODEL;
  const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;

  let res: Response;
  try {
    res = await fetch(LOVABLE_AI_GATEWAY_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: ID_OCR_SYSTEM_PROMPT,
          },
          {
            role: "user",
            content: [
              { type: "text", text: "Extract the identity fields from this government ID." },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "report_id_fields",
              description: "Report the fields read from the government ID image.",
              parameters: {
                type: "object",
                properties: {
                  fullLegalName: { type: "string", description: "First Middle Last as printed" },
                  dateOfBirth: { type: "string", description: "YYYY-MM-DD" },
                  documentType: {
                    type: "string",
                    enum: ["us_drivers_license", "us_state_id", "us_passport", ""],
                  },
                  documentNumber: { type: "string", description: "DL / ID / passport number" },
                  addressLine: { type: "string", description: "Street address line" },
                  city: { type: "string" },
                  stateCode: { type: "string", description: "2-letter US state code" },
                  zipCode: { type: "string", description: "5-digit ZIP" },
                },
                required: [
                  "fullLegalName",
                  "dateOfBirth",
                  "documentType",
                  "documentNumber",
                  "addressLine",
                  "city",
                  "stateCode",
                  "zipCode",
                ],
                additionalProperties: false,
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "report_id_fields" } },
      }),
    });
  } catch {
    return { error: "Could not reach the AI agent. Please fill in the fields manually." };
  }

  if (res.status === 429) {
    return { error: "The AI agent is busy right now. Wait a moment and upload again, or fill in the fields manually." };
  }
  if (res.status === 402) {
    return { error: "AI credits are exhausted for this workspace. Please fill in the fields manually." };
  }
  if (!res.ok) {
    return { error: `AI extraction failed (${res.status}). Please fill in the fields manually.` };
  }

  const json = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{ function?: { arguments?: string } }>;
      };
    }>;
  };
  const message = json.choices?.[0]?.message;
  let raw: unknown = null;
  const args = message?.tool_calls?.[0]?.function?.arguments;
  try {
    if (args) {
      raw = JSON.parse(args);
    } else if (message?.content) {
      const match = /\{[\s\S]*\}/.exec(message.content);
      raw = match ? JSON.parse(match[0]) : null;
    }
  } catch {
    raw = null;
  }
  if (!raw) {
    return { error: "The AI agent could not read this ID. Try a sharper, well-lit photo." };
  }
  return { fields: sanitizeExtractedFields(raw), model };
}

const MOCK_STRIPE_COLUMNS =
  "id, full_legal_name, date_of_birth, document_type, document_number, address_line, city, state_code, zip_code, stripe_verification_status, stripe_reference_id";

async function findMockStripeRecord(
  adminClient: SupabaseClient,
  fields: ExtractedIdFields,
): Promise<MockStripeIdentityRecordLike | null> {
  if (fields.documentNumber) {
    const { data } = await adminClient
      .from("mock_stripe_identity_records")
      .select(MOCK_STRIPE_COLUMNS)
      .eq("document_number", normalizeDocumentNumber(fields.documentNumber))
      .maybeSingle();
    if (data) return data as MockStripeIdentityRecordLike;
  }

  if (fields.fullLegalName && fields.dateOfBirth) {
    const { data } = await adminClient
      .from("mock_stripe_identity_records")
      .select(MOCK_STRIPE_COLUMNS)
      .eq("date_of_birth", fields.dateOfBirth);
    const wanted = normalizePersonName(fields.fullLegalName);
    const hit = ((data ?? []) as MockStripeIdentityRecordLike[]).find(
      (r) => normalizePersonName(r.full_legal_name) === wanted,
    );
    if (hit) return hit;
  }
  return null;
}

function toStripeSummary(record: MockStripeIdentityRecordLike): AiOnboardingStripeSummary {
  return {
    id: record.id,
    fullLegalName: record.full_legal_name,
    dateOfBirth: normalizeDateOfBirth(record.date_of_birth),
    documentNumber: record.document_number,
    address: `${record.address_line}, ${record.city}, ${record.state_code} ${record.zip_code}`,
    verificationStatus: record.stripe_verification_status,
    referenceId: record.stripe_reference_id,
  };
}

async function findMockStripeRecordByHint(
  adminClient: SupabaseClient,
  fileName: string | undefined,
): Promise<MockStripeIdentityRecordLike | null> {
  if (!fileName) return null;
  const upper = fileName.toUpperCase();
  const { data } = await adminClient
    .from("mock_stripe_identity_records")
    .select(MOCK_STRIPE_COLUMNS);
  const rows = (data ?? []) as MockStripeIdentityRecordLike[];
  return (
    rows.find(
      (r) =>
        upper.includes(r.document_number.toUpperCase()) ||
        upper.includes(r.stripe_reference_id.toUpperCase()),
    ) ?? null
  );
}

/**
 * Shared ID verification pipeline used by BOTH AI onboarding and manual ID submission:
 * 1. Checks `mock_stripe_identity_records` DB first.
 * 2. Falls back to OCR scanning (`extractIdFieldsWithVisionAi`) if no direct DB match,
 *    then cross-checks OCR output against the DB.
 */
async function processIdentityDocumentWithDbAndOcr(
  adminClient: SupabaseClient,
  bytes: Uint8Array,
  mime: string,
  fileName?: string,
) {
  // Always inspect the image with AI first to verify it is a valid government ID.
  const extraction = await extractIdFieldsWithVisionAi(bytes, mime);
  if ("error" in extraction && extraction.invalidId) {
    return {
      invalidIdError: extraction.error,
      aiFields: { ...EMPTY_EXTRACTED_FIELDS },
      mergedFields: { ...EMPTY_EXTRACTED_FIELDS },
      sources: {},
      prefilledFieldKeys: [] as AiFieldKey[],
      stripeMatchStatus: "no_match" as const,
      linkedRecord: null,
      model: null as string | null,
      aiWarning: extraction.error,
    };
  }

  const aiFields = "fields" in extraction ? extraction.fields : { ...EMPTY_EXTRACTED_FIELDS };
  const aiWarning = "error" in extraction ? extraction.error : null;

  const record =
    (await findMockStripeRecord(adminClient, aiFields)) ??
    (await findMockStripeRecordByHint(adminClient, fileName));
  const stripeMatchStatus = evaluateStripeMatch(aiFields, record);
  const { fields: mergedFields, sources } = mergeWithStripeRecord(
    aiFields,
    record,
    stripeMatchStatus,
  );
  const prefilledFieldKeys = prefilledKeysFrom(mergedFields);
  const linkedRecord = stripeMatchStatus === "no_match" ? null : record;

  return {
    invalidIdError: null as string | null,
    aiFields,
    mergedFields,
    sources,
    prefilledFieldKeys,
    stripeMatchStatus,
    linkedRecord,
    model: "model" in extraction ? extraction.model : null,
    aiWarning,
  };
}

// -----------------------------------------------------------------------------
// 8a. Public: upload ID → DB match first, OCR fallback → Mock Stripe verification
// -----------------------------------------------------------------------------
export const extractAndVerifyIdDocumentFn = createServerFn({ method: "POST" })
  .inputValidator((data: FormData) => data)
  .handler(async ({ data: formData }) => {
    const fileEntry = formData.get("idImage");
    if (!(fileEntry instanceof File)) {
      return { error: "Upload a photo or scan of the front of your government ID." };
    }
    if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_SIZE_BYTES) {
      return { error: "The ID image must be smaller than 10 MB." };
    }
    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const detected = detectImageFormat(bytes);
    if (!detected) {
      return { error: "Invalid image content. The file must be a JPEG, PNG, or WebP image." };
    }

    const adminClient = getServiceClient();
    const hashBuf = await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer);
    const sha256 = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const storagePath = `${AI_ONBOARDING_FOLDER}/${crypto.randomUUID()}/front.${detected.ext}`;
    const { error: uploadErr } = await adminClient.storage
      .from(AI_ONBOARDING_BUCKET)
      .upload(storagePath, bytes, { contentType: detected.mime, upsert: false });
    if (uploadErr) {
      return { error: "Secure upload of your ID image failed. Please try again." };
    }

    const {
      invalidIdError,
      aiFields,
      mergedFields,
      sources,
      prefilledFieldKeys,
      stripeMatchStatus,
      linkedRecord,
      model,
      aiWarning,
    } = await processIdentityDocumentWithDbAndOcr(
      adminClient,
      bytes,
      detected.mime,
      fileEntry.name,
    );

    if (invalidIdError) {
      await adminClient.storage.from(AI_ONBOARDING_BUCKET).remove([storagePath]);
      return { error: invalidIdError };
    }

    if (!linkedRecord || stripeMatchStatus === "no_match") {
      await adminClient.storage.from(AI_ONBOARDING_BUCKET).remove([storagePath]);
      return {
        error:
          "No matching account was found in our verification database for this government ID. Please upload a matching ID or use standard registration.",
      };
    }

    const extractionToken = await signExtractionToken({
      v: 1,
      storagePath,
      aiFields,
      mergedFields,
      sources,
      prefilledFieldKeys,
      stripeMatchStatus,
      mockStripeRecordId: linkedRecord?.id ?? null,
      stripeReferenceId: linkedRecord?.stripe_reference_id ?? null,
      file: { mime: detected.mime, size: bytes.length, sha256 },
      model,
      issuedAt: Date.now(),
    });

    return {
      ok: true as const,
      extractionToken,
      storagePath,
      extractedFields: mergedFields,
      fieldSources: sources,
      prefilledFieldKeys,
      stripeMatchStatus,
      mockStripeRecordId: linkedRecord?.id ?? null,
      stripeReferenceId: linkedRecord?.stripe_reference_id ?? null,
      stripeVerificationStatus: linkedRecord?.stripe_verification_status ?? null,
      aiWarning,
    };
  });

// -----------------------------------------------------------------------------
// 8b. Public: submit the user-reviewed application for admin approval
// -----------------------------------------------------------------------------
export const submitAiOnboardingApplicationFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      extractionToken: string;
      email: string;
      accountType: string;
      fullLegalName: string;
      dateOfBirth: string;
      documentType: string;
      documentNumber: string;
      addressLine: string;
      city: string;
      stateCode: string;
      zipCode: string;
      agreementAccepted: boolean;
      agreementSignature: string;
      termsAccepted: boolean;
      privacyAcknowledged: boolean;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = await verifyExtractionToken(String(data.extractionToken ?? ""));
    if (!token) {
      return { error: "Your ID scan session expired. Please upload your ID again." };
    }

    const parsed = aiOnboardingApplicationSchema.safeParse(data);
    if (!parsed.success) {
      return { error: parsed.error.issues.map((i) => i.message).join(" ") };
    }
    const input = parsed.data;
    const adminClient = getServiceClient();

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("id")
      .ilike("email", escapeIlike(input.email))
      .limit(1);
    if (existingProfile && existingProfile.length > 0) {
      return {
        error:
          "An OpenBid account already exists for this email. Sign in instead, or use a different email address.",
      };
    }

    const { data: openApp } = await adminClient
      .from("ai_onboarding_applications")
      .select("id")
      .ilike("email", escapeIlike(input.email))
      .eq("status", "pending_admin_approval")
      .limit(1);
    if (openApp && openApp.length > 0) {
      return { error: "An application for this email is already awaiting admin approval." };
    }

    const { data: inserted, error: insertErr } = await adminClient
      .from("ai_onboarding_applications")
      .insert({
        email: input.email,
        account_type: input.accountType,
        document_type: input.documentType,
        storage_path: token.storagePath,
        ai_extracted_json: {
          ai_fields: token.aiFields,
          merged_fields: token.mergedFields,
          field_sources: token.sources,
          stripe_reference_id: token.stripeReferenceId,
          file: token.file,
          model: token.model,
          extracted_at: new Date(token.issuedAt).toISOString(),
          terms_accepted: input.termsAccepted,
          privacy_acknowledged: input.privacyAcknowledged,
        },
        ai_prefilled_fields: token.prefilledFieldKeys,
        mock_stripe_record_id: token.mockStripeRecordId,
        stripe_match_status: token.stripeMatchStatus,
        submitted_full_name: input.fullLegalName,
        submitted_dob: normalizeDateOfBirth(input.dateOfBirth),
        submitted_document_number: normalizeDocumentNumber(input.documentNumber),
        submitted_address: input.addressLine || null,
        submitted_city: input.city,
        submitted_state_code: input.stateCode,
        submitted_zip_code: input.zipCode,
        agreement_accepted: input.agreementAccepted,
        agreement_signature: input.agreementSignature,
        status: "pending_admin_approval",
      })
      .select("id")
      .single();

    if (insertErr || !inserted) {
      if (insertErr?.code === "23505") {
        return { error: "An application for this email is already awaiting admin approval." };
      }
      return {
        error: insertErr?.message
          ? `Failed to submit your application: ${insertErr.message}`
          : "Failed to submit your application. Please try again.",
      };
    }

    try {
      const origin = getAppOrigin();
      const admins = await getActiveAdminRecipients(adminClient);
      await Promise.allSettled(
        admins.map((admin) =>
          sendBrevoEmail({
            toEmail: admin.email,
            toName: admin.name,
            subject: `New AI onboarding application — ${input.fullLegalName}`,
            title: "AI Onboarding Application Awaiting Approval",
            paragraphs: [
              `Applicant: ${input.fullLegalName} (${input.email})`,
              `Role: ${input.accountType} · State: ${input.stateCode}`,
              `Mock Stripe Identity: ${token.stripeMatchStatus.replace("_", " ")}${token.stripeReferenceId ? ` (${token.stripeReferenceId})` : ""}`,
              "Open the Admin Console → AI Onboarding tab to inspect the ID and approve or reject.",
            ],
            ctaLabel: "Open AI Onboarding Queue",
            ctaUrl: `${origin}/admin`,
          }),
        ),
      );
    } catch {
      // The application is stored; admin notification is best-effort.
    }

    let pdfBase64: string | null = null;
    let pdfFileName: string | null = null;
    try {
      const signedAt = new Date().toISOString();
      const agreementRecord: SignedAgreementRecord = {
        accepted: true,
        signature: input.agreementSignature,
        signed_at: signedAt,
        version: "2026-v1",
        summary: input.accountType === "buyer" ? BUYER_AGREEMENT_SUMMARY : SELLER_AGREEMENT_SUMMARY,
      };
      const agreements: ProfileAgreements =
        input.accountType === "buyer"
          ? { buyer_agreement: agreementRecord }
          : { seller_agreement: agreementRecord };
      const pdf = await generateSignedAgreementsPdfBytes({
        fullName: input.fullLegalName,
        email: input.email,
        accountType: input.accountType,
        stateCode: input.stateCode,
        signedAt,
        referenceId: String(inserted.id),
        buyerAgreement: agreements.buyer_agreement,
        sellerAgreement: agreements.seller_agreement,
      });
      pdfBase64 = uint8ArrayToBase64(pdf.bytes);
      pdfFileName = pdf.fileName;
    } catch {
      // Best-effort PDF generation on submission
    }

    return {
      ok: true as const,
      applicationId: String(inserted.id),
      pdfBase64,
      pdfFileName,
    };
  });

// -----------------------------------------------------------------------------
// 8c. Admin: list applications (with Mock Stripe record) for the review tab
// -----------------------------------------------------------------------------
export const adminListAiOnboardingApplicationsFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    try {
      await requireAdminCaller(adminClient, data.accessToken);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Forbidden." };
    }

    const { data: rows, error } = await adminClient
      .from("ai_onboarding_applications")
      .select(`*, mock_stripe_identity_records(${MOCK_STRIPE_COLUMNS})`)
      .order("created_at", { ascending: true })
      .limit(500);

    if (error) {
      return {
        error:
          "Failed to load AI onboarding applications. Make sure database/006_ai_onboarding_agent.sql has been run.",
      };
    }

    const applications: AiOnboardingAdminRow[] = ((rows ?? []) as Array<Record<string, unknown>>).map(
      (row) => {
        const extracted = (row["ai_extracted_json"] ?? {}) as Record<string, unknown>;
        const rawStripe = row["mock_stripe_identity_records"];
        const stripe = (Array.isArray(rawStripe) ? rawStripe[0] : rawStripe) as
          | MockStripeIdentityRecordLike
          | null
          | undefined;
        const signature = String(row["agreement_signature"] ?? "");
        return {
          id: String(row["id"]),
          email: String(row["email"] ?? ""),
          accountType: row["account_type"] === "seller" ? "seller" : "buyer",
          documentType: String(row["document_type"] ?? ""),
          status: row["status"] as AiOnboardingStatus,
          stripeMatchStatus: row["stripe_match_status"] as StripeMatchStatus,
          aiFields: sanitizeExtractedFields(extracted["ai_fields"]),
          mergedFields: sanitizeExtractedFields(extracted["merged_fields"]),
          fieldSources: (extracted["field_sources"] ?? {}) as Partial<Record<AiFieldKey, FieldSource>>,
          prefilledFields: (row["ai_prefilled_fields"] as string[] | null) ?? [],
          submitted: {
            fullLegalName: String(row["submitted_full_name"] ?? ""),
            dateOfBirth: String(row["submitted_dob"] ?? ""),
            documentNumber: String(row["submitted_document_number"] ?? ""),
            addressLine: String(row["submitted_address"] ?? ""),
            city: String(row["submitted_city"] ?? ""),
            stateCode: String(row["submitted_state_code"] ?? ""),
            zipCode: String(row["submitted_zip_code"] ?? ""),
          },
          stripeRecord: stripe ? toStripeSummary(stripe) : null,
          agreementAccepted: Boolean(row["agreement_accepted"]),
          hasDrawnSignature: signature.startsWith("data:"),
          rejectionReason: (row["rejection_reason"] as string | null) ?? null,
          reviewedAt: (row["reviewed_at"] as string | null) ?? null,
          otpSentAt: (row["otp_sent_at"] as string | null) ?? null,
          authUserId: (row["auth_user_id"] as string | null) ?? null,
          createdAt: String(row["created_at"] ?? ""),
        };
      },
    );

    return { applications };
  });

// -----------------------------------------------------------------------------
// 8d. Admin: short-lived (60s) signed URL for the uploaded ID image
// -----------------------------------------------------------------------------
export const adminGetAiOnboardingDocumentUrlFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; applicationId: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    try {
      await requireAdminCaller(adminClient, data.accessToken);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Forbidden." };
    }
    const { data: app } = await adminClient
      .from("ai_onboarding_applications")
      .select("storage_path")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (!app?.storage_path) return { error: "Application not found." };

    const { data: signed, error } = await adminClient.storage
      .from(AI_ONBOARDING_BUCKET)
      .createSignedUrl(String(app.storage_path), 60);
    if (error || !signed?.signedUrl) {
      return { error: "Failed to generate temporary document view URL." };
    }
    return { signedUrl: signed.signedUrl };
  });

async function sendFirstTimeOtpEmail(
  adminClient: SupabaseClient,
  email: string,
  fullName: string,
): Promise<{ ok: true } | { error: string }> {
  const origin = getAppOrigin();
  const { data: linkData, error } = await adminClient.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: `${origin}/first-time-login` },
  });
  if (error || !linkData?.properties?.email_otp) {
    return { error: error?.message || "Unable to generate a one-time login code." };
  }
  const otpCode = linkData.properties.email_otp;
  try {
    await sendBrevoEmail({
      toEmail: email,
      toName: fullName,
      subject: `Your OpenBid account is approved — login code ${otpCode}`,
      title: "Your account has been approved",
      paragraphs: [
        `Hello ${fullName}, an OpenBid administrator has approved your Government ID application.`,
        `Your one-time login code is: ${otpCode}`,
        "Open the First-time Login page, enter your email address and this code, then create your permanent password.",
        "Your identity is already verified and your location was filled in from your ID. After setting your password you only need to complete your Buyer/Seller preferences.",
        "This code expires shortly. If it expires, request a new code from the First-time Login page.",
      ],
      ctaLabel: "Open First-time Login",
      ctaUrl: `${origin}/first-time-login?email=${encodeURIComponent(email)}`,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to send OTP email via Brevo." };
  }
  return { ok: true };
}

// -----------------------------------------------------------------------------
// 8e. Admin: approve → create Auth user, verified ID, location, agreements, OTP
// -----------------------------------------------------------------------------
export const adminApproveAiOnboardingFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; applicationId: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    let caller: { id: string };
    try {
      caller = await requireAdminCaller(adminClient, data.accessToken);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Forbidden." };
    }

    const { data: app, error: appErr } = await adminClient
      .from("ai_onboarding_applications")
      .select("*")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (appErr || !app) return { error: "Application not found." };
    if (app.status !== "pending_admin_approval") {
      return { error: `This application is already ${String(app.status).replaceAll("_", " ")}.` };
    }

    const email = String(app.email).trim().toLowerCase();
    const fullName = String(app.submitted_full_name).trim();
    const accountType: RegistrationAccountType = app.account_type === "seller" ? "seller" : "buyer";
    const stateCode = normalizeUsStateCode(app.submitted_state_code);
    if (!stateCode) {
      return { error: "Application has no valid US state. Reject it and ask the applicant to resubmit." };
    }

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("id")
      .ilike("email", escapeIlike(email))
      .limit(1);
    if (existingProfile && existingProfile.length > 0) {
      return {
        error:
          "An account with this email already exists. Reject this application and ask the applicant to sign in instead.",
      };
    }

    // 1. Create the Auth user with a random internal password the user never sees.
    const randomBytes = crypto.getRandomValues(new Uint8Array(32));
    const tempPassword = `${Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("")}Aa1!`;
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        full_legal_name: fullName,
        account_type: accountType,
        state_code: stateCode,
        terms_accepted: true,
        privacy_acknowledged: true,
        must_set_password: true,
        onboarding_source: "ai_document_agent",
      },
    });
    if (createErr || !created?.user) {
      return { error: createErr?.message || "Unable to create the user account." };
    }
    const userId = created.user.id;
    const now = new Date().toISOString();
    const oldPath = String(app.storage_path);
    let movedToPath: string | null = null;

    try {
      // 2. Signed agreement record + PDF (mirrors /register).
      const signature = String(app.agreement_signature ?? "").trim();
      const agreementRecord: SignedAgreementRecord = {
        accepted: true,
        signature,
        signed_at: String(app.created_at ?? now),
        version: "2026-v1",
        summary: accountType === "buyer" ? BUYER_AGREEMENT_SUMMARY : SELLER_AGREEMENT_SUMMARY,
      };
      const agreements: ProfileAgreements =
        accountType === "buyer"
          ? { buyer_agreement: agreementRecord }
          : { seller_agreement: agreementRecord };
      const eSignature = `${accountType === "buyer" ? "Buyer" : "Seller"} Agreement (${signature.startsWith("data:") ? "Drawn e-signature" : signature})`;

      try {
        const pdf = await generateSignedAgreementsPdfBytes({
          fullName,
          email,
          accountType,
          stateCode,
          signedAt: agreementRecord.signed_at,
          referenceId: userId,
          buyerAgreement: agreements.buyer_agreement,
          sellerAgreement: agreements.seller_agreement,
        });
        const pdfPath = `signed-agreements/${userId}/${pdf.fileName}`;
        const { error: pdfErr } = await adminClient.storage
          .from(AI_ONBOARDING_BUCKET)
          .upload(pdfPath, pdf.bytes, { contentType: "application/pdf", upsert: true });
        if (!pdfErr) agreements.pdf_path = pdfPath;
        agreements.pdf_file_name = pdf.fileName;
      } catch {
        // The PDF is regenerated on demand by getAgreementPdfServerFn if needed.
      }

      // 3. Profile (created by the handle_new_user trigger) — state, agreements, flag.
      const { error: profileErr } = await adminClient
        .from("profiles")
        .update({
          full_legal_name: fullName,
          account_type: accountType,
          e_signature: eSignature,
          preferences: {
            state_code: stateCode,
            agreements,
            must_set_password: true,
            onboarding_source: "ai_document_agent",
            ai_onboarding_application_id: String(app.id),
          },
        })
        .eq("id", userId);
      if (profileErr) throw new Error(`Failed to record profile: ${profileErr.message}`);

      // 4. Ensure the buyer/seller role exists (the signup trigger normally adds it).
      const { data: roleRow } = await adminClient
        .from("roles")
        .select("id")
        .eq("code", accountType)
        .single();
      if (roleRow) {
        const { data: activeRole } = await adminClient
          .from("user_roles")
          .select("user_id")
          .eq("user_id", userId)
          .eq("role_id", roleRow.id)
          .is("revoked_at", null)
          .limit(1);
        if (!activeRole || activeRole.length === 0) {
          await adminClient.from("user_roles").insert({
            user_id: userId,
            role_id: roleRow.id,
            assigned_by: caller.id,
            assigned_at: now,
            revoked_at: null,
          });
        }
      }

      // 5. Verified identity submission + document + append-only audit entry.
      const submissionId = crypto.randomUUID();
      const { error: subErr } = await adminClient.from("identity_submissions").insert({
        id: submissionId,
        user_id: userId,
        document_type: app.document_type,
        status: "verified",
        attestation_confirmed: true,
        reviewer_id: caller.id,
        reviewed_at: now,
        decision_reason: `Approved via AI Document-First Onboarding (Mock Stripe: ${String(app.stripe_match_status).replace("_", " ")}).`,
        internal_notes: `ai_onboarding_application_id=${String(app.id)}`,
      });
      if (subErr) throw new Error(`Failed to record verified identity: ${subErr.message}`);

      const fileMeta = ((app.ai_extracted_json ?? {}) as {
        file?: { mime?: string; size?: number; sha256?: string };
      }).file;
      const ext = oldPath.split(".").pop() || "jpg";
      const newPath = `${userId}/${submissionId}/${crypto.randomUUID()}.${ext}`;
      const { error: moveErr } = await adminClient.storage
        .from(AI_ONBOARDING_BUCKET)
        .move(oldPath, newPath);
      if (!moveErr) movedToPath = newPath;
      const finalPath = movedToPath ?? oldPath;

      const { error: docErr } = await adminClient.from("identity_documents").insert({
        submission_id: submissionId,
        user_id: userId,
        document_side: app.document_type === "us_passport" ? "identity_page" : "front",
        storage_path: finalPath,
        mime_type: fileMeta?.mime || EXTENSION_TO_MIME[ext] || "image/jpeg",
        file_size_bytes: Math.max(1, Number(fileMeta?.size ?? 1)),
        sha256_hash: fileMeta?.sha256 ?? null,
      });
      if (docErr) throw new Error(`Failed to record ID document: ${docErr.message}`);

      await adminClient.from("identity_review_audit").insert({
        submission_id: submissionId,
        reviewer_id: caller.id,
        previous_status: "not_started",
        new_status: "verified",
        reason: "Government ID approved through the AI Onboarding Queue.",
        internal_notes: `Mock Stripe match: ${String(app.stripe_match_status)}`,
      });

      // 6. Auto-populate the preferred location from the approved ID / Mock Stripe DB.
      const city = String(app.submitted_city ?? "").trim();
      const zip = String(app.submitted_zip_code ?? "").trim();
      if (city) {
        const resolved = resolveApproximateUsLocation(stateCode, city, zip || undefined);
        const { error: locErr } = await adminClient.from("user_locations").upsert({
          user_id: userId,
          entry_mode: "manual",
          location_label: resolved.label,
          state_code: stateCode,
          city,
          zip_code: zip || null,
          latitude: resolved.latitude,
          longitude: resolved.longitude,
          radius_miles: 25,
          location_confirmed: true,
        });
        if (locErr) throw new Error(`Failed to save location: ${locErr.message}`);
      }

      // 7. Mark the application approved.
      const { error: appUpdErr } = await adminClient
        .from("ai_onboarding_applications")
        .update({
          status: "approved",
          reviewed_by: caller.id,
          reviewed_at: now,
          auth_user_id: userId,
          storage_path: finalPath,
        })
        .eq("id", String(app.id));
      if (appUpdErr) throw new Error(`Failed to update application: ${appUpdErr.message}`);
    } catch (err) {
      // Roll back the half-provisioned account so the admin can retry cleanly.
      if (movedToPath) {
        await adminClient.storage.from(AI_ONBOARDING_BUCKET).move(movedToPath, oldPath);
      }
      await adminClient.auth.admin.deleteUser(userId);
      return { error: err instanceof Error ? err.message : "Approval failed." };
    }

    // 8. Send the 6-digit first-time login OTP via Brevo.
    const otp = await sendFirstTimeOtpEmail(adminClient, email, fullName);
    if ("error" in otp) {
      return {
        ok: true as const,
        message: `Account approved, but the OTP email failed (${otp.error}). Use "Resend OTP" to retry.`,
      };
    }
    await adminClient
      .from("ai_onboarding_applications")
      .update({ otp_sent_at: new Date().toISOString() })
      .eq("id", String(app.id));

    return {
      ok: true as const,
      message: `Approved ${email}. A one-time login code was emailed via Brevo.`,
    };
  });

// -----------------------------------------------------------------------------
// 8f. Admin: reject an application (and notify the applicant)
// -----------------------------------------------------------------------------
export const adminRejectAiOnboardingFn = createServerFn({ method: "POST" })
  .inputValidator((data: { accessToken: string; applicationId: string; reason: string }) => data)
  .handler(async ({ data }) => {
    const adminClient = getServiceClient();
    let caller: { id: string };
    try {
      caller = await requireAdminCaller(adminClient, data.accessToken);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Forbidden." };
    }
    const reason = (data.reason ?? "").trim();
    if (reason.length < 5) return { error: "Enter a rejection reason (at least 5 characters)." };

    const { data: app } = await adminClient
      .from("ai_onboarding_applications")
      .select("id, email, submitted_full_name, status")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (!app) return { error: "Application not found." };
    if (app.status !== "pending_admin_approval") {
      return { error: `This application is already ${String(app.status).replaceAll("_", " ")}.` };
    }

    const { error } = await adminClient
      .from("ai_onboarding_applications")
      .update({
        status: "rejected",
        reviewed_by: caller.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: reason,
      })
      .eq("id", String(app.id));
    if (error) return { error: "Failed to reject the application." };

    try {
      const origin = getAppOrigin();
      await sendBrevoEmail({
        toEmail: String(app.email),
        toName: String(app.submitted_full_name),
        subject: "Update on your OpenBid application",
        title: "Your application was not approved",
        paragraphs: [
          `Hello ${String(app.submitted_full_name)}, an administrator reviewed your Government ID application and could not approve it.`,
          `Reason: ${reason}`,
          "You can submit a new application with a clearer ID image, or register with the standard sign-up form.",
        ],
        ctaLabel: "Start a new application",
        ctaUrl: `${origin}/agent-onboarding`,
      });
    } catch {
      // Rejection stored; email is best-effort.
    }
    return { ok: true as const, message: "Application rejected and applicant notified." };
  });

// -----------------------------------------------------------------------------
// 8g. Public: (re)send the first-time OTP — approved users who still must set a password
// -----------------------------------------------------------------------------
export const requestFirstTimeOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string }) => data)
  .handler(async ({ data }) => {
    const email = String(data.email ?? "").trim().toLowerCase();
    // Always answer generically so this endpoint cannot be used to probe accounts.
    const generic = {
      ok: true as const,
      message: "If this email belongs to an approved application, a new code has been sent.",
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return generic;

    const adminClient = getServiceClient();
    const { data: app } = await adminClient
      .from("ai_onboarding_applications")
      .select("id, auth_user_id, submitted_full_name, otp_sent_at")
      .ilike("email", escapeIlike(email))
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!app?.auth_user_id) return generic;

    const { data: authUser } = await adminClient.auth.admin.getUserById(String(app.auth_user_id));
    if (authUser?.user?.user_metadata?.["must_set_password"] !== true) return generic;

    const lastSent = app.otp_sent_at ? new Date(String(app.otp_sent_at)).getTime() : 0;
    if (Date.now() - lastSent < 60_000) return generic;

    const result = await sendFirstTimeOtpEmail(adminClient, email, String(app.submitted_full_name));
    if ("ok" in result) {
      await adminClient
        .from("ai_onboarding_applications")
        .update({ otp_sent_at: new Date().toISOString() })
        .eq("id", String(app.id));
    }
    return generic;
  });

// -----------------------------------------------------------------------------
// 8h. Public: verify the first-time OTP → session tokens + redirect target
// -----------------------------------------------------------------------------
export const verifyFirstTimeOtpAndRedirectFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; token: string }) => data)
  .handler(async ({ data }) => {
    const parsed = firstTimeOtpSchema.safeParse(data);
    if (!parsed.success) {
      return { error: parsed.error.issues.map((i) => i.message).join(" ") };
    }
    const url = getServerEnv("VITE_SUPABASE_URL") || getServerEnv("SUPABASE_URL");
    const anonKey = getServerEnv("VITE_SUPABASE_ANON_KEY") || getServerEnv("SUPABASE_ANON_KEY");
    if (!url || !anonKey) return { error: "Server missing Supabase URL or anon key." };

    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: verified, error } = await authClient.auth.verifyOtp({
      email: parsed.data.email,
      token: parsed.data.token,
      type: "email",
    });
    if (error || !verified.session || !verified.user) {
      return { error: error?.message || "Invalid or expired code. Request a new one." };
    }

    const mustSetPassword = verified.user.user_metadata?.["must_set_password"] === true;
    return {
      ok: true as const,
      accessToken: verified.session.access_token,
      refreshToken: verified.session.refresh_token,
      mustSetPassword,
      redirectTo: mustSetPassword ? ("/set-password" as const) : ("/dashboard" as const),
    };
  });

// -----------------------------------------------------------------------------
// 8i. Authenticated: set the permanent password and clear must_set_password
// -----------------------------------------------------------------------------
export const completeFirstTimePasswordFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { accessToken: string; password: string; confirmPassword: string }) => data,
  )
  .handler(async ({ data }) => {
    const password = String(data.password ?? "");
    if (password.length < 8 || password.length > 128) {
      return { error: "Use 8-128 characters for your password." };
    }
    if (password !== data.confirmPassword) return { error: "Passwords do not match." };

    const adminClient = getServiceClient();
    let user: { id: string };
    try {
      user = await verifyAccessToken(adminClient, data.accessToken);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Authentication required." };
    }

    const { data: authUser, error: getErr } = await adminClient.auth.admin.getUserById(user.id);
    if (getErr || !authUser?.user) return { error: "Account not found." };
    const metadata = (authUser.user.user_metadata ?? {}) as Record<string, unknown>;
    if (metadata["must_set_password"] !== true) {
      return { error: "Your password is already set. Use Forgot Password to change it." };
    }

    const { error: updErr } = await adminClient.auth.admin.updateUserById(user.id, {
      password,
      user_metadata: { ...metadata, must_set_password: false },
    });
    if (updErr) return { error: updErr.message };

    const { data: profile } = await adminClient
      .from("profiles")
      .select("preferences")
      .eq("id", user.id)
      .maybeSingle();
    const prefs = (profile?.preferences as Record<string, unknown> | null | undefined) ?? {};
    await adminClient
      .from("profiles")
      .update({ preferences: { ...prefs, must_set_password: false } })
      .eq("id", user.id);

    return { ok: true as const };
  });
