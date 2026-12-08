import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { resetPasswordSchema } from "@/lib/auth-form-schemas";
import { getSupabaseClient } from "@/lib/supabase";

type ResetSearch = {
  email?: string | undefined;
};

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): ResetSearch => ({
    email: typeof search["email"] === "string" ? search["email"] : undefined,
  }),
  head: () => ({
    meta: [{ title: "Reset password | OpenBid" }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { email: searchEmail } = Route.useSearch();
  const navigate = useNavigate();
  const [emailInput, setEmailInput] = useState(searchEmail ?? "");
  const [resetCode, setResetCode] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const parsed = resetPasswordSchema.safeParse({
      password: formData.get("password"),
      confirmPassword: formData.get("confirmPassword"),
    });

    const nextIssues: string[] = [];
    if (!emailInput.trim()) {
      nextIssues.push("Enter your account email address.");
    }
    if (resetCode.trim().length < 6) {
      nextIssues.push("Enter the verification code sent to your email.");
    }
    if (!parsed.success) {
      nextIssues.push(...parsed.error.issues.map((i) => i.message));
    }

    if (nextIssues.length > 0 || !parsed.success) {
      setIssues(nextIssues);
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
      const { error: otpErr } = await supabase.auth.verifyOtp({
        email: emailInput.trim(),
        token: resetCode.trim(),
        type: "recovery",
      });

      if (otpErr) {
        setIssues([otpErr.message]);
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: parsed.data.password,
      });
      if (updateErr) {
        setIssues([updateErr.message]);
        return;
      }

      setNotice("Your password has been updated. Redirecting to sign in...");
      window.setTimeout(() => {
        navigate({ to: "/login" });
      }, 1400);
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Password update failed."]);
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
            Enter the verification code sent via Brevo and choose a new password.
          </p>
        </div>
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="field-group">
          <label htmlFor="reset-email">Email address</label>
          <input
            id="reset-email"
            type="email"
            className="form-input"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="you@example.com"
            required
          />
        </div>

        <div className="field-group">
          <label htmlFor="reset-code">Verification code</label>
          <input
            id="reset-code"
            type="text"
            inputMode="numeric"
            maxLength={10}
            className="form-input"
            value={resetCode}
            onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ""))}
            placeholder="Enter code from email"
            required
          />
        </div>

        <div className="field-group">
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            name="password"
            type="password"
            className="form-input"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            required
          />
        </div>

        <div className="field-group">
          <label htmlFor="confirm-new-password">Confirm new password</label>
          <input
            id="confirm-new-password"
            name="confirmPassword"
            type="password"
            className="form-input"
            autoComplete="new-password"
            placeholder="Re-enter password"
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
          {submitting ? "Updating password..." : "Verify Code & Update Password →"}
        </button>
        <p className="form-footnote">
          <Link to="/login" className="font-semibold underline">
            Return to sign in
          </Link>
        </p>
      </form>
    </MarketplaceAuthFrame>
  );
}
