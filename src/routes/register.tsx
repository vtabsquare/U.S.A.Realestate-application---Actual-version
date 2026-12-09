import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { AgreementSignature } from "@/components/agreement-signature";
import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { downloadPdfFromBase64 } from "@/lib/agreement-pdf";
import { useAuth } from "@/lib/auth-context";
import {
  registrationSchema,
  registrationWithAgreementsSchema,
  type RegistrationAccountType,
} from "@/lib/auth-form-schemas";
import { registerWithBrevoServerFn } from "@/lib/server-actions";
import { getAppBaseUrl, getSupabaseClient } from "@/lib/supabase";
import { US_STATES } from "@/lib/us-states";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Create your account | OpenBid" },
      {
        name: "description",
        content: "Create your OpenBid profile to begin exploring US property auctions.",
      },
      { property: "og:title", content: "Create your account | OpenBid" },
      {
        property: "og:description",
        content: "Start with a profile, then shape your property search around you.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegisterPage,
});

type RegisterStep = "account" | "agreement";

const ROLE_OPTIONS: ReadonlyArray<readonly [RegistrationAccountType, string]> = [
  ["buyer", "Buyer"],
  ["seller", "Seller"],
];

function RegisterPage() {
  const navigate = useNavigate();
  const { user, isEmailVerified } = useAuth();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [step, setStep] = useState<RegisterStep>("account");

  // Step 1 — account details (kept in React state so "Back" preserves every value)
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [accountType, setAccountType] = useState<RegistrationAccountType>("buyer");
  const [stateCode, setStateCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);

  // Step 2 — role agreement & e-signature
  const [buyerAgreementAccepted, setBuyerAgreementAccepted] = useState(false);
  const [buyerSignature, setBuyerSignature] = useState("");
  const [sellerAgreementAccepted, setSellerAgreementAccepted] = useState(false);
  const [sellerSignature, setSellerSignature] = useState("");

  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isBuyer = accountType === "buyer";
  const selectedState = US_STATES.find((st) => st.code === stateCode);

  useEffect(() => {
    if (user && isEmailVerified) {
      navigate({ to: "/" });
    }
  }, [user, isEmailVerified, navigate]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  function accountPayload() {
    return {
      fullName,
      email,
      password,
      confirmPassword,
      accountType,
      stateCode,
      termsAccepted,
      privacyAcknowledged,
    };
  }

  function handleContinue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = registrationSchema.safeParse(accountPayload());
    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setNotice("");
      return;
    }
    setIssues([]);
    setNotice("");
    setStep("agreement");
  }

  function handleBack() {
    setIssues([]);
    setNotice("");
    setStep("account");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = registrationWithAgreementsSchema.safeParse({
      ...accountPayload(),
      buyerAgreementAccepted: isBuyer ? buyerAgreementAccepted : false,
      buyerSignature: isBuyer ? buyerSignature : "",
      sellerAgreementAccepted: isBuyer ? false : sellerAgreementAccepted,
      sellerSignature: isBuyer ? "" : sellerSignature,
    });

    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setNotice("");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setIssues([
        "Supabase backend is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.",
      ]);
      setNotice("");
      return;
    }

    setIssues([]);
    setNotice("");
    setSubmitting(true);

    try {
      const res = await registerWithBrevoServerFn({
        data: {
          fullName: result.data.fullName,
          email: result.data.email,
          password: result.data.password,
          accountType: result.data.accountType,
          stateCode: result.data.stateCode,
          origin: getAppBaseUrl(),
          buyerAgreementAccepted: result.data.buyerAgreementAccepted,
          buyerSignature: result.data.buyerSignature,
          sellerAgreementAccepted: result.data.sellerAgreementAccepted,
          sellerSignature: result.data.sellerSignature,
        },
      });

      if (res && "error" in res && res.error) {
        setIssues([String(res.error)]);
        return;
      }

      if (res && "pdfBase64" in res && res.pdfBase64 && "pdfFileName" in res && res.pdfFileName) {
        downloadPdfFromBase64(String(res.pdfBase64), String(res.pdfFileName));
        setNotice(
          "Signed agreement PDF downloaded to your device and sent to OpenBid Admin. Redirecting to verification...",
        );
        await new Promise((resolve) => window.setTimeout(resolve, 450));
      }

      await navigate({
        to: "/verify-email",
        search: { email: result.data.email },
      });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Unable to create account right now."]);
    } finally {
      setSubmitting(false);
    }
  }

  const messages = (
    <>
      {issues.length > 0 && (
        <div className="form-message form-message-error" role="alert">
          <strong>Please review the following:</strong>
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
    </>
  );

  return (
    <MarketplaceAuthFrame mode="register">
      <div className="form-step-heading">
        <div>
          <p className="eyebrow">
            {step === "account" ? "Step 1A · Account details" : "Step 1B · Role agreement"}
          </p>
          <h1 ref={headingRef} tabIndex={-1}>
            {step === "account" ? "Create your account" : "Review & sign your agreement"}
          </h1>
          <p className="form-intro">
            {step === "account"
              ? "Set up your profile to start shaping a search that fits you."
              : "Your binding marketplace agreement is signed separately from your account details."}
          </p>
        </div>
        <span className="step-count">
          01 <span>/ 04</span>
        </span>
      </div>

      <div className="onboarding-progress" aria-label="Onboarding step 1 of 4">
        <span className="is-current" />
        <span />
        <span />
        <span />
      </div>

      {step === "account" ? (
        <form className="auth-form" onSubmit={handleContinue} noValidate>
          <div className="field-group">
            <label htmlFor="fullName">Full legal name</label>
            <input
              className="form-input"
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              placeholder="As shown on your government ID"
              maxLength={100}
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="email">Email address</label>
            <input
              className="form-input"
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={255}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <fieldset className="field-group account-type-fieldset">
            <legend>How will you use OpenBid?</legend>
            <div className="account-type-options">
              {ROLE_OPTIONS.map(([value, label]) => (
                <label
                  className={`account-type-option${accountType === value ? " is-selected" : ""}`}
                  key={value}
                >
                  <input
                    type="radio"
                    name="accountType"
                    value={value}
                    checked={accountType === value}
                    onChange={() => setAccountType(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="account-role-note">
              Each OpenBid account is dedicated to one role (Buyer or Seller). To participate as
              both, register separately using a different email address.
            </p>
          </fieldset>

          <div className="field-group">
            <label htmlFor="stateCode">Enrolled US state</label>
            <select
              className="form-input"
              id="stateCode"
              name="stateCode"
              value={stateCode}
              onChange={(event) => setStateCode(event.target.value)}
              required
            >
              <option value="" disabled>
                Select the state you are enrolling in
              </option>
              {US_STATES.map((state) => {
                const isEnabled = state.code === "CA";
                return (
                  <option
                    key={state.code}
                    value={state.code}
                    disabled={!isEnabled}
                    className={
                      isEnabled ? "font-semibold text-foreground" : "text-muted-foreground/45"
                    }
                  >
                    {isEnabled
                      ? `${state.name} (${state.code})`
                      : `${state.name} (${state.code}) — Coming soon`}
                  </option>
                );
              })}
            </select>
            <p className="account-role-note">
              Registration is currently open for California (CA) only; additional states are coming
              soon.
            </p>
          </div>

          <div className="credentials-grid">
            <div className="field-group">
              <label htmlFor="password">Create password</label>
              <input
                className="form-input"
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="confirmPassword">Confirm password</label>
              <input
                className="form-input"
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                placeholder="Enter it again"
                maxLength={128}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </div>
          </div>

          <div className="consent-fields">
            <label className="checkbox-row">
              <input
                type="checkbox"
                name="termsAccepted"
                checked={termsAccepted}
                onChange={(event) => setTermsAccepted(event.target.checked)}
                required
              />
              <span>I agree to the Terms and Conditions.</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                name="privacyAcknowledged"
                checked={privacyAcknowledged}
                onChange={(event) => setPrivacyAcknowledged(event.target.checked)}
                required
              />
              <span>I acknowledge the Privacy Policy.</span>
            </label>
          </div>

          {messages}

          <button className="primary-action" type="submit">
            Continue to Agreement <span aria-hidden="true">→</span>
          </button>
          <p className="form-footnote">
            Email verification is sent via Brevo. No phone number is required.
          </p>
          <p className="form-footnote">
            Have a US driver&apos;s license, state ID, or passport handy?{" "}
            <Link to="/agent-onboarding" className="font-semibold text-violet-800 underline">
              Fast-Track with Government ID (AI Agent)
            </Link>
          </p>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="registration-account-summary" aria-label="Account details summary">
            <span>
              <strong>{fullName.trim()}</strong> · {email.trim()}
            </span>
            <span>
              Role: <strong>{isBuyer ? "Buyer" : "Seller"}</strong> · Enrolled state:{" "}
              <strong>
                {selectedState ? `${selectedState.name} (${selectedState.code})` : stateCode}
              </strong>
            </span>
          </div>

          {isBuyer ? (
            <section
              className="agreement-card grid gap-3 rounded-2xl border border-violet-200 bg-violet-50/40 p-4"
              aria-labelledby="buyer-agreement-title"
            >
              <div className="agreement-card-header flex items-start justify-between gap-3">
                <div>
                  <span className="agreement-role-pill agreement-role-buyer inline-flex items-center rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-violet-700">
                    Buyer Agreement
                  </span>
                  <h2
                    id="buyer-agreement-title"
                    className="mt-1.5 text-sm font-bold tracking-tight text-slate-900"
                  >
                    Buyer Auction Purchase Agreement
                  </h2>
                  <p className="m-0 mt-0.5 text-xs text-slate-600">
                    Obligation to buy any property won via bidding
                  </p>
                </div>
                <span className="agreement-required-tag shrink-0 rounded-full bg-slate-200/75 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  Required
                </span>
              </div>
              <div className="agreement-terms-box grid gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600">
                <p className="m-0">
                  1. <strong className="text-slate-900">Obligation to Buy Upon Winning:</strong> By
                  participating in any property auction on OpenBid, you agree that placing a bid
                  constitutes a binding legal offer. If your bid is declared the winning bid, you
                  are obligated to buy and complete closing on that property under the auction
                  terms.
                </p>
                <p className="m-0">
                  2. <strong className="text-slate-900">No Post-Win Withdrawal:</strong> Winning
                  bidders may not retract, cancel, or walk away from a won auction except as
                  expressly permitted by written seller contingency or verified title defect.
                </p>
              </div>
              <label className="checkbox-row agreement-checkbox flex items-start gap-2.5 text-xs font-medium leading-snug text-slate-800">
                <input
                  type="checkbox"
                  name="buyerAgreementAccepted"
                  checked={buyerAgreementAccepted}
                  onChange={(event) => setBuyerAgreementAccepted(event.target.checked)}
                />
                <span>
                  I have read and agree to the Buyer Auction Purchase Agreement — if I participate
                  in a bid and win, I commit to buy the property.
                </span>
              </label>
              <AgreementSignature
                id="buyer-signature"
                label="Buyer E-Signature"
                value={buyerSignature}
                onChange={setBuyerSignature}
                signerHint={fullName}
              />
            </section>
          ) : (
            <section
              className="agreement-card grid gap-3 rounded-2xl border border-teal-200 bg-teal-50/35 p-4"
              aria-labelledby="seller-agreement-title"
            >
              <div className="agreement-card-header flex items-start justify-between gap-3">
                <div>
                  <span className="agreement-role-pill agreement-role-seller inline-flex items-center rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-800">
                    Seller Agreement
                  </span>
                  <h2
                    id="seller-agreement-title"
                    className="mt-1.5 text-sm font-bold tracking-tight text-slate-900"
                  >
                    Seller Auction Sale &amp; Exclusivity Agreement
                  </h2>
                  <p className="m-0 mt-0.5 text-xs text-slate-600">
                    Obligation to sell to the winning bidder and prohibition on selling apart
                    outside the auction
                  </p>
                </div>
                <span className="agreement-required-tag shrink-0 rounded-full bg-slate-200/75 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  Required
                </span>
              </div>
              <div className="agreement-terms-box grid gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600">
                <p className="m-0">
                  1. <strong className="text-slate-900">Obligation to Sell to Winning Bidder:</strong>{" "}
                  If a qualified buyer wins your listed property through bidding on OpenBid
                  (meeting any stated reserve), you are legally obligated to sell and convey the
                  property to that winning buyer under the auction closing terms.
                </p>
                <p className="m-0">
                  2. <strong className="text-slate-900">Prohibition on Selling Apart:</strong> You
                  agree not to sell, transfer, negotiate side agreements, or accept outside/apart
                  offers for the property while listed in an active auction or after a buyer has
                  won the bid.
                </p>
              </div>
              <label className="checkbox-row agreement-checkbox flex items-start gap-2.5 text-xs font-medium leading-snug text-slate-800">
                <input
                  type="checkbox"
                  name="sellerAgreementAccepted"
                  checked={sellerAgreementAccepted}
                  onChange={(event) => setSellerAgreementAccepted(event.target.checked)}
                />
                <span>
                  I have read and agree to the Seller Sale &amp; Exclusivity Agreement — I will
                  sell the property if won by bidding and will not sell it apart.
                </span>
              </label>
              <AgreementSignature
                id="seller-signature"
                label="Seller E-Signature"
                value={sellerSignature}
                onChange={setSellerSignature}
                signerHint={fullName}
              />
            </section>
          )}

          {messages}

          <div className="registration-step-actions">
            <button
              className="secondary-action"
              type="button"
              onClick={handleBack}
              disabled={submitting}
            >
              <span aria-hidden="true">←</span> Back to Account Details
            </button>
            <button className="primary-action" type="submit" disabled={submitting}>
              {submitting ? "Creating account..." : "Sign & Complete Registration"}{" "}
              <span aria-hidden="true">→</span>
            </button>
          </div>
          <p className="form-footnote">
            A signed PDF copy downloads to your device and is delivered to OpenBid Admin.
          </p>
        </form>
      )}
    </MarketplaceAuthFrame>
  );
}
