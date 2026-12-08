import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Briefcase,
  Building2,
  ClipboardList,
  Download,
  FileSignature,
  LogOut,
  Mail,
  MapPin,
  ShieldCheck,
  User,
  UserCheck,
} from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { IdentityStatusBadge } from "@/components/status-badge";
import { downloadPdfFromBase64 } from "@/lib/agreement-pdf";
import { useAuth } from "@/lib/auth-context";
import { getAgreementPdfServerFn } from "@/lib/server-actions";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [{ title: "Profile & Settings | OpenBid" }],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  return (
    <AuthGuard
      title="Profile & Settings"
      subtitle="Manage your OpenBid account, verification status, and saved preferences."
    >
      <ProfileContent />
    </AuthGuard>
  );
}

function ProfileContent() {
  const {
    session,
    profile,
    roles,
    identitySubmission,
    isBuyerCapable,
    isSellerCapable,
    isAdmin,
    signOut,
  } = useAuth();
  const navigate = useNavigate();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState("");

  async function handleDownloadAgreementPdf() {
    if (!session?.access_token) return;
    setDownloadingPdf(true);
    setPdfError("");
    try {
      const res = await getAgreementPdfServerFn({
        data: { accessToken: session.access_token },
      });
      if ("error" in res && res.error) {
        setPdfError(String(res.error));
        return;
      }
      if ("pdfBase64" in res && res.pdfBase64 && "fileName" in res && res.fileName) {
        downloadPdfFromBase64(String(res.pdfBase64), String(res.fileName));
      }
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Unable to download agreement PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleSignOut() {
    await signOut();
    await navigate({ to: "/login" });
  }

  const displayName = profile?.full_legal_name || profile?.display_name || "Account Holder";
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="space-y-6">
      {/* Institutional Profile Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1a0b3b] via-[#24104f] to-[#0b1324] p-6 text-white shadow-md md:p-8">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 text-xl font-bold tracking-tight text-violet-200 backdrop-blur">
              {initials || "OB"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight md:text-2xl">{displayName}</h2>
                {!isAdmin && (
                  <IdentityStatusBadge status={identitySubmission?.status ?? "not_started"} />
                )}
              </div>
              <p className="mt-1 text-sm text-violet-200/85">{profile?.email || "—"}</p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {roles.map((r) => (
                  <span
                    key={r}
                    className="rounded-full border border-violet-300/30 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-violet-100"
                  >
                    {r.replace("_", " ")}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Account Details */}
        <section className="rounded-2xl border border-border bg-card p-6 shadow-xs">
          <h3 className="text-base font-semibold text-foreground">Account Details</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Your verified identity and marketplace role configuration.
          </p>

          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border/70 bg-surface-soft p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <User className="h-3.5 w-3.5 text-primary" />
                Full Legal Name
              </dt>
              <dd className="mt-1 font-semibold text-foreground">{displayName}</dd>
            </div>

            <div className="rounded-xl border border-border/70 bg-surface-soft p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Mail className="h-3.5 w-3.5 text-primary" />
                Email Address
              </dt>
              <dd className="mt-1 truncate font-semibold text-foreground">
                {profile?.email || "—"}
              </dd>
            </div>

            {!isAdmin && (
              <>
                <div className="rounded-xl border border-border/70 bg-surface-soft p-3.5">
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Briefcase className="h-3.5 w-3.5 text-primary" />
                    Account Type
                  </dt>
                  <dd className="mt-1 capitalize font-semibold text-foreground">
                    {profile?.account_type || "—"}
                  </dd>
                </div>

                <div className="rounded-xl border border-border/70 bg-surface-soft p-3.5">
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                    Identity Status
                  </dt>
                  <dd className="mt-1.5">
                    <IdentityStatusBadge status={identitySubmission?.status ?? "not_started"} />
                  </dd>
                </div>
              </>
            )}
          </dl>

          {!isAdmin && profile?.preferences?.agreements && (
            <div className="mt-5 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <FileSignature className="h-3.5 w-3.5 text-primary" />
                  Signed Auction Agreements
                </h4>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadAgreementPdf}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-primary/25 bg-surface-blue px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingPdf ? "Preparing PDF..." : "Download PDF"}
                </button>
              </div>
              {pdfError && <p className="mt-2 text-xs text-destructive">{pdfError}</p>}
              <div className="mt-2.5 grid gap-2.5">
                {profile.preferences.agreements.buyer_agreement?.accepted && (
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        Buyer Purchase Agreement
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Signed
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Committed to buy any property won via bidding.
                    </p>
                  </div>
                )}
                {profile.preferences.agreements.seller_agreement?.accepted && (
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        Seller Sale &amp; Exclusivity Agreement
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Signed
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Committed to sell to the winning bidder and not sell apart.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Quick Links */}
        <section className="rounded-2xl border border-border bg-card p-6 shadow-xs">
          <h3 className="text-base font-semibold text-foreground">Marketplace Shortcuts</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Jump directly to your verification, questionnaires, or discovery tools.
          </p>

          <div className="mt-5 grid gap-3">
            {!isAdmin && (
              <>
                <Link
                  to="/onboarding/identity"
                  className="group flex min-h-[56px] items-center justify-between rounded-xl border border-border bg-surface-soft/50 px-4 py-3 transition-all hover:border-violet-300 hover:bg-surface-blue/60"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-blue text-primary">
                      <UserCheck className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold">Government ID Verification</div>
                      <div className="text-xs text-muted-foreground">
                        View manual review status &amp; history
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>

                {isBuyerCapable && (
                  <>
                    <Link
                      to="/onboarding/buyer"
                      className="group flex min-h-[56px] items-center justify-between rounded-xl border border-border bg-surface-soft/50 px-4 py-3 transition-all hover:border-violet-300 hover:bg-surface-blue/60"
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-blue text-primary">
                          <ClipboardList className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold">Buyer Questionnaire</div>
                          <div className="text-xs text-muted-foreground">
                            Update USD budget, property types &amp; criteria
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </Link>

                    <Link
                      to="/onboarding/location"
                      className="group flex min-h-[56px] items-center justify-between rounded-xl border border-border bg-surface-soft/50 px-4 py-3 transition-all hover:border-violet-300 hover:bg-surface-blue/60"
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-blue text-primary">
                          <MapPin className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold">
                            Preferred US Location &amp; Radius
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Adjust your search state, city/ZIP, or mile radius
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </Link>
                  </>
                )}

                {isSellerCapable && (
                  <Link
                    to="/onboarding/seller"
                    className="group flex min-h-[56px] items-center justify-between rounded-xl border border-border bg-surface-soft/50 px-4 py-3 transition-all hover:border-violet-300 hover:bg-surface-blue/60"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-blue text-primary">
                        <Building2 className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-sm font-semibold">Seller Profile &amp; Portfolio</div>
                        <div className="text-xs text-muted-foreground">
                          Manage business &amp; portfolio preferences
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                )}
              </>
            )}

            {isAdmin && (
              <>
                <Link
                  to="/admin"
                  className="group flex min-h-[56px] items-center justify-between rounded-xl border border-violet-200 bg-surface-blue/60 px-4 py-3 transition-all hover:border-primary"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground">
                      <ShieldCheck className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-primary">Admin Identity Review</div>
                      <div className="text-xs text-muted-foreground">
                        Inspect pending IDs and manage reviewer roles
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-primary transition-transform group-hover:translate-x-0.5" />
                </Link>

                <Link
                  to="/properties"
                  className="group flex min-h-[56px] items-center justify-between rounded-xl border border-border bg-surface-soft/50 px-4 py-3 transition-all hover:border-violet-300 hover:bg-surface-blue/60"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-blue text-primary">
                      <Building2 className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-semibold">Inspect Demo Properties</div>
                      <div className="text-xs text-muted-foreground">
                        Preview sample auction inventory
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
