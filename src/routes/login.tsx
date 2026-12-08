import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { useAuth } from "@/lib/auth-context";
import { loginSchema } from "@/lib/auth-form-schemas";
import { getSupabaseClient } from "@/lib/supabase";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in | OpenBid" },
      { name: "description", content: "Sign in to continue to your OpenBid property search." },
      { property: "og:title", content: "Sign in | OpenBid" },
      {
        property: "og:description",
        content: "Return to your OpenBid profile and property search.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const { user, isEmailVerified, isAdmin, refreshUserData } = useAuth();
  const [issues, setIssues] = useState<string[]>([]);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user && isEmailVerified) {
      navigate({ to: "/" });
    }
  }, [user, isEmailVerified, navigate]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const result = loginSchema.safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setUnverifiedEmail(null);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setIssues([
        "Supabase backend is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.",
      ]);
      return;
    }

    setIssues([]);
    setUnverifiedEmail(null);
    setSubmitting(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: result.data.email,
        password: result.data.password,
      });

      if (error) {
        if (error.message.toLowerCase().includes("email not confirmed")) {
          setUnverifiedEmail(result.data.email);
          setIssues(["Your email address is not verified yet. Please confirm it to continue."]);
          return;
        }
        setIssues([error.message]);
        return;
      }

      if (data.user && !data.user.email_confirmed_at) {
        await navigate({ to: "/verify-email", search: { email: result.data.email } });
        return;
      }

      await refreshUserData();
      await navigate({ to: "/" });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Sign-in failed. Please try again."]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading login-heading">
        <div>
          <p className="eyebrow">Welcome back</p>
          <h1>Sign in to OpenBid</h1>
          <p className="form-intro">
            Pick up where you left off across desktop web and Android PWA.
          </p>
        </div>
      </div>

      <form className="auth-form login-form" onSubmit={handleSubmit} noValidate>
        <div className="field-group">
          <label htmlFor="login-email">Email address</label>
          <input
            className="form-input"
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            maxLength={255}
            required
          />
        </div>

        <div className="field-group">
          <div className="field-label-row">
            <label htmlFor="login-password">Password</label>
            <Link className="text-action" to="/forgot-password">
              Forgot password?
            </Link>
          </div>
          <input
            className="form-input"
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            maxLength={128}
            required
          />
        </div>

        {issues.length > 0 && (
          <div className="form-message form-message-error" role="alert">
            <strong>Please review the following:</strong>
            <ul>
              {issues.map((issue, index) => (
                <li key={`${issue}-${index}`}>{issue}</li>
              ))}
            </ul>
            {unverifiedEmail && (
              <div className="mt-2">
                <Link
                  to="/verify-email"
                  search={{ email: unverifiedEmail }}
                  className="font-semibold underline"
                >
                  Resend verification email →
                </Link>
              </div>
            )}
          </div>
        )}

        <button className="primary-action" type="submit" disabled={submitting}>
          {submitting ? "Signing in..." : "Sign in"} <span aria-hidden="true">→</span>
        </button>
        <div className="login-divider">
          <span>ONE SHARED ACCOUNT FOR WEB & ANDROID</span>
        </div>
        <p className="form-footnote">
          Your profile, identity verification status, preferences, and saved US location stay synced.
        </p>
      </form>
    </MarketplaceAuthFrame>
  );
}
