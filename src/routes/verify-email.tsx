import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Mail } from "lucide-react";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { useAuth } from "@/lib/auth-context";
import { getAppBaseUrl, getSupabaseClient } from "@/lib/supabase";
import { resendVerificationBrevoServerFn } from "@/lib/server-actions";

type VerifySearch = {
  email?: string | undefined;
  token_hash?: string | undefined;
  type?: string | undefined;
  code?: string | undefined;
};

export const Route = createFileRoute("/verify-email")({
  validateSearch: (search: Record<string, unknown>): VerifySearch => ({
    email: typeof search["email"] === "string" ? search["email"] : undefined,
    token_hash: typeof search["token_hash"] === "string" ? search["token_hash"] : undefined,
    type: typeof search["type"] === "string" ? search["type"] : undefined,
    code: typeof search["code"] === "string" ? search["code"] : undefined,
  }),
  head: () => ({
    meta: [{ title: "Verify your email | OpenBid" }],
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { email: searchEmail, token_hash, type, code } = Route.useSearch();
  const navigate = useNavigate();
  const { refreshUserData } = useAuth();
  const [status, setStatus] = useState<"pending" | "verifying" | "verified" | "error">(
    token_hash || code ? "verifying" : "pending",
  );
  const [message, setMessage] = useState("");
  const [emailInput, setEmailInput] = useState(searchEmail ?? "");
  const [otpCode, setOtpCode] = useState("");
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => setCooldownSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    async function verifyToken() {
      if (!supabase) return;
      if (token_hash && type) {
        const otpType =
          type === "email_change"
            ? "email_change"
            : type === "recovery"
              ? "recovery"
              : type === "magiclink"
                ? "magiclink"
                : "signup";
        const { error } = await supabase.auth.verifyOtp({
          token_hash,
          type: otpType,
        });
        if (error) {
          setStatus("error");
          setMessage(error.message);
          return;
        }
        await refreshUserData();
        setStatus("verified");
        setMessage("Your email address is verified. You can now continue to identity verification.");
        return;
      }

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          setStatus("error");
          setMessage(error.message);
          return;
        }
        await refreshUserData();
        setStatus("verified");
        setMessage("Your email address is verified. You can now continue onboarding.");
      }
    }

    if (token_hash || code) {
      verifyToken();
    }
  }, [token_hash, type, code, refreshUserData]);

  async function handleResend() {
    const targetEmail = emailInput.trim();
    if (!targetEmail) {
      setMessage("Enter the email address you registered with.");
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      setMessage("Supabase is not configured yet.");
      return;
    }

    const res = await resendVerificationBrevoServerFn({
      data: {
        email: targetEmail,
        origin: getAppBaseUrl(),
      },
    });

    if (res && "error" in res && res.error) {
      setMessage(String(res.error));
      return;
    }

    setCooldownSeconds(60);
    setMessage(`A fresh 6-digit verification code was sent to ${targetEmail} via Brevo.`);
  }

  async function handleVerifyOtp() {
    const targetEmail = emailInput.trim();
    const token = otpCode.trim();
    if (!targetEmail || token.length < 6) {
      setMessage("Enter your email address and the 6-digit verification code.");
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      setMessage("Supabase is not configured yet.");
      return;
    }

    setVerifyingOtp(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.verifyOtp({
        email: targetEmail,
        token,
        type: "email",
      });

      if (error) {
        setStatus("error");
        setMessage(error.message);
        return;
      }

      await refreshUserData();
      setStatus("verified");
      setMessage("Your email address is verified. You can now continue to identity verification.");
    } finally {
      setVerifyingOtp(false);
    }
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading">
        <div>
          <p className="eyebrow">Account verification</p>
          <h1>
            {status === "verified"
              ? "Email verified"
              : status === "verifying"
                ? "Verifying your email..."
                : "Check your inbox"}
          </h1>
          <p className="form-intro">
            {status === "verified"
              ? "Your email is confirmed. Next, upload your government ID for manual review."
              : "We sent a verification link via Brevo to confirm your email address."}
          </p>
        </div>
      </div>

      <div className="mt-6 space-y-5">
        {status === "verified" ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" />
              Verification complete
            </div>
            <p className="mt-2 text-sm text-emerald-900">{message}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate({ to: "/onboarding/identity" })}
                className="primary-action"
              >
                Continue to ID Verification →
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface-soft p-4 text-sm text-muted-foreground">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Mail className="h-4 w-4 text-primary" />
                Verification code sent
              </div>
              <p className="mt-1.5">
                Enter the verification code sent via Brevo to{" "}
                <strong>{emailInput || "your email address"}</strong>. Check your spam or promotions
                folder if it does not appear within a minute.
              </p>
            </div>

            <div className="field-group">
              <label htmlFor="resend-email">Email address</label>
              <input
                id="resend-email"
                className="form-input"
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="field-group">
              <label htmlFor="otp-code">Verification code</label>
              <input
                id="otp-code"
                className="form-input"
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                placeholder="Enter verification code"
              />
            </div>

            {message && (
              <p
                className={`form-message ${status === "error" ? "form-message-error" : "form-message-info"}`}
                role="status"
              >
                {message}
              </p>
            )}

            <button
              type="button"
              onClick={handleVerifyOtp}
              disabled={verifyingOtp}
              className="primary-action"
            >
              {verifyingOtp ? "Verifying..." : "Verify Code →"}
            </button>

            <button
              type="button"
              onClick={handleResend}
              disabled={cooldownSeconds > 0}
              className="min-h-[44px] w-full rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-60"
            >
              {cooldownSeconds > 0
                ? `Resend code in ${cooldownSeconds}s`
                : "Resend verification code"}
            </button>

            <p className="form-footnote">
              Already verified? <Link to="/login" className="font-semibold underline">Sign in</Link>
            </p>
          </div>
        )}
      </div>
    </MarketplaceAuthFrame>
  );
}
