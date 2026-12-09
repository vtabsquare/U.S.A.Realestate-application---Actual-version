import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { firstTimeOtpSchema } from "@/lib/ai-onboarding";
import { useAuth } from "@/lib/auth-context";
import { requestFirstTimeOtpFn, verifyFirstTimeOtpAndRedirectFn } from "@/lib/server-actions";
import { getSupabaseClient } from "@/lib/supabase";

type FirstTimeLoginSearch = { email?: string | undefined };

export const Route = createFileRoute("/first-time-login")({
  validateSearch: (search: Record<string, unknown>): FirstTimeLoginSearch => ({
    email: typeof search["email"] === "string" ? search["email"] : undefined,
  }),
  head: () => ({
    meta: [{ title: "First-time OTP Login | OpenBid" }],
  }),
  component: FirstTimeLoginPage,
});

function FirstTimeLoginPage() {
  const { email: searchEmail } = Route.useSearch();
  const navigate = useNavigate();
  const { refreshUserData } = useAuth();
  const [email, setEmail] = useState(searchEmail ?? "");
  const [code, setCode] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = firstTimeOtpSchema.safeParse({ email, token: code });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => i.message));
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      setIssues(["Supabase backend is not configured yet."]);
      return;
    }

    setIssues([]);
    setNotice("");
    setSubmitting(true);
    try {
      const res = await verifyFirstTimeOtpAndRedirectFn({ data: parsed.data });
      if (!res || "error" in res) {
        setIssues([res && "error" in res ? String(res.error) : "Verification failed."]);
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
      setIssues([err instanceof Error ? err.message : "Verification failed."]);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setIssues(["Enter the email address from your application."]);
      return;
    }
    setIssues([]);
    const res = await requestFirstTimeOtpFn({ data: { email: cleanEmail } });
    setCooldown(60);
    setNotice(res && "message" in res ? String(res.message) : "Request received.");
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading login-heading">
        <div>
          <p className="eyebrow">Admin approved</p>
          <h1>First-time OTP login</h1>
          <p className="form-intro">
            Enter the email from your AI onboarding application and the one-time code we emailed
            when an administrator approved it. Next, you will create your permanent password.
          </p>
        </div>
      </div>

      <form className="auth-form login-form" onSubmit={handleSubmit} noValidate>
        <div className="field-group">
          <label htmlFor="ftl-email">Email address</label>
          <input
            id="ftl-email"
            className="form-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            maxLength={255}
            required
          />
        </div>
        <div className="field-group">
          <label htmlFor="ftl-code">One-time code</label>
          <input
            id="ftl-code"
            className="form-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="6-digit code"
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
        {notice && (
          <p className="form-message form-message-info" role="status">
            {notice}
          </p>
        )}

        <button className="primary-action" type="submit" disabled={submitting}>
          <KeyRound className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
          {submitting ? "Verifying..." : "Verify & continue"} <span aria-hidden="true">→</span>
        </button>
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0}
          className="min-h-[44px] w-full rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-60"
        >
          {cooldown > 0 ? `Request a new code in ${cooldown}s` : "Request a new code"}
        </button>
        <p className="form-footnote">
          Already set your password?{" "}
          <Link to="/login" className="font-semibold underline">
            Sign in
          </Link>
          {" · "}
          No application yet?{" "}
          <Link to="/agent-onboarding" className="font-semibold underline">
            Fast-track with Government ID
          </Link>
        </p>
      </form>
    </MarketplaceAuthFrame>
  );
}
