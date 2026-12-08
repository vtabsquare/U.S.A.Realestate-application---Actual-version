import { buildBrandedEmailHtml, sendBrevoEmail } from "../_shared/brevo.ts";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

interface AuthHookPayload {
  user: {
    email?: string;
    user_metadata?: {
      full_legal_name?: string;
    };
  };
  email_data: {
    token: string;
    token_hash: string;
    redirect_to: string;
    email_action_type: "signup" | "recovery" | "magiclink" | "invite" | "email_change";
    site_url: string;
  };
}

async function verifyWebhookSignature(rawBody: string, headers: Headers): Promise<boolean> {
  const hookSecret = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.trim();
  if (!hookSecret) {
    // Allow local/dev testing if secret is intentionally unset; recommend setting in production.
    return true;
  }

  const msgId = headers.get("webhook-id") ?? "";
  const timestamp = headers.get("webhook-timestamp") ?? "";
  const signatureHeader = headers.get("webhook-signature") ?? "";
  if (!msgId || !timestamp || !signatureHeader) {
    return false;
  }

  const secretBase64 = hookSecret.replace(/^v1,whsec_/, "");
  const secretBytes = Uint8Array.from(atob(secretBase64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signedContent = `${msgId}.${timestamp}.${rawBody}`;
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedContent),
  );
  const expectedSig = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)));

  const signatures = signatureHeader.split(" ").map((part) => part.replace(/^v1,/, ""));
  return signatures.includes(expectedSig);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const rawBody = await req.text();
    const isValid = await verifyWebhookSignature(rawBody, req.headers);
    if (!isValid) {
      return jsonResponse({ error: "Invalid webhook signature" }, 401);
    }

    const payload = JSON.parse(rawBody) as AuthHookPayload;
    const email = payload.user?.email;
    const fullName = payload.user?.user_metadata?.full_legal_name;
    const { token_hash, email_action_type, redirect_to, site_url } = payload.email_data;

    if (!email) {
      return jsonResponse({ error: "Missing recipient email" }, 400);
    }

    const appBaseUrl = Deno.env.get("SITE_URL")?.trim() || redirect_to || site_url || "http://localhost:3000";
    const cleanOrigin = new URL(appBaseUrl).origin;

    let subject = "OpenBid Notification";
    let title = "OpenBid Account Action";
    let paragraphs: string[] = [];
    let ctaLabel = "Continue";
    let ctaUrl = cleanOrigin;

    if (email_action_type === "signup") {
      ctaUrl = `${cleanOrigin}/verify-email?token_hash=${encodeURIComponent(token_hash)}&type=signup`;
      subject = "Verify your email for OpenBid";
      title = "Verify your email address";
      paragraphs = [
        `Welcome${fullName ? `, ${fullName}` : ""}. Confirm your email address to continue onboarding on OpenBid.`,
        "After verifying your email, you will upload your government ID for manual review and complete your marketplace profile.",
      ];
      ctaLabel = "Verify Email Address";
    } else if (email_action_type === "recovery") {
      ctaUrl = `${cleanOrigin}/reset-password?token_hash=${encodeURIComponent(token_hash)}&type=recovery`;
      subject = "Reset your OpenBid password";
      title = "Reset your password";
      paragraphs = [
        "We received a request to reset your OpenBid password.",
        "Use the link below to set a new password. This link expires shortly for your security.",
      ];
      ctaLabel = "Reset Password";
    } else if (email_action_type === "email_change") {
      ctaUrl = `${cleanOrigin}/verify-email?token_hash=${encodeURIComponent(token_hash)}&type=email_change`;
      subject = "Confirm your new email address on OpenBid";
      title = "Confirm email change";
      paragraphs = ["Confirm your updated email address for your OpenBid account."];
      ctaLabel = "Confirm New Email";
    } else {
      ctaUrl = `${cleanOrigin}/verify-email?token_hash=${encodeURIComponent(token_hash)}&type=${encodeURIComponent(email_action_type)}`;
      subject = "Your OpenBid sign-in link";
      title = "Continue to OpenBid";
      paragraphs = ["Use the secure link below to continue signing in to OpenBid."];
      ctaLabel = "Continue to OpenBid";
    }

    const htmlContent = buildBrandedEmailHtml(title, paragraphs, ctaLabel, ctaUrl);
    const textContent = `${title}\n\n${paragraphs.join("\n\n")}\n\n${ctaLabel}: ${ctaUrl}`;

    await sendBrevoEmail({
      toEmail: email,
      toName: fullName,
      subject,
      htmlContent,
      textContent,
    });

    return jsonResponse({ ok: true });
  } catch (error) {
    console.error("send-auth-email error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ error: "Failed to dispatch auth email" }, 500);
  }
});
