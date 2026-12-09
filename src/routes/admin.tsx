import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Download,
  Eye,
  FileSignature,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";

import { AdminAiOnboardingPanel } from "@/components/admin-ai-onboarding-panel";
import { AdminRegionalAdsPanel } from "@/components/admin-regional-ads-panel";
import { AdminUsersPanel } from "@/components/admin-users-panel";
import { AuthGuard } from "@/components/auth-guard";
import { IdentityStatusBadge } from "@/components/status-badge";
import { base64ToUint8Array, downloadPdfFromBase64 } from "@/lib/agreement-pdf";
import { useAuth } from "@/lib/auth-context";
import { ID_DOCUMENT_TYPE_OPTIONS, adminReviewDecisionSchema } from "@/lib/marketplace-schemas";
import { getSupabaseClient } from "@/lib/supabase";
import {
  adminDownloadDocumentServerFn,
  adminGetDocumentUrlServerFn,
  adminListSignedAgreementsServerFn,
  adminManageRolesServerFn,
  adminReviewIdentityServerFn,
  getAgreementPdfServerFn,
  PRIMARY_ADMIN_EMAIL,
} from "@/lib/server-actions";
import type {
  IdentityDocument,
  IdentityReviewAudit,
  IdentityStatus,
  IdentitySubmission,
  Profile,
} from "@/types/database";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin Identity Review | OpenBid" }],
  }),
  component: AdminDashboardPage,
});

interface SubmissionWithApplicant extends IdentitySubmission {
  profiles?: Pick<Profile, "full_legal_name" | "display_name" | "email"> | null;
}

interface AdminRoleRecord {
  user_id: string;
  role: "admin" | "super_admin";
  assigned_at?: string;
  profiles?: { full_legal_name?: string; display_name?: string; email?: string } | null;
}

interface SignedAgreementRow {
  userId: string;
  fullLegalName: string;
  email: string;
  accountType: "buyer" | "seller" | "both";
  hasBuyerAgreement: boolean;
  hasSellerAgreement: boolean;
  pdfFileName: string | null;
  hasStoredPdf: boolean;
  signedAt: string;
}

function AdminDashboardPage() {
  return (
    <AuthGuard
      title="Admin Identity Review"
      subtitle="Protected manual review queue, signed registration agreements, and append-only audit log."
      requireAdmin
    >
      <AdminDashboardContent />
    </AuthGuard>
  );
}

function AdminDashboardContent() {
  const { session, user, isSuperAdmin, requireVerifiedIdForBrowsing, refreshUserData } = useAuth();
  const [activeTab, setActiveTab] = useState<
    "queue" | "ai_onboarding" | "agreements" | "users" | "regional_ads" | "super_admin"
  >("queue");
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [confirmingCleanup, setConfirmingCleanup] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [statusFilter, setStatusFilter] = useState<IdentityStatus | "all">("pending_review");
  const [submissions, setSubmissions] = useState<SubmissionWithApplicant[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<IdentityDocument[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [auditTrail, setAuditTrail] = useState<IdentityReviewAudit[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingDocs, setLoadingDocs] = useState(false);

  // Decision form state
  const [action, setAction] = useState<
    "start_review" | "approve" | "request_resubmission" | "reject" | "escalate"
  >("approve");
  const [reason, setReason] = useState("");
  const [userInstructions, setUserInstructions] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [confirmingDecision, setConfirmingDecision] = useState(false);
  const [decisionMessage, setDecisionMessage] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Super Admin state
  const [adminList, setAdminList] = useState<AdminRoleRecord[]>([]);
  const [roleEmail, setRoleEmail] = useState("");
  const [roleType, setRoleType] = useState<"admin" | "super_admin">("admin");
  const [superAdminMessage, setSuperAdminMessage] = useState("");

  // Signed Agreements state
  const [agreementRows, setAgreementRows] = useState<SignedAgreementRow[]>([]);
  const [loadingAgreements, setLoadingAgreements] = useState(false);
  const [agreementsError, setAgreementsError] = useState("");
  const [downloadingUserId, setDownloadingUserId] = useState<string | null>(null);

  const loadSubmissions = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setLoadingQueue(true);
    const { data } = await supabase
      .from("identity_submissions")
      .select("*, profiles!identity_submissions_user_id_fkey(full_legal_name, display_name, email)")
      .order("submitted_at", { ascending: true });
    const rows = (data as SubmissionWithApplicant[] | null) ?? [];
    setSubmissions(rows);
    setSelectedId((prev) => prev ?? rows[0]?.id ?? null);
    setLoadingQueue(false);
  }, []);

  const loadSubmissionDetail = useCallback(async (submissionId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setLoadingDocs(true);
    setSignedUrls({});

    const [docsRes, auditRes] = await Promise.all([
      supabase
        .from("identity_documents")
        .select("*")
        .eq("submission_id", submissionId)
        .order("created_at", { ascending: true }),
      supabase
        .from("identity_review_audit")
        .select("*")
        .eq("submission_id", submissionId)
        .order("created_at", { ascending: false }),
    ]);

    setDocuments((docsRes.data as IdentityDocument[] | null) ?? []);
    setAuditTrail((auditRes.data as IdentityReviewAudit[] | null) ?? []);
    setLoadingDocs(false);
  }, []);

  const loadAdmins = useCallback(async () => {
    if (!isSuperAdmin || !session) return;
    const data = await adminManageRolesServerFn({
      data: { accessToken: session.access_token, operation: "list_admins" },
    });
    if (data && "admins" in data && Array.isArray(data.admins)) {
      setAdminList(data.admins as AdminRoleRecord[]);
    }
  }, [isSuperAdmin, session]);

  const loadSignedAgreements = useCallback(async () => {
    if (!session) return;
    setLoadingAgreements(true);
    setAgreementsError("");
    const data = await adminListSignedAgreementsServerFn({
      data: { accessToken: session.access_token },
    });
    if (data && "error" in data && data.error) {
      setAgreementsError(String(data.error));
    } else if (data && "records" in data && Array.isArray(data.records)) {
      setAgreementRows(data.records as SignedAgreementRow[]);
    }
    setLoadingAgreements(false);
  }, [session]);

  async function downloadUserAgreementPdf(targetUserId: string) {
    if (!session) return;
    setDownloadingUserId(targetUserId);
    setAgreementsError("");
    try {
      const data = await getAgreementPdfServerFn({
        data: { accessToken: session.access_token, targetUserId },
      });
      if ("error" in data && data.error) {
        setAgreementsError(String(data.error));
        return;
      }
      if ("pdfBase64" in data && data.pdfBase64 && "fileName" in data && data.fileName) {
        downloadPdfFromBase64(String(data.pdfBase64), String(data.fileName));
      }
    } catch (err) {
      setAgreementsError(err instanceof Error ? err.message : "Failed to download PDF.");
    } finally {
      setDownloadingUserId(null);
    }
  }

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  useEffect(() => {
    if (selectedId) {
      loadSubmissionDetail(selectedId);
      setConfirmingDecision(false);
      setDecisionMessage("");
      setDecisionError("");
    }
  }, [selectedId, loadSubmissionDetail]);

  useEffect(() => {
    if (activeTab === "super_admin") {
      loadAdmins();
    } else if (activeTab === "agreements") {
      loadSignedAgreements();
    }
  }, [activeTab, loadAdmins, loadSignedAgreements]);

  async function fetchSignedUrl(documentId: string) {
    if (!session) return;
    const data = await adminGetDocumentUrlServerFn({
      data: { accessToken: session.access_token, documentId },
    });
    if (!data || !("signedUrl" in data) || !data.signedUrl) {
      setDecisionError(("error" in data && data.error) || "Unable to generate temporary document view URL.");
      return;
    }
    setSignedUrls((prev) => ({ ...prev, [documentId]: String(data.signedUrl) }));
  }

  async function downloadDocument(documentId: string) {
    if (!session) return;
    setDownloadingDocId(documentId);
    setDecisionError("");
    try {
      const data = await adminDownloadDocumentServerFn({
        data: { accessToken: session.access_token, documentId },
      });
      if (!data || !("fileBase64" in data) || !data.fileBase64) {
        setDecisionError(
          (data && "error" in data && data.error) || "Unable to download document image.",
        );
        return;
      }
      const bytes = base64ToUint8Array(String(data.fileBase64));
      const blob = new Blob([bytes as BlobPart], { type: String(data.mimeType) });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = String(data.fileName);
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : "Unable to download document image.");
    } finally {
      setDownloadingDocId(null);
    }
  }

  async function runAdminCleanup() {
    if (!session) return;
    setCleaningUp(true);
    setSuperAdminMessage("");
    try {
      const data = await adminManageRolesServerFn({
        data: { accessToken: session.access_token, operation: "cleanup_admins" },
      });
      if (data && "error" in data && data.error) {
        setSuperAdminMessage(String(data.error));
        return;
      }
      setSuperAdminMessage((data && "message" in data && data.message) || "Cleanup complete.");
      setConfirmingCleanup(false);
      await loadAdmins();
      await refreshUserData();
    } finally {
      setCleaningUp(false);
    }
  }

  async function submitDecision() {
    if (!selectedId) return;
    const parsed = adminReviewDecisionSchema.safeParse({
      action,
      reason: reason || undefined,
      userInstructions: userInstructions || undefined,
      internalNotes: internalNotes || undefined,
    });
    if (!parsed.success) {
      setDecisionError(parsed.error.issues.map((i) => i.message).join(" "));
      setConfirmingDecision(false);
      return;
    }

    if (!session) return;

    setSubmittingDecision(true);
    setDecisionError("");
    setDecisionMessage("");

    try {
      const data = await adminReviewIdentityServerFn({
        data: {
          accessToken: session.access_token,
          submissionId: selectedId,
          action: parsed.data.action,
          reason: parsed.data.reason,
          userInstructions: parsed.data.userInstructions,
          internalNotes: parsed.data.internalNotes,
        },
      });

      if (data && "error" in data && data.error) {
        setDecisionError(String(data.error));
        return;
      }

      setDecisionMessage("Decision recorded, audit entry appended, and applicant notified.");
      setReason("");
      setUserInstructions("");
      setInternalNotes("");
      setConfirmingDecision(false);
      await loadSubmissions();
      await loadSubmissionDetail(selectedId);
    } finally {
      setSubmittingDecision(false);
    }
  }

  async function handleRoleAction(operation: "assign_role" | "revoke_role") {
    if (!session) return;
    setSuperAdminMessage("");
    const data = await adminManageRolesServerFn({
      data: { accessToken: session.access_token, operation, email: roleEmail, role: roleType },
    });
    if (data && "error" in data && data.error) {
      setSuperAdminMessage(String(data.error));
      return;
    }
    setSuperAdminMessage((data && "message" in data && data.message) || "Role updated.");
    setRoleEmail("");
    await loadAdmins();
  }

  async function toggleBrowsingPolicy(nextEnabled: boolean) {
    if (!session) return;
    const data = await adminManageRolesServerFn({
      data: {
        accessToken: session.access_token,
        operation: "set_browsing_policy",
        requireVerifiedId: nextEnabled,
      },
    });
    if (!data || !("error" in data)) {
      await refreshUserData();
      setSuperAdminMessage(
        nextEnabled
          ? "Policy updated: Property browsing now requires Verified ID."
          : "Policy updated: Pending-review buyers can browse DEMO properties.",
      );
    }
  }

  const counts: Record<IdentityStatus, number> = {
    not_started: 0,
    pending_review: 0,
    under_review: 0,
    needs_resubmission: 0,
    verified: 0,
    rejected: 0,
    escalated: 0,
  };
  for (const s of submissions) {
    counts[s.status] = (counts[s.status] ?? 0) + 1;
  }

  const filteredSubmissions =
    statusFilter === "all"
      ? submissions
      : submissions.filter((s) => s.status === statusFilter);

  const selectedSubmission = submissions.find((s) => s.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`min-h-[42px] rounded-xl px-4 text-sm font-semibold ${
              activeTab === "queue"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            Identity Review Queue
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ai_onboarding")}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ${
              activeTab === "ai_onboarding"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            <Sparkles className="h-4 w-4" />
            AI Onboarding
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("agreements")}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ${
              activeTab === "agreements"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            <FileSignature className="h-4 w-4" />
            Signed Agreements
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ${
              activeTab === "users"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            <Users className="h-4 w-4" />
            Users
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("regional_ads")}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold ${
              activeTab === "regional_ads"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            <Megaphone className="h-4 w-4" />
            Regional Ads
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("super_admin")}
              className={`min-h-[42px] rounded-xl px-4 text-sm font-semibold ${
                activeTab === "super_admin"
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              Super Admin Controls
            </button>
          )}
        </div>
        {activeTab !== "users" && activeTab !== "regional_ads" && activeTab !== "ai_onboarding" && (
        <button
          type="button"
          onClick={activeTab === "agreements" ? loadSignedAgreements : loadSubmissions}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold hover:bg-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {activeTab === "agreements" ? "Refresh Agreements" : "Refresh Queue"}
        </button>
        )}
      </div>

      {activeTab === "ai_onboarding" ? (
        session ? (
          <AdminAiOnboardingPanel accessToken={session.access_token} />
        ) : null
      ) : activeTab === "users" ? (
        session ? (
          <AdminUsersPanel accessToken={session.access_token} currentUserId={user?.id ?? null} />
        ) : null
      ) : activeTab === "regional_ads" ? (
        <AdminRegionalAdsPanel />
      ) : activeTab === "agreements" ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <FileSignature className="h-5 w-5 text-primary" />
                Signed Buyer &amp; Seller Registration Agreements
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Executed PDF packets received from newly registered buyers and sellers.
              </p>
            </div>
          </div>

          {agreementsError && (
            <p className="mt-3 form-message form-message-error">{agreementsError}</p>
          )}

          {loadingAgreements ? (
            <div className="mt-4 h-36 animate-pulse rounded-xl bg-muted" />
          ) : agreementRows.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              No signed registration agreements recorded yet.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-border rounded-xl border border-border">
              {agreementRows.map((row) => (
                <div
                  key={row.userId}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {row.fullLegalName}
                      </span>
                      <span className="rounded-full bg-surface-blue px-2.5 py-0.5 text-[11px] font-semibold uppercase text-primary">
                        {row.accountType}
                      </span>
                      {row.hasBuyerAgreement && (
                        <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                          Buyer PDF
                        </span>
                      )}
                      {row.hasSellerAgreement && (
                        <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                          Seller PDF
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {row.email} &middot; Signed{" "}
                      {row.signedAt ? new Date(row.signedAt).toLocaleString() : "—"}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={downloadingUserId === row.userId}
                    onClick={() => downloadUserAgreementPdf(row.userId)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingUserId === row.userId ? "Downloading..." : "Download PDF"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : activeTab === "super_admin" && isSuperAdmin ? (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <UserPlus className="h-5 w-5 text-primary" />
              Manage Reviewer Roles
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Only existing users can be promoted to Admin or Super Admin. Public signup never
              grants elevated roles.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">User Email</label>
                <input
                  type="email"
                  className="form-input"
                  value={roleEmail}
                  onChange={(e) => setRoleEmail(e.target.value)}
                  placeholder="reviewer@company.com"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Role</label>
                <select
                  className="form-input"
                  value={roleType}
                  onChange={(e) => setRoleType(e.target.value as "admin" | "super_admin")}
                >
                  <option value="admin">Admin / Identity Reviewer</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleRoleAction("assign_role")}
                  className="min-h-[42px] flex-1 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
                >
                  Grant Role
                </button>
                <button
                  type="button"
                  onClick={() => handleRoleAction("revoke_role")}
                  className="min-h-[42px] flex-1 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700"
                >
                  Revoke Role
                </button>
              </div>
              {superAdminMessage && (
                <p className="rounded-lg bg-surface-blue p-3 text-xs text-primary">
                  {superAdminMessage}
                </p>
              )}
            </div>

            <div className="mt-6 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Current Reviewers & Admins</h3>
              <ul className="mt-2 space-y-2 text-xs">
                {adminList.map((row, idx) => (
                  <li
                    key={`${row.user_id}-${row.role}-${row.assigned_at ?? idx}`}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                  >
                    <div>
                      <div className="font-semibold">
                        {row.profiles?.full_legal_name || row.profiles?.display_name || "Account"}
                      </div>
                      <div className="text-muted-foreground">{row.profiles?.email}</div>
                    </div>
                    <span className="rounded-full bg-surface-blue px-2.5 py-0.5 font-semibold text-primary">
                      {row.role}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-950">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <ShieldAlert className="h-4 w-4 text-amber-700" />
                Cleanup Duplicate / Non-Primary Admins
              </h3>
              <p className="mt-1">
                Revokes every Admin / Super Admin role except <strong>{PRIMARY_ADMIN_EMAIL}</strong>{" "}
                and removes duplicate role rows for that account.
              </p>
              {!confirmingCleanup ? (
                <button
                  type="button"
                  onClick={() => setConfirmingCleanup(true)}
                  className="mt-3 min-h-[38px] rounded-lg border border-amber-300 bg-card px-3 font-semibold"
                >
                  Cleanup Admin Roles…
                </button>
              ) : (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="font-semibold">All other admins will lose access. Continue?</span>
                  <button
                    type="button"
                    disabled={cleaningUp}
                    onClick={runAdminCleanup}
                    className="min-h-[38px] rounded-lg bg-amber-600 px-3 font-semibold text-white disabled:opacity-60"
                  >
                    {cleaningUp ? "Cleaning up..." : "Confirm Cleanup"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingCleanup(false)}
                    className="min-h-[38px] rounded-lg border border-border bg-card px-3 font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Identity Access Policy
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Control whether buyers must hold a Verified ID status before viewing auction property
              listings (enforced in PostgreSQL RLS).
            </p>
            <div className="mt-4 rounded-xl border border-border bg-surface-soft p-4">
              <div className="text-sm font-semibold">
                Current Policy:{" "}
                {requireVerifiedIdForBrowsing
                  ? "Strict — Verified ID required before browsing"
                  : "Relaxed — Buyers may browse while Pending Review"}
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => toggleBrowsingPolicy(true)}
                  className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold ${
                    requireVerifiedIdForBrowsing
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-card"
                  }`}
                >
                  Require Verified ID
                </button>
                <button
                  type="button"
                  onClick={() => toggleBrowsingPolicy(false)}
                  className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold ${
                    !requireVerifiedIdForBrowsing
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-card"
                  }`}
                >
                  Allow While Pending
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <>
          {/* Overview Counts */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ["pending_review", "Pending Review"],
                ["under_review", "Under Review"],
                ["needs_resubmission", "Needs Resubmission"],
                ["verified", "Verified"],
                ["rejected", "Rejected"],
                ["escalated", "Escalated"],
              ] as const
            ).map(([statusKey, label]) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setStatusFilter(statusKey)}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  statusFilter === statusKey
                    ? "border-primary bg-surface-blue"
                    : "border-border bg-card hover:bg-muted"
                }`}
              >
                <div className="text-xl font-bold text-foreground">{counts[statusKey]}</div>
                <div className="mt-0.5 text-xs font-medium text-muted-foreground">{label}</div>
              </button>
            ))}
          </section>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            {/* Queue List */}
            <section className="rounded-2xl border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  Queue ({filteredSubmissions.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Show all ({submissions.length})
                </button>
              </div>

              {loadingQueue ? (
                <div className="space-y-2">
                  <div className="h-16 animate-pulse rounded-xl bg-muted" />
                  <div className="h-16 animate-pulse rounded-xl bg-muted" />
                </div>
              ) : filteredSubmissions.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No submissions in this status.
                </p>
              ) : (
                <ul className="space-y-2">
                  {filteredSubmissions.map((item) => {
                    const docLabel =
                      ID_DOCUMENT_TYPE_OPTIONS.find((o) => o.value === item.document_type)?.label ??
                      item.document_type;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                            selectedId === item.id
                              ? "border-primary bg-surface-blue"
                              : "border-border hover:bg-muted"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">
                                {item.profiles?.full_legal_name || item.profiles?.display_name || "Applicant"}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">
                                {item.profiles?.email}
                              </div>
                            </div>
                            <IdentityStatusBadge status={item.status} />
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>{docLabel}</span>
                            <span>{new Date(item.submitted_at).toLocaleDateString()}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Detail & Decision Panel */}
            <section className="rounded-2xl border border-border bg-card p-5">
              {!selectedSubmission ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Select an identity submission from the queue to inspect documents and record a
                  decision.
                </p>
              ) : (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div>
                      <h2 className="text-lg font-semibold">
                        {selectedSubmission.profiles?.full_legal_name || selectedSubmission.profiles?.display_name || "Applicant"}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {selectedSubmission.profiles?.email} · Submitted{" "}
                        {new Date(selectedSubmission.submitted_at).toLocaleString()}
                      </p>
                      <p className="mt-1 text-xs font-medium text-foreground">
                        Document:{" "}
                        {ID_DOCUMENT_TYPE_OPTIONS.find(
                          (o) => o.value === selectedSubmission.document_type,
                        )?.label ?? selectedSubmission.document_type}
                      </p>
                    </div>
                    <IdentityStatusBadge status={selectedSubmission.status} />
                  </div>

                  {/* Manual Visual Review Checklist */}
                  <div className="rounded-xl border border-border bg-surface-soft p-4 text-xs text-muted-foreground">
                    <strong className="text-foreground">Reviewer Checklist:</strong> Confirm
                    accepted US ID type, required front/back/passport page, clear readable image,
                    name match to registration, visible expiration, and absence of visible
                    alteration. Manual visual inspection cannot confirm issuance against government
                    databases.
                  </div>

                  {/* Private Document Viewer */}
                  <div>
                    <h3 className="text-sm font-semibold">Submitted Document Images</h3>
                    {loadingDocs ? (
                      <div className="mt-2 h-28 animate-pulse rounded-xl bg-muted" />
                    ) : documents.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        No document records attached.
                      </p>
                    ) : (
                      <div className="mt-3 grid gap-4 sm:grid-cols-2">
                        {documents.map((doc) => {
                          const signedUrl = signedUrls[doc.id];
                          return (
                            <div
                              key={doc.id}
                              className="rounded-xl border border-border bg-surface-soft p-3"
                            >
                              <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="uppercase">{doc.document_side.replace("_", " ")}</span>
                                <span className="text-[11px] font-normal text-muted-foreground">
                                  {Math.round(doc.file_size_bytes / 1024)} KB
                                </span>
                              </div>
                              {signedUrl ? (
                                <div className="mt-2 space-y-2">
                                  <img
                                    src={signedUrl}
                                    alt={`Submitted ID ${doc.document_side}`}
                                    className="max-h-56 w-full rounded-lg border border-border object-contain bg-white"
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => fetchSignedUrl(doc.id)}
                                      className="text-[11px] font-semibold text-primary hover:underline"
                                    >
                                      Refresh 60s signed URL
                                    </button>
                                    <button
                                      type="button"
                                      disabled={downloadingDocId === doc.id}
                                      onClick={() => downloadDocument(doc.id)}
                                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold hover:bg-muted disabled:opacity-60"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                      {downloadingDocId === doc.id ? "Downloading..." : "Download"}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="mt-3 grid gap-2">
                                  <button
                                    type="button"
                                    onClick={() => fetchSignedUrl(doc.id)}
                                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-primary/30 bg-card px-3 text-xs font-semibold text-primary hover:bg-surface-blue"
                                  >
                                    <Eye className="h-4 w-4" />
                                    Load Short-Lived Image (60s)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={downloadingDocId === doc.id}
                                    onClick={() => downloadDocument(doc.id)}
                                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    {downloadingDocId === doc.id ? "Downloading..." : "Download"}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Decision Form */}
                  <div className="space-y-4 rounded-xl border border-border p-4">
                    <h3 className="text-sm font-semibold">Record Review Decision</h3>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ["start_review", "Mark Under Review"],
                          ["approve", "Mark Verified"],
                          ["request_resubmission", "Request Resubmission"],
                          ["reject", "Reject"],
                          ["escalate", "Escalate"],
                        ] as const
                      ).map(([actKey, actLabel]) => {
                        const alreadyVerified =
                          actKey === "approve" && selectedSubmission.status === "verified";
                        return (
                          <button
                            key={actKey}
                            type="button"
                            disabled={alreadyVerified}
                            onClick={() => {
                              setAction(actKey);
                              setConfirmingDecision(false);
                            }}
                            className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                              action === actKey
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card hover:bg-muted"
                            }`}
                          >
                            {alreadyVerified ? "Already Verified" : actLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold">
                        Decision Reason{" "}
                        {(action === "request_resubmission" ||
                          action === "reject" ||
                          action === "escalate") && <span className="text-red-600">*</span>}
                      </label>
                      <textarea
                        rows={2}
                        className="form-input py-2"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Required for Resubmission, Reject, and Escalate"
                      />
                    </div>

                    {action === "request_resubmission" && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          User-facing Resubmission Instructions{" "}
                          <span className="text-red-600">*</span>
                        </label>
                        <textarea
                          rows={2}
                          className="form-input py-2"
                          value={userInstructions}
                          onChange={(e) => setUserInstructions(e.target.value)}
                          placeholder="Explain clearly what image(s) the applicant needs to re-upload"
                        />
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-semibold">
                        Internal Reviewer Notes (optional, audit-logged)
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={internalNotes}
                        onChange={(e) => setInternalNotes(e.target.value)}
                        placeholder="Optional internal context for audit log"
                      />
                    </div>

                    {decisionError && (
                      <p className="form-message form-message-error">{decisionError}</p>
                    )}
                    {decisionMessage && (
                      <p className="form-message form-message-info">{decisionMessage}</p>
                    )}

                    {!confirmingDecision ? (
                      <button
                        type="button"
                        onClick={() => setConfirmingDecision(true)}
                        className="primary-action"
                      >
                        Review & Confirm Decision
                      </button>
                    ) : (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                        <p className="font-semibold">
                          Confirm action: <span className="uppercase">{action.replace("_", " ")}</span>
                        </p>
                        <p className="mt-1">
                          This updates the applicant&apos;s verification status, appends to the
                          immutable audit log, and sends a Brevo email notification.
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            disabled={submittingDecision}
                            onClick={submitDecision}
                            className="min-h-[40px] rounded-lg bg-primary px-4 font-semibold text-primary-foreground"
                          >
                            {submittingDecision ? "Saving..." : "Confirm Final Decision"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingDecision(false)}
                            className="min-h-[40px] rounded-lg border border-border bg-card px-4 font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Append-only Audit Trail */}
                  <div>
                    <h3 className="text-sm font-semibold">Append-Only Audit Trail</h3>
                    {auditTrail.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">No audit entries yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {auditTrail.map((entry) => (
                          <li
                            key={entry.id}
                            className="rounded-xl border border-border bg-surface-soft p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                {entry.previous_status && (
                                  <>
                                    <span className="text-muted-foreground">
                                      {entry.previous_status}
                                    </span>
                                    <span>→</span>
                                  </>
                                )}
                                <IdentityStatusBadge status={entry.new_status} />
                              </div>
                              <span className="text-[11px] text-muted-foreground">
                                {new Date(entry.created_at).toLocaleString()}
                              </span>
                            </div>
                            {entry.reason && <p className="mt-1.5">{entry.reason}</p>}
                            {entry.internal_notes && (
                              <p className="mt-1 text-muted-foreground">
                                Internal note: {entry.internal_notes}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
