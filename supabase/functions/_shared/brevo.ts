export interface BrevoEmailPayload {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent: string;
}

export async function sendBrevoEmail(payload: BrevoEmailPayload): Promise<{ sent: boolean; messageId?: string; skippedReason?: string }> {
  const apiKey = Deno.env.get("BREVO_API_KEY")?.trim();
  const senderEmail = Deno.env.get("BREVO_SENDER_EMAIL")?.trim() || "harishkadhi18022001@gmail.com";
  const senderName = Deno.env.get("BREVO_SENDER_NAME")?.trim() || "OpenBid Marketplace";

  if (!apiKey) {
    console.warn("BREVO_API_KEY is not configured; email dispatch skipped.");
    return { sent: false, skippedReason: "BREVO_API_KEY_NOT_CONFIGURED" };
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: { email: senderEmail, name: senderName },
      to: [{ email: payload.toEmail, name: payload.toName || payload.toEmail }],
      subject: payload.subject,
      htmlContent: payload.htmlContent,
      textContent: payload.textContent,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Brevo API error (${response.status}): ${errText}`);
  }

  const body = (await response.json()) as { messageId?: string };
  return { sent: true, messageId: body.messageId };
}

export function buildBrandedEmailHtml(title: string, bodyParagraphs: string[], ctaLabel?: string, ctaUrl?: string): string {
  const paragraphsHtml = bodyParagraphs
    .map((p) => `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.6;">${escapeHtml(p)}</p>`)
    .join("");

  const buttonHtml =
    ctaLabel && ctaUrl
      ? `<div style="margin:24px 0;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#1d3557;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">
            ${escapeHtml(ctaLabel)}
          </a>
        </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;">
    <div style="font-size:18px;font-weight:700;color:#1d3557;letter-spacing:-0.03em;margin-bottom:20px;">OpenBid</div>
    <h1 style="margin:0 0 16px;font-size:20px;color:#0f172a;line-height:1.3;">${escapeHtml(title)}</h1>
    ${paragraphsHtml}
    ${buttonHtml}
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0 16px;" />
    <p style="margin:0;font-size:12px;color:#64748b;line-height:1.5;">
      OpenBid US Real Estate Auction Discovery Marketplace. If you did not request this email, you can safely ignore it.
    </p>
  </div>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
