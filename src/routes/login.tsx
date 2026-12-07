import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { loginSchema } from "@/lib/auth-form-schemas";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in | OpenBid" },
      { name: "description", content: "Sign in to continue to your OpenBid property search." },
      { property: "og:title", content: "Sign in | OpenBid" },
      { property: "og:description", content: "Return to your OpenBid profile and property search." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const result = loginSchema.safeParse({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    if (!result.success) {
      setIssues(result.error.issues.map((issue) => issue.message));
      setNotice("");
      return;
    }

    setIssues([]);
    setNotice("Your details pass these checks. Sign-in is not connected in this first stage.");
  }

  return (
    <MarketplaceAuthFrame mode="login">
      <div className="form-step-heading login-heading">
        <div>
          <p className="eyebrow">Welcome back</p>
          <h1>Sign in to OpenBid</h1>
          <p className="form-intro">Pick up where you left off and return to your property search.</p>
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
            <button
              className="text-action"
              type="button"
              onClick={() => setNotice("Password recovery will be available when account access is connected.")}
            >
              Forgot password?
            </button>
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
          </div>
        )}
        {notice && <p className="form-message form-message-info" role="status">{notice}</p>}

        <button className="primary-action" type="submit">
          Sign in <span aria-hidden="true">→</span>
        </button>
        <div className="login-divider"><span>YOUR SEARCH, RIGHT WHERE YOU LEFT IT</span></div>
        <p className="form-footnote">Your profile, preferred area, and property preferences will be available after account access is connected.</p>
      </form>
    </MarketplaceAuthFrame>
  );
}