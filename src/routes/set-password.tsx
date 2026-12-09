import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { resetPasswordSchema } from "@/lib/auth-form-schemas";
import { useAuth } from "@/lib/auth-context";
import { completeFirstTimePasswordFn } from "@/lib/server-actions";
import { getSupabaseClient } from "@/lib/supabase";

export const Route = createFileRoute("/set-password")({
  head: () => ({
    meta: [{ title: "Create your password | OpenBid" }],
  }),
  component: SetPasswordPage,
});

function SetPasswordPage() {
  const navigate = useNavigate();
  const { loading, session, user, refreshUserData } = useAuth();
  const [issues, setIssues] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const mustSetPassword = user?.user_metadata?.["must_set_password"] === true;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const parsed = resetPasswordSchema.safeParse({
      password: formData.get("password"),
      confirmPassword: formData.get("confirmPassword"),
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => i.message));
      return;
    }
    if (!session) {
      setIssues(["Your login session expired. Use First-time OTP Login again."]);
      return;
    }

    setIssues([]);
    setSubmitting(true);
    try {
      const res = await completeFirstTimePasswordFn({
        data: {
          accessToken: session.access_token,
          password: parsed.data.password,
          confirmPassword: parsed.data.confirmPassword,
        },
      });
      if (!res || "error" in res) {
        setIssues([res && "error" in res ? String(res.error) : "Failed to save password."]);
        return;
      }
      // Pull the updated user_metadata (must_set_password = false) into the session immediately.
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.updateUser({ data: { must_set_password: false } });
        await supabase.auth.refreshSession();
      }
      await refreshUserData();
      await navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Failed to save password."]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading login-heading">
        <div>
          <p className="eyebrow">Almost there</p>
          <h1>Create your permanent password</h1>
          <p className="form-intro">
            Your identity is verified and your location is saved. Set a password you will use for
            every future sign-in.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" />
      ) : !user ? (
        <div className="mt-6 space-y-4">
          <p className="form-message form-message-info">
            Sign in with the one-time code from your approval email first.
          </p>
          <Link to="/first-time-login" className="primary-action">
            Go to First-time OTP Login <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : !mustSetPassword ? (
        <div className="mt-6 space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              Your password is already set
            </div>
            <p className="mt-2">
              Use Forgot Password on the sign-in page if you need to change it.
            </p>
          </div>
          <Link to="/dashboard" className="primary-action">
            Continue to dashboard <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <p className="text-sm text-muted-foreground">
            Signed in as <strong className="text-foreground">{user.email}</strong>
          </p>
          <div className="field-group">
            <label htmlFor="sp-password">New password</label>
            <input
              id="sp-password"
              name="password"
              type="password"
              className="form-input"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              placeholder="At least 8 characters"
              required
            />
          </div>
          <div className="field-group">
            <label htmlFor="sp-confirm">Confirm password</label>
            <input
              id="sp-confirm"
              name="confirmPassword"
              type="password"
              className="form-input"
              autoComplete="new-password"
              maxLength={128}
              required
            />
          </div>

          {issues.length > 0 && (
            <div className="form-message form-message-error" role="alert">
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${issue}-${index}`}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          <button className="primary-action" type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Save password & continue"}{" "}
            <span aria-hidden="true">→</span>
          </button>
          <p className="form-footnote">
            After this, sign in on the standard sign-in page with your email and this password.
          </p>
        </form>
      )}
    </MarketplaceAuthFrame>
  );
}
