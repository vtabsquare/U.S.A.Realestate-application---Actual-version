import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { firstTimeOtpSchema } from "@/lib/ai-onboarding";
import { useAuth } from "@/lib/auth-context";
import { loginSchema } from "@/lib/auth-form-schemas";
import { requestFirstTimeOtpFn, verifyFirstTimeOtpAndRedirectFn } from "@/lib/server-actions";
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
  const { user, isEmailVerified, refreshUserData } = useAuth();
  const [signInMode, setSignInMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [issues, setIssues] = useState<string[]>([]);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (user && isEmailVerified) {
      navigate({ to: "/" });
    }
  }, [user, isEmailVerified, navigate]);

  async function handleResendOtp() {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setIssues(["Enter the email address from your application first."]);
      return;
    }
    setIssues([]);
    const res = await requestFirstTimeOtpFn({ data: { email: cleanEmail } });
    setCooldown(60);
    setNotice(res && "message" in res ? String(res.message) : "Verification code sent.");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) {
      setIssues([
        "Supabase backend is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.",
      ]);
      return;
    }

    if (signInMode === "otp") {
      const parsed = firstTimeOtpSchema.safeParse({ email, token: otpCode });
      if (!parsed.success) {
        setIssues(parsed.error.issues.map((issue) => issue.message));
        return;
      }
      setIssues([]);
      setNotice("");
      setSubmitting(true);
      try {
        const res = await verifyFirstTimeOtpAndRedirectFn({ data: parsed.data });
        if (!res || "error" in res) {
          setIssues([res && "error" in res ? String(res.error) : "OTP verification failed."]);
          return;
        }
        const { error } = await supabase.auth.setSession({
          access_token: res.accessToken,
          refresh_token: res.refreshToken,
        });
        if (error) {
          setIssues([error.message]);
          return;
        }
        await refreshUserData();
        await navigate({ to: res.redirectTo, replace: true });
      } catch (err) {
        setIssues([err instanceof Error ? err.message : "OTP verification failed."]);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const formData = new FormData(event.currentTarget);
    const result = loginSchema.safeParse({
      email,
      password: formData.get("password"),
    });

    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setUnverifiedEmail(null);
      return;
    }

    setIssues([]);
    setNotice("");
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
        <div
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-surface-soft p-1"
          role="tablist"
          aria-label="Sign-in method"
        >
          <button
            type="button"
            role="tab"
            aria-selected={signInMode === "password"}
            onClick={() => {
              setSignInMode("password");
              setIssues([]);
              setNotice("");
            }}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
              signInMode === "password"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Password
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={signInMode === "otp"}
            onClick={() => {
              setSignInMode("otp");
              setIssues([]);
              setNotice("");
            }}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
              signInMode === "otp"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            First-Time OTP
          </button>
        </div>

        <div className="field-group">
          <label htmlFor="login-email">Email address</label>
          <input
            className="form-input"
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={255}
            required
          />
        </div>

        {signInMode === "password" ? (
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
        ) : (
          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor="login-otp">6-digit approval OTP</label>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={cooldown > 0}
                className="text-action disabled:opacity-50"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Send / Resend OTP"}
              </button>
            </div>
            <input
              className="form-input"
              id="login-otp"
              name="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Enter 6-digit code from email"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
              maxLength={8}
              required
            />
          </div>
        )}

        {notice && (
          <p className="form-message form-message-info" role="status">
            {notice}
          </p>
        )}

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
          {submitting
            ? signInMode === "otp"
              ? "Verifying OTP..."
              : "Signing in..."
            : signInMode === "otp"
              ? "Verify OTP & Set Password"
              : "Sign in"}{" "}
          <span aria-hidden="true">→</span>
        </button>
        <div className="login-divider">
          <span>ONE SHARED ACCOUNT FOR WEB & ANDROID</span>
        </div>
        <p className="form-footnote">
          Your profile, identity verification status, preferences, and saved US location stay synced.
        </p>
        <div className="grid gap-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3 text-xs">
          <Link to="/agent-onboarding" className="font-semibold text-violet-800 underline">
            Fast-Track with Government ID (AI Agent) →
          </Link>
        </div>
      </form>
    </MarketplaceAuthFrame>
  );
}
