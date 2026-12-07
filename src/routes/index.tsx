import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { registrationSchema } from "@/lib/auth-form-schemas";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Create your account | OpenBid" },
      {
        name: "description",
        content: "Create your OpenBid profile to begin exploring property auctions.",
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

function RegisterPage() {
  const [accountType, setAccountType] = useState<"buyer" | "seller" | "both">("buyer");
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const result = registrationSchema.safeParse({
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      password: formData.get("password"),
      confirmPassword: formData.get("confirmPassword"),
      accountType,
      termsAccepted: formData.get("termsAccepted") === "on",
      privacyAcknowledged: formData.get("privacyAcknowledged") === "on",
    });

    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setNotice("");
      return;
    }

    setIssues([]);
    setNotice("Your details pass these checks. Account creation is not connected in this first stage.");
  }

  return (
    <MarketplaceAuthFrame mode="register">
      <div className="form-step-heading">
        <div>
          <p className="eyebrow">A good place to begin</p>
          <h1>Create your account</h1>
          <p className="form-intro">Set up your profile to start shaping a search that fits you.</p>
        </div>
        <span className="step-count">01 <span>/ 04</span></span>
      </div>

      <div className="onboarding-progress" aria-label="Onboarding step 1 of 4">
        <span className="is-current" />
        <span />
        <span />
        <span />
      </div>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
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
            required
          />
        </div>

        <fieldset className="field-group account-type-fieldset">
          <legend>How will you use OpenBid?</legend>
          <div className="account-type-options">
            {([
              ["buyer", "Buyer"],
              ["seller", "Seller"],
              ["both", "Both"],
            ] as const).map(([value, label]) => (
              <label className={`account-type-option${accountType === value ? " is-selected" : ""}`} key={value}>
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
        </fieldset>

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
              required
            />
          </div>
        </div>

        <div className="consent-fields">
          <label className="checkbox-row">
            <input type="checkbox" name="termsAccepted" required />
            <span>I agree to the Terms and Conditions.</span>
          </label>
          <label className="checkbox-row">
            <input type="checkbox" name="privacyAcknowledged" required />
            <span>I acknowledge the Privacy Policy.</span>
          </label>
        </div>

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
        {notice && <p className="form-message form-message-info" role="status">{notice}</p>}

        <button className="primary-action" type="submit">
          Continue <span aria-hidden="true">→</span>
        </button>
        <p className="form-footnote">Email verification will be part of account setup. No phone number is needed.</p>
      </form>
    </MarketplaceAuthFrame>
  );
}