import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { forgotPasswordSchema } from "@/lib/auth-form-schemas";
import { getAppBaseUrl, getSupabaseClient } from "@/lib/supabase";
import { requestPasswordResetBrevoServerFn } from "@/lib/server-actions";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [{ title: "Forgot password | OpenBid" }],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const parsed = forgotPasswordSchema.safeParse({
      email: formData.get("email"),
    });

    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => i.message));
      setNotice("");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setIssues(["Supabase is not configured yet."]);
      return;
    }

    setIssues([]);
    setSubmitting(true);

    try {
      const res = await requestPasswordResetBrevoServerFn({
        data: {
          email: parsed.data.email,
          origin: getAppBaseUrl(),
        },
      });
      if (res && "error" in res && res.error) {
        setIssues([String(res.error)]);
        return;
      }
      await navigate({
        to: "/reset-password",
        search: { email: parsed.data.email },
      });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Failed to request password reset."]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading login-heading">
        <div>
          <p className="eyebrow">Account recovery</p>
          <h1>Reset your password</h1>
          <p className="form-intro">
            Enter your account email and we will send a secure password recovery link via Brevo.
          </p>
        </div>
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="field-group">
          <label htmlFor="reset-email">Email address</label>
          <input
            id="reset-email"
            name="email"
            type="email"
            className="form-input"
            placeholder="you@example.com"
            required
          />
        </div>

        {issues.length > 0 && (
          <div className="form-message form-message-error" role="alert">
            <ul>
              {issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        {notice && (
          <p className="form-message form-message-info" role="status">
            {notice}
          </p>
        )}

        <button className="primary-action" type="submit" disabled={submitting}>
          {submitting ? "Sending reset link..." : "Send reset link →"}
        </button>
        <p className="form-footnote">
          Remembered your password?{" "}
          <Link to="/login" className="font-semibold underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </MarketplaceAuthFrame>
  );
}
