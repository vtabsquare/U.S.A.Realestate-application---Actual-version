import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

type MarketplaceAuthFrameProps = {
  mode: "register" | "login";
  children: ReactNode;
};

export function MarketplaceAuthFrame({ mode, children }: MarketplaceAuthFrameProps) {
  const isRegister = mode === "register";

  return (
    <div className="auth-page">
      <header className="auth-header">
        <Link className="wordmark" to="/" aria-label="OpenBid home">
          OpenBid
        </Link>
        <p className="header-caption">Property auctions, made clearer.</p>
        <div className="auth-switch">
          <Link to="/overview">How it works</Link>
          <span>·</span>
          <span>{isRegister ? "Already have an account?" : "New to OpenBid?"}</span>
          <Link to={isRegister ? "/login" : "/agent-onboarding"}>
            {isRegister ? "Sign in" : "Create account"}
          </Link>
        </div>
      </header>

      <main className="auth-main">
        <section className="brand-panel" aria-labelledby="brand-panel-heading">
          <div className="brand-panel-content">
            <p className="brand-eyebrow"><span /> PROPERTY AUCTIONS, MADE CLEAR</p>
            <h2 id="brand-panel-heading">A more considered way to find your next move.</h2>
            <p className="brand-description">
              Start with the details that matter to you. Build a search around your plans, your area, and your pace.
            </p>

            <div className="brand-steps">
              <div className="brand-step">
                <span className="brand-step-number">01</span>
                <div><strong>Set up your profile</strong><small>Choose how you’ll use the marketplace.</small></div>
              </div>
              <div className="brand-step">
                <span className="brand-step-number">02</span>
                <div><strong>Make it personal</strong><small>Save a preferred area and buyer criteria.</small></div>
              </div>
              <div className="brand-step">
                <span className="brand-step-number">03</span>
                <div><strong>Explore at your pace</strong><small>Browse clearly labeled demonstration listings.</small></div>
              </div>
            </div>

            <div className="brand-note">
              <span className="brand-note-mark" aria-hidden="true">↗</span>
              <div>
                <strong>Clarity comes first.</strong>
                <p>Demo listings are identified as demos—not live auctions.</p>
              </div>
            </div>
          </div>
          <div className="brand-abstract" aria-hidden="true">
            <span className="abstract-orbit abstract-orbit-one" />
            <span className="abstract-orbit abstract-orbit-two" />
            <span className="abstract-block abstract-block-one" />
            <span className="abstract-block abstract-block-two" />
            <span className="abstract-block abstract-block-three" />
          </div>
        </section>

        <section className="auth-card" aria-label={isRegister ? "Create your account" : "Sign in"}>
          {children}
        </section>
      </main>

      <footer className="auth-footer">
        <span>OpenBid <span aria-hidden="true">·</span> A clearer first step toward your next property.</span>
        <span>United States</span>
      </footer>
    </div>
  );
}