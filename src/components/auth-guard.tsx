import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { AppShell } from "@/components/app-shell";

interface AuthGuardProps {
  title: string;
  subtitle?: string | undefined;
  requireEmailVerified?: boolean;
  requireAdmin?: boolean;
  requireSuperAdmin?: boolean;
  requiredStage?: "identity" | "questionnaire" | "location" | "properties" | undefined;
  children: ReactNode;
}

export function AuthGuard({
  title,
  subtitle,
  requireEmailVerified = true,
  requireAdmin = false,
  requireSuperAdmin = false,
  requiredStage,
  children,
}: AuthGuardProps) {
  const {
    configured,
    loading,
    user,
    profile,
    isEmailVerified,
    isAdmin,
    isSuperAdmin,
    unlocked,
    nextStepRoute,
  } = useAuth();

  if (!configured) {
    if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
      <AppShell title={title} subtitle={subtitle}>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          <h2 className="text-base font-semibold">Backend Configuration Required</h2>
          <p className="mt-2">
            Connect your Supabase project by adding <code>VITE_SUPABASE_URL</code> and{" "}
            <code>VITE_SUPABASE_ANON_KEY</code> to <code>.env</code>, then run the SQL scripts in{" "}
            <code>database/</code>.
          </p>
        </div>
      </AppShell>
    );
  }

  if (loading) {
    if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
      <AppShell title={title} subtitle={subtitle}>
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
          <div className="h-48 animate-pulse rounded-xl bg-muted" />
        </div>
      </AppShell>
    );
  }

  if (!user) {
    if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
      <AppShell title="Sign in required" subtitle="Authenticate to access your OpenBid account.">
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <h2 className="text-lg font-semibold">You are not signed in</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with your OpenBid account or create a new profile to continue.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Create account
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requireEmailVerified && !isEmailVerified) {
    if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
      <AppShell title="Verify your email" subtitle="Email verification is required before onboarding.">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6">
          <h2 className="text-base font-semibold text-amber-950">Email verification pending</h2>
          <p className="mt-2 text-sm text-amber-900">
            Please verify your email address ({user.email}) using the link sent via Brevo before
            continuing.
          </p>
          <div className="mt-4">
            <Link
              to="/verify-email"
              search={{ email: user.email ?? "" }}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              Open verification page
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if ((requireAdmin && !isAdmin) || (requireSuperAdmin && !isSuperAdmin)) {
    if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
      <AppShell title="Access Denied" subtitle="Protected administrative area.">
        <div className="rounded-xl border border-red-200 bg-red-50 p-6">
          <h2 className="text-base font-semibold text-red-900">
            Authorized reviewer access required
          </h2>
          <p className="mt-2 text-sm text-red-800">
            Your account does not hold the required administrative reviewer role. All review
            decisions and private identity documents are strictly restricted.
          </p>
          <div className="mt-4">
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              Return to dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  // AI Document-First Onboarding: OTP-approved users must create a password first.
  if (
    user.user_metadata?.["must_set_password"] === true &&
    profile?.preferences?.["must_set_password"] !== false
  ) {
    return (
      <AppShell title="Create your password" subtitle="One last step before you continue.">
        <div className="rounded-2xl border border-violet-200 bg-violet-50 p-6">
          <h2 className="text-base font-semibold text-violet-950">Set your permanent password</h2>
          <p className="mt-2 text-sm text-violet-900">
            You signed in with a one-time code. Create a password to finish activating your
            account.
          </p>
          <div className="mt-4">
            <Link
              to="/set-password"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Create password →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (isAdmin && requiredStage && requiredStage !== "properties") {
    return (
      <AppShell title="Reviewer Account" subtitle="Admin accounts manage identity reviews rather than user onboarding.">
        <div className="rounded-2xl border border-primary/25 bg-surface-blue p-6">
          <h2 className="text-base font-semibold text-primary">Admin / Reviewer Account</h2>
          <p className="mt-2 text-sm text-foreground/80">
            Admin accounts do not submit government IDs or buyer/seller onboarding questionnaires.
          </p>
          <div className="mt-4">
            <Link
              to="/admin"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Open Admin Review Queue →
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  if (requiredStage && !(isAdmin && requiredStage === "properties") && !unlocked[requiredStage]) {
    const stageLabels: Record<NonNullable<AuthGuardProps["requiredStage"]>, string> = {
      identity: "Verify your email first.",
      questionnaire: "Complete and pass Government ID Verification first.",
      location: "Complete your Questionnaire(s) first.",
      properties: "Complete ID Verification, Questionnaire(s), and Preferred Location first.",
    };
    return (
      <AppShell title="Stage Locked" subtitle="Complete the previous onboarding stage to unlock this step.">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
          <div className="flex items-center gap-2.5 text-amber-700">
            <Lock className="h-5 w-5" />
            <h2 className="text-base font-semibold text-foreground">Complete Previous Stage First</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{stageLabels[requiredStage]}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={nextStepRoute}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Go to Current Stage →
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={title} subtitle={subtitle}>
      {children}
    </AppShell>
  );
}
