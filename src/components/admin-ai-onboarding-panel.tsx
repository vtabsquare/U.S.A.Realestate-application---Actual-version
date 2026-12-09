import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Eye, RefreshCw, Send, ShieldAlert, Sparkles, XCircle } from "lucide-react";

import {
  AI_FIELD_KEYS,
  AI_FIELD_LABELS,
  AI_ONBOARDING_DOCUMENT_LABELS,
  type AiFieldKey,
  type AiOnboardingDocumentType,
  type AiOnboardingStatus,
} from "@/lib/ai-onboarding";
import {
  adminApproveAiOnboardingFn,
  adminGetAiOnboardingDocumentUrlFn,
  adminListAiOnboardingApplicationsFn,
  adminRejectAiOnboardingFn,
  requestFirstTimeOtpFn,
  type AiOnboardingAdminRow,
} from "@/lib/server-actions";

const STATUS_META: Record<AiOnboardingStatus, { label: string; tone: string }> = {
  pending_admin_approval: {
    label: "Pending Approval",
    tone: "bg-amber-50 text-amber-800 border-amber-200",
  },
  approved: { label: "Approved", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", tone: "bg-red-50 text-red-800 border-red-200" },
};

const MATCH_META = {
  matched: { label: "Stripe: Matched", tone: "bg-emerald-100 text-emerald-800" },
  partial_match: { label: "Stripe: Partial", tone: "bg-amber-100 text-amber-800" },
  no_match: { label: "Stripe: No match", tone: "bg-slate-100 text-slate-700" },
} as const;

function docLabel(value: string): string {
  return AI_ONBOARDING_DOCUMENT_LABELS[value as AiOnboardingDocumentType] ?? value;
}

function submittedValue(row: AiOnboardingAdminRow, key: AiFieldKey): string {
  switch (key) {
    case "fullLegalName":
      return row.submitted.fullLegalName;
    case "dateOfBirth":
      return row.submitted.dateOfBirth;
    case "documentType":
      return row.documentType;
    case "documentNumber":
      return row.submitted.documentNumber;
    case "addressLine":
      return row.submitted.addressLine;
    case "city":
      return row.submitted.city;
    case "stateCode":
      return row.submitted.stateCode;
    case "zipCode":
      return row.submitted.zipCode;
  }
}

function sameValue(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function AdminAiOnboardingPanel({ accessToken }: { accessToken: string }) {
  const [rows, setRows] = useState<AiOnboardingAdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<AiOnboardingStatus | "all">("pending_admin_approval");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | "resend" | "image" | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [showReject, setShowReject] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminListAiOnboardingApplicationsFn({ data: { accessToken } });
      if ("error" in res) {
        setError(String(res.error));
        return;
      }
      setRows(res.applications);
      setSelectedId(
        (prev) =>
          prev ?? res.applications.find((r) => r.status === "pending_admin_approval")?.id ?? null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load applications.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setImageUrl(null);
    setConfirmApprove(false);
    setShowReject(false);
    setRejectReason("");
    setMessage("");
    setError("");
  }, [selectedId]);

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const counts = {
    pending_admin_approval: rows.filter((r) => r.status === "pending_admin_approval").length,
    approved: rows.filter((r) => r.status === "approved").length,
    rejected: rows.filter((r) => r.status === "rejected").length,
  };

  async function loadImage() {
    if (!selected) return;
    setBusy("image");
    setError("");
    try {
      const res = await adminGetAiOnboardingDocumentUrlFn({
        data: { accessToken, applicationId: selected.id },
      });
      if ("error" in res) setError(String(res.error));
      else setImageUrl(res.signedUrl);
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    if (!selected) return;
    setBusy("approve");
    setError("");
    setMessage("");
    try {
      const res = await adminApproveAiOnboardingFn({
        data: { accessToken, applicationId: selected.id },
      });
      if ("error" in res) {
        setError(String(res.error));
        return;
      }
      setMessage(res.message);
      setConfirmApprove(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    if (!selected) return;
    if (rejectReason.trim().length < 5) {
      setError("Enter a rejection reason (at least 5 characters).");
      return;
    }
    setBusy("reject");
    setError("");
    setMessage("");
    try {
      const res = await adminRejectAiOnboardingFn({
        data: { accessToken, applicationId: selected.id, reason: rejectReason },
      });
      if ("error" in res) {
        setError(String(res.error));
        return;
      }
      setMessage(res.message);
      setShowReject(false);
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function resendOtp() {
    if (!selected) return;
    setBusy("resend");
    setError("");
    try {
      const res = await requestFirstTimeOtpFn({ data: { email: selected.email } });
      setMessage(
        `${res.message} (Codes are only re-sent while the user has not yet set a password, at most once per minute.)`,
      );
      await load();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-3 gap-3">
        {(
          [
            ["pending_admin_approval", "Pending Approval"],
            ["approved", "Approved"],
            ["rejected", "Rejected"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-xl border p-3.5 text-left transition-colors ${
              filter === key
                ? "border-primary bg-surface-blue"
                : "border-border bg-card hover:bg-muted"
            }`}
          >
            <div className="text-xl font-bold text-foreground">{counts[key]}</div>
            <div className="mt-0.5 text-xs font-medium text-muted-foreground">{label}</div>
          </button>
        ))}
      </section>

      {error && <p className="form-message form-message-error">{error}</p>}
      {message && <p className="form-message form-message-info">{message}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <section className="rounded-2xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">AI Onboarding Queue ({filtered.length})</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Show all ({rows.length})
              </button>
              <button
                type="button"
                onClick={load}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2">
              <div className="h-16 animate-pulse rounded-xl bg-muted" />
              <div className="h-16 animate-pulse rounded-xl bg-muted" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No applications in this status.
            </p>
          ) : (
            <ul className="space-y-2">
              {filtered.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(row.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                      selectedId === row.id
                        ? "border-primary bg-surface-blue"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {row.submitted.fullLegalName}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{row.email}</div>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_META[row.status].tone}`}
                      >
                        {STATUS_META[row.status].label}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${MATCH_META[row.stripeMatchStatus].tone}`}
                      >
                        {MATCH_META[row.stripeMatchStatus].label}
                      </span>
                      <span className="uppercase">{row.accountType}</span>
                      <span>{new Date(row.createdAt).toLocaleDateString()}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          {!selected ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Select an application to inspect the ID, AI-extracted fields, and Mock Stripe match.
            </p>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-semibold">{selected.submitted.fullLegalName}</h2>
                  <p className="text-xs text-muted-foreground">
                    {selected.email} · Submitted {new Date(selected.createdAt).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs font-medium">
                    {docLabel(selected.documentType)} · Role:{" "}
                    <span className="uppercase">{selected.accountType}</span> · Agreement:{" "}
                    {selected.agreementAccepted
                      ? selected.hasDrawnSignature
                        ? "signed (drawn)"
                        : "signed (typed)"
                      : "not signed"}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_META[selected.status].tone}`}
                >
                  {STATUS_META[selected.status].label}
                </span>
              </div>

              <div>
                <h3 className="text-sm font-semibold">Uploaded Government ID</h3>
                {imageUrl ? (
                  <div className="mt-2 space-y-2">
                    <img
                      src={imageUrl}
                      alt="Uploaded government ID"
                      className="max-h-72 w-full rounded-lg border border-border bg-white object-contain"
                    />
                    <button
                      type="button"
                      onClick={loadImage}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Refresh 60s signed URL
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={loadImage}
                    disabled={busy === "image"}
                    className="mt-2 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-primary/30 bg-card px-3 text-xs font-semibold text-primary hover:bg-surface-blue disabled:opacity-60"
                  >
                    <Eye className="h-4 w-4" />
                    {busy === "image" ? "Loading..." : "Load Short-Lived Image (60s)"}
                  </button>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold">Mock Stripe Identity</h3>
                {selected.stripeRecord ? (
                  <div
                    className={`mt-2 rounded-xl border p-3 text-xs ${
                      selected.stripeMatchStatus === "matched"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                        : "border-amber-200 bg-amber-50 text-amber-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      {selected.stripeMatchStatus === "matched" ? (
                        <BadgeCheck className="h-4 w-4" />
                      ) : (
                        <ShieldAlert className="h-4 w-4" />
                      )}
                      {selected.stripeMatchStatus === "matched" ? "Matched" : "Partial match"}:{" "}
                      {selected.stripeRecord.referenceId}
                      <span className="rounded-full bg-white/70 px-2 py-0.5">
                        Stripe status: {selected.stripeRecord.verificationStatus.replace("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1.5">
                      {selected.stripeRecord.fullLegalName} · DOB{" "}
                      {selected.stripeRecord.dateOfBirth} · #{selected.stripeRecord.documentNumber}
                    </p>
                    <p>{selected.stripeRecord.address}</p>
                  </div>
                ) : (
                  <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    No matching Mock Stripe record. Verify the ID visually before approving.
                  </p>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold">AI Extraction vs. Submitted</h3>
                <div className="mt-2 overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-soft text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Field</th>
                        <th className="px-3 py-2 font-semibold">AI read from ID</th>
                        <th className="px-3 py-2 font-semibold">Submitted by user</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {AI_FIELD_KEYS.map((key) => {
                        const aiValue = selected.aiFields[key];
                        const prefillValue = selected.mergedFields[key];
                        const submitted = submittedValue(selected, key);
                        const edited = Boolean(prefillValue) && !sameValue(prefillValue, submitted);
                        const display = (v: string) =>
                          key === "documentType" && v ? docLabel(v) : v || "—";
                        return (
                          <tr key={key} className={edited ? "bg-amber-50/70" : undefined}>
                            <td className="px-3 py-2 font-medium">{AI_FIELD_LABELS[key]}</td>
                            <td className="px-3 py-2">
                              {display(aiValue)}
                              {selected.fieldSources[key] === "stripe" && (
                                <span className="ml-1 text-[10px] text-muted-foreground">
                                  (from Stripe)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                {display(submitted)}
                                {selected.prefilledFields.includes(key) && !edited && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                                    <Sparkles className="h-2.5 w-2.5" /> AI Prefilled
                                  </span>
                                )}
                                {edited && (
                                  <span className="rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                    Edited by user
                                  </span>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {selected.status === "pending_admin_approval" ? (
                <div className="space-y-3 rounded-xl border border-border p-4">
                  <h3 className="text-sm font-semibold">Decision</h3>
                  {!confirmApprove && !showReject && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmApprove(true)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
                      >
                        <Send className="h-4 w-4" /> Approve &amp; Send OTP
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReject(true)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700"
                      >
                        <XCircle className="h-4 w-4" /> Reject
                      </button>
                    </div>
                  )}

                  {confirmApprove && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                      <p className="font-semibold">Approve {selected.submitted.fullLegalName}?</p>
                      <p className="mt-1">
                        This creates the {selected.accountType} account for {selected.email}, marks
                        the Government ID as Verified, saves their location (
                        {selected.submitted.city}, {selected.submitted.stateCode}{" "}
                        {selected.submitted.zipCode}), records the signed agreement, and emails a
                        one-time login code via Brevo.
                      </p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          disabled={busy === "approve"}
                          onClick={approve}
                          className="min-h-[40px] rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60"
                        >
                          {busy === "approve" ? "Approving..." : "Confirm Approve & Send OTP"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmApprove(false)}
                          className="min-h-[40px] rounded-lg border border-border bg-card px-4 font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {showReject && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold">
                        Rejection reason (emailed to the applicant){" "}
                        <span className="text-red-600">*</span>
                      </label>
                      <textarea
                        rows={2}
                        className="form-input py-2"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="e.g. The ID image is blurry; the document number is unreadable."
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy === "reject"}
                          onClick={reject}
                          className="min-h-[40px] rounded-lg bg-red-600 px-4 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          {busy === "reject" ? "Rejecting..." : "Confirm Reject"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowReject(false)}
                          className="min-h-[40px] rounded-lg border border-border bg-card px-4 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : selected.status === "approved" ? (
                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
                  <p>
                    Approved{" "}
                    {selected.reviewedAt ? new Date(selected.reviewedAt).toLocaleString() : ""}.
                    {selected.otpSentAt
                      ? ` Last OTP sent ${new Date(selected.otpSentAt).toLocaleString()}.`
                      : " OTP email has not been sent yet."}
                  </p>
                  <button
                    type="button"
                    onClick={resendOtp}
                    disabled={busy === "resend"}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-card px-3 font-semibold disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {busy === "resend" ? "Sending..." : "Resend OTP"}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                  Rejected{" "}
                  {selected.reviewedAt ? new Date(selected.reviewedAt).toLocaleString() : ""}
                  {selected.rejectionReason ? ` — ${selected.rejectionReason}` : ""}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
