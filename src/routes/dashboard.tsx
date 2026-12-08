import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { IdentityStatusBadge } from "@/components/status-badge";
import { useAuth } from "@/lib/auth-context";
import { getSupabaseClient } from "@/lib/supabase";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [{ title: "Dashboard | OpenBid" }],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  return (
    <AuthGuard
      title="Marketplace Dashboard"
      subtitle="Complete each stage in order to unlock the next step of your OpenBid experience."
    >
      <DashboardContent />
    </AuthGuard>
  );
}

function DashboardContent() {
  const {
    user,
    profile,
    identitySubmission,
    isAdmin,
    isBuyerCapable,
    isSellerCapable,
    buyerCompleted,
    sellerCompleted,
    locationCompleted,
    unlocked,
  } = useAuth();
  const [locationLabel, setLocationLabel] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;

    supabase
      .from("user_locations")
      .select("location_label, radius_miles")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        const loc = data as { location_label?: string; radius_miles?: number } | null;
        setLocationLabel(
          loc?.location_label ? `${loc.location_label} (${loc.radius_miles ?? 25} mi)` : null,
        );
      });
  }, [user]);

  const idStatus = identitySubmission?.status ?? "not_started";
  const displayName = profile?.full_legal_name || profile?.display_name || "Account Holder";
  const totalStages = isBuyerCapable ? 4 : 2;
  const completedStages =
    (idStatus === "verified" ? 1 : 0) +
    ((!isBuyerCapable || buyerCompleted) && (!isSellerCapable || sellerCompleted) ? 1 : 0) +
    (isBuyerCapable && locationCompleted ? 1 : 0) +
    (isBuyerCapable && unlocked.properties ? 1 : 0);
  const progressPct = Math.round((completedStages / totalStages) * 100);

  if (isAdmin) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-primary/30 bg-surface-blue p-6">
          <div>
            <div className="flex items-center justify-between">
              <ShieldCheck className="h-6 w-6 text-primary" />
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                Admin Reviewer
              </span>
            </div>
            <h2 className="mt-4 text-lg font-semibold text-primary">
              Admin Identity Review Queue
            </h2>
            <p className="mt-1.5 text-sm text-foreground/80">
              Review pending US government ID submissions, inspect short-lived signed images,
              approve/reject/request resubmission, and manage reviewer roles.
            </p>
          </div>
          <Link
            to="/admin"
            className="mt-6 inline-flex min-h-[44px] items-center justify-between rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
          >
            Open Admin Review Queue
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6">
          <div>
            <Building2 className="h-6 w-6 text-primary" />
            <h2 className="mt-4 text-lg font-semibold">Demo Property Inventory</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Preview the clearly labelled DEMO auction property listings available to verified
              buyers.
            </p>
          </div>
          <Link
            to="/properties"
            className="mt-6 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
          >
            Inspect Demo Properties
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Institutional Welcome & Linear Progress Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1a0b3b] via-[#24104f] to-[#0b1324] p-6 text-white shadow-md md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-violet-300">
              {profile?.account_type === "both"
                ? "Buyer & Seller Workspace"
                : profile?.account_type === "seller"
                  ? "Seller Workspace"
                  : "Buyer Workspace"}
            </p>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight">
              Welcome back, {displayName.split(" ")[0]}
            </h2>
            <p className="mt-1 text-sm text-violet-200/85">
              {unlocked.properties
                ? "All onboarding stages are complete. Your matched DEMO inventory is unlocked."
                : "Complete each stage sequentially to unlock property discovery."}
            </p>
          </div>
          <div className="min-w-[200px] rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur">
            <div className="flex items-center justify-between text-xs font-semibold text-violet-200">
              <span>Onboarding Progress</span>
              <span>{progressPct}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-violet-400 transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Stage 1: Identity Verification */}
      <section className="rounded-2xl border border-border bg-card p-5 shadow-xs transition-all hover:border-violet-200 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                Stage 1
              </span>
              <UserCheck className="h-5 w-5 text-primary" />
              <h2 className="text-base font-semibold">Government ID Verification</h2>
              <IdentityStatusBadge status={idStatus} />
            </div>
            <p className="text-sm text-muted-foreground">
              {idStatus === "not_started" &&
                "Upload one of the five accepted US government IDs for manual admin review to unlock Stage 2."}
              {idStatus === "pending_review" &&
                "Your ID is queued for manual review. Stage 2 (Questionnaires) unlocks once approved."}
              {idStatus === "under_review" &&
                "An authorized reviewer is currently inspecting your submission."}
              {idStatus === "needs_resubmission" &&
                "A reviewer requested updated document images. Review the instructions and resubmit."}
              {idStatus === "verified" &&
                "Your identity is verified. Stage 2 (Questionnaires) is now unlocked."}
              {idStatus === "rejected" &&
                "Your submission was not approved. View the status screen for details."}
              {idStatus === "escalated" &&
                "Your submission has been escalated for secondary review."}
            </p>
            {identitySubmission?.user_instructions && (
              <p className="mt-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                <strong>Reviewer instructions:</strong> {identitySubmission.user_instructions}
              </p>
            )}
          </div>
          <Link
            to="/onboarding/identity"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
          >
            {idStatus === "not_started" || idStatus === "needs_resubmission"
              ? "Upload ID"
              : "View Status"}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Linear Stages 2, 3, 4 */}
      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {isBuyerCapable && (
          <div
            className={`flex flex-col justify-between rounded-2xl border p-5 ${
              unlocked.questionnaire
                ? "border-border bg-card"
                : "border-border/60 bg-surface-soft opacity-80"
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-bold uppercase text-primary">
                    Stage 2
                  </span>
                  <ClipboardList className="h-5 w-5 text-primary" />
                </div>
                {!unlocked.questionnaire ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </span>
                ) : buyerCompleted ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Completed
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-primary">Unlocked</span>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold">Buyer Questionnaire</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {unlocked.questionnaire
                  ? "12 questions covering property types, USD budget range, condition, size, and purchase method."
                  : "Complete and pass Stage 1 (ID Verification) to unlock this questionnaire."}
              </p>
            </div>
            {unlocked.questionnaire ? (
              <Link
                to="/onboarding/buyer"
                className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
              >
                {buyerCompleted ? "Edit buyer answers" : "Complete questionnaire"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border/60 bg-muted/50 px-4 text-sm font-semibold text-muted-foreground">
                Complete Stage 1 first
                <Lock className="h-4 w-4" />
              </span>
            )}
          </div>
        )}

        {isSellerCapable && (
          <div
            className={`flex flex-col justify-between rounded-2xl border p-5 ${
              unlocked.questionnaire
                ? "border-border bg-card"
                : "border-border/60 bg-surface-soft opacity-80"
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-bold uppercase text-primary">
                    Stage 2
                  </span>
                  <ClipboardList className="h-5 w-5 text-primary" />
                </div>
                {!unlocked.questionnaire ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </span>
                ) : sellerCompleted ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Completed
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-primary">Unlocked</span>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold">Seller &amp; Portfolio Profile</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {unlocked.questionnaire
                  ? "7 business profile questions and 7 property-portfolio intent questions."
                  : "Complete and pass Stage 1 (ID Verification) to unlock this profile."}
              </p>
            </div>
            {unlocked.questionnaire ? (
              <Link
                to="/onboarding/seller"
                className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
              >
                {sellerCompleted ? "Edit seller profile" : "Complete seller profile"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border/60 bg-muted/50 px-4 text-sm font-semibold text-muted-foreground">
                Complete Stage 1 first
                <Lock className="h-4 w-4" />
              </span>
            )}
          </div>
        )}

        {isBuyerCapable && (
          <div
            className={`flex flex-col justify-between rounded-2xl border p-5 ${
              unlocked.location
                ? "border-border bg-card"
                : "border-border/60 bg-surface-soft opacity-80"
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-bold uppercase text-primary">
                    Stage 3
                  </span>
                  <MapPin className="h-5 w-5 text-primary" />
                </div>
                {!unlocked.location ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </span>
                ) : locationCompleted ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Completed
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-primary">Unlocked</span>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold">Preferred US Location</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {!unlocked.location
                  ? "Complete Stage 2 (Questionnaires) to unlock location & radius selection."
                  : locationLabel
                    ? `Active area: ${locationLabel}`
                    : "Set your US state, city/ZIP, or optional GPS coordinates and search radius."}
              </p>
            </div>
            {unlocked.location ? (
              <Link
                to="/onboarding/location"
                className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted"
              >
                {locationCompleted ? "Update location" : "Set search area"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border/60 bg-muted/50 px-4 text-sm font-semibold text-muted-foreground">
                Complete Stage 2 first
                <Lock className="h-4 w-4" />
              </span>
            )}
          </div>
        )}

        {(isBuyerCapable || isAdmin) && (
          <div
            className={`flex flex-col justify-between rounded-2xl border p-5 ${
              unlocked.properties
                ? "border-border bg-card"
                : "border-border/60 bg-surface-soft opacity-80"
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-bold uppercase text-primary">
                    Stage 4
                  </span>
                  <Building2 className="h-5 w-5 text-primary" />
                </div>
                {unlocked.properties ? (
                  <span className="rounded-full bg-surface-blue px-2.5 py-0.5 text-xs font-semibold text-primary">
                    Unlocked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </span>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold">Auction Property Discovery</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {unlocked.properties
                  ? "Browse clearly labelled DEMO auction properties matched to your budget and location."
                  : "Unlocks automatically after completing ID Verification, Questionnaires, and Preferred Location."}
              </p>
            </div>
            {unlocked.properties ? (
              <Link
                to="/properties"
                className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
              >
                Browse properties
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl border border-border/60 bg-muted/50 px-4 text-sm font-semibold text-muted-foreground">
                Complete Stage 3 first
                <Lock className="h-4 w-4" />
              </span>
            )}
          </div>
        )}

        {isAdmin && (
          <div className="flex flex-col justify-between rounded-2xl border border-primary/30 bg-surface-blue p-5">
            <div>
              <div className="flex items-center justify-between">
                <ShieldCheck className="h-5 w-5 text-primary" />
                <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                  Reviewer
                </span>
              </div>
              <h3 className="mt-3 text-base font-semibold text-primary">
                Admin Identity Review Queue
              </h3>
              <p className="mt-1 text-sm text-foreground/80">
                Inspect submitted government IDs via short-lived signed URLs and record audited
                decisions.
              </p>
            </div>
            <Link
              to="/admin"
              className="mt-5 inline-flex min-h-[44px] items-center justify-between rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
            >
              Open review queue
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </section>

      {profile?.account_type === "seller" && !isAdmin && (
        <section className="rounded-xl border border-border bg-surface-soft p-4 text-xs text-muted-foreground">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>
              <strong className="text-foreground">Seller account scope:</strong> Completing the
              seller business and portfolio questionnaire records your profile preferences only. It
              does not authorize or publish property listings or live auctions in this MVP.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
