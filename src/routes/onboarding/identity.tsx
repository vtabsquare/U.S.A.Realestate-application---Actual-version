import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Clock, FileUp, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { IdentityStatusBadge } from "@/components/status-badge";
import { useAuth } from "@/lib/auth-context";
import {
  ALLOWED_ID_MIME_TYPES,
  ID_DOCUMENT_TYPE_OPTIONS,
  MAX_ID_FILE_SIZE_BYTES,
  identitySubmissionSchema,
} from "@/lib/marketplace-schemas";
import { getSupabaseClient } from "@/lib/supabase";
import { submitIdentityServerFn } from "@/lib/server-actions";
import type { IdDocumentSide, IdDocumentType, IdentityReviewAudit } from "@/types/database";

export const Route = createFileRoute("/onboarding/identity")({
  head: () => ({
    meta: [{ title: "Government ID Verification | OpenBid" }],
  }),
  component: IdentityVerificationPage,
});

function IdentityVerificationPage() {
  return (
    <AuthGuard
      title="Government ID Verification"
      subtitle="Manual review only — submit one accepted US government ID to unlock full marketplace access."
      requiredStage="identity"
    >
      <IdentityVerificationContent />
    </AuthGuard>
  );
}

function IdentityVerificationContent() {
  const { user, session, identitySubmission, refreshUserData } = useAuth();
  const [documentType, setDocumentType] = useState<IdDocumentType>("us_drivers_license");
  const [filesBySide, setFilesBySide] = useState<Partial<Record<IdDocumentSide, File>>>({});
  const [previewsBySide, setPreviewsBySide] = useState<Partial<Record<IdDocumentSide, string>>>({});
  // Tracks every live object URL so all of them are revoked on reset and on unmount.
  const activePreviewUrlsRef = useRef<Set<string>>(new Set());
  const [attestationConfirmed, setAttestationConfirmed] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [auditHistory, setAuditHistory] = useState<IdentityReviewAudit[]>([]);

  const selectedSpec =
    ID_DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === documentType) ??
    ID_DOCUMENT_TYPE_OPTIONS[0]!;

  const loadAuditHistory = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !identitySubmission) {
      setAuditHistory([]);
      return;
    }
    const { data } = await supabase
      .from("identity_review_audit")
      .select("id, submission_id, reviewer_id, previous_status, new_status, reason, user_instructions, created_at")
      .eq("submission_id", identitySubmission.id)
      .order("created_at", { ascending: false });
    setAuditHistory((data as IdentityReviewAudit[] | null) ?? []);
  }, [identitySubmission]);

  useEffect(() => {
    loadAuditHistory();
  }, [loadAuditHistory]);

  useEffect(() => {
    const activeUrls = activePreviewUrlsRef.current;
    return () => {
      for (const url of activeUrls) URL.revokeObjectURL(url);
      activeUrls.clear();
    };
  }, []);

  function revokePreviewUrl(url: string | undefined) {
    if (!url) return;
    URL.revokeObjectURL(url);
    activePreviewUrlsRef.current.delete(url);
  }

  function clearAllFiles() {
    for (const url of activePreviewUrlsRef.current) URL.revokeObjectURL(url);
    activePreviewUrlsRef.current.clear();
    setPreviewsBySide({});
    setFilesBySide({});
  }

  function handleRemoveFile(side: IdDocumentSide, event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    revokePreviewUrl(previewsBySide[side]);
    setPreviewsBySide((prev) => {
      const next = { ...prev };
      delete next[side];
      return next;
    });
    setFilesBySide((prev) => {
      const next = { ...prev };
      delete next[side];
      return next;
    });
  }

  const currentStatus = identitySubmission?.status ?? "not_started";
  const canUpload = currentStatus === "not_started" || currentStatus === "needs_resubmission";

  function handleFileChange(side: IdDocumentSide, file: File | undefined) {
    if (!file) return;
    if (!ALLOWED_ID_MIME_TYPES.includes(file.type as (typeof ALLOWED_ID_MIME_TYPES)[number])) {
      setIssues([`Invalid format for ${side}. Please upload a JPEG, PNG, or WebP image.`]);
      return;
    }
    if (file.size > MAX_ID_FILE_SIZE_BYTES) {
      setIssues([`File for ${side} exceeds the 10 MB limit.`]);
      return;
    }
    setIssues([]);
    revokePreviewUrl(previewsBySide[side]);
    const previewUrl = URL.createObjectURL(file);
    activePreviewUrlsRef.current.add(previewUrl);
    setPreviewsBySide((prev) => ({ ...prev, [side]: previewUrl }));
    setFilesBySide((prev) => ({ ...prev, [side]: file }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = identitySubmissionSchema.safeParse({
      documentType,
      attestationConfirmed,
    });

    const nextIssues: string[] = [];
    if (!validation.success) {
      nextIssues.push(...validation.error.issues.map((i) => i.message));
    }

    for (const sideSpec of selectedSpec.requiredSides) {
      if (!filesBySide[sideSpec.side]) {
        nextIssues.push(`Please upload: ${sideSpec.label}.`);
      }
    }

    if (nextIssues.length > 0) {
      setIssues(nextIssues);
      setNotice("");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !session || !user) {
      setIssues(["You must be signed in with a configured Supabase project to submit IDs."]);
      return;
    }

    setIssues([]);
    setNotice("");
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("accessToken", session.access_token);
      formData.append("documentType", documentType);
      formData.append("attestationConfirmed", "true");
      for (const sideSpec of selectedSpec.requiredSides) {
        const file = filesBySide[sideSpec.side];
        if (file) {
          formData.append(sideSpec.side, file, `document-${sideSpec.side}`);
        }
      }

      const data = await submitIdentityServerFn({ data: formData });

      if (data && "error" in data && data.error) {
        setIssues([String(data.error)]);
        return;
      }

      clearAllFiles();
      setAttestationConfirmed(false);
      await refreshUserData();
      await loadAuditHistory();
      setNotice("Your government ID was uploaded to private storage and is now Pending Review.");
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Identity submission failed."]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
      <section className="rounded-2xl border border-border bg-card p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
          <div>
            <h2 className="text-lg font-semibold">Submission Status</h2>
            <p className="text-xs text-muted-foreground">
              Manual review by an authorized administrator only (no automated Stripe Identity).
            </p>
          </div>
          <IdentityStatusBadge status={currentStatus} />
        </div>

        {currentStatus === "pending_review" && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
            <div className="flex items-center gap-2 font-semibold">
              <Clock className="h-5 w-5 text-amber-700" />
              Pending Manual Review
            </div>
            <p className="mt-2 text-sm text-amber-900">
              Your documents are stored securely in private storage. An authorized OpenBid reviewer
              will manually verify your submission and send an update via Brevo email.
            </p>
          </div>
        )}

        {currentStatus === "under_review" && (
          <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-5 text-blue-950">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-5 w-5 text-blue-700" />
              Currently Under Review
            </div>
            <p className="mt-2 text-sm text-blue-900">
              A reviewer has opened your submission and is checking the document images against your
              registration details.
            </p>
          </div>
        )}

        {currentStatus === "verified" && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" />
              Identity Verified
            </div>
            <p className="mt-2 text-sm text-emerald-900">
              Your submission has been approved under our manual review policy. Property discovery is
              now unlocked for Buyer and Both accounts.
            </p>
          </div>
        )}

        {(currentStatus === "rejected" || currentStatus === "escalated") && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-5 text-red-950">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-5 w-5 text-red-700" />
              {currentStatus === "rejected" ? "Submission Not Approved" : "Submission Escalated"}
            </div>
            <p className="mt-2 text-sm text-red-900">
              {identitySubmission?.decision_reason ||
                "Please contact support for further assistance regarding this submission."}
            </p>
          </div>
        )}

        {currentStatus === "needs_resubmission" && (
          <div className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-5 text-orange-950">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-5 w-5 text-orange-700" />
              Resubmission Required
            </div>
            {identitySubmission?.decision_reason && (
              <p className="mt-2 text-sm">
                <strong>Reason:</strong> {identitySubmission.decision_reason}
              </p>
            )}
            {identitySubmission?.user_instructions && (
              <p className="mt-1 text-sm">
                <strong>Instructions:</strong> {identitySubmission.user_instructions}
              </p>
            )}
          </div>
        )}

        {canUpload && (
          <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="documentType"
                className="mb-2 block text-sm font-semibold text-foreground"
              >
                1. Select accepted US government ID type
              </label>
              <select
                id="documentType"
                value={documentType}
                onChange={(e) => {
                  setDocumentType(e.target.value as IdDocumentType);
                  clearAllFiles();
                }}
                className="form-input"
              >
                {ID_DOCUMENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-muted-foreground">{selectedSpec.helper}</p>
            </div>

            <div className="space-y-4">
              <p className="text-sm font-semibold text-foreground">
                2. Upload required document image(s)
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {selectedSpec.requiredSides.map((sideSpec) => {
                  const chosen = filesBySide[sideSpec.side];
                  const previewUrl = previewsBySide[sideSpec.side];
                  const inputId = `id-upload-${sideSpec.side}`;
                  const fileInput = (
                    <input
                      id={inputId}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        handleFileChange(sideSpec.side, e.target.files?.[0]);
                        // Allow re-selecting the same file after Remove/Replace.
                        e.target.value = "";
                      }}
                    />
                  );

                  if (chosen && previewUrl) {
                    return (
                      <div
                        key={sideSpec.side}
                        className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-soft p-3"
                      >
                        <span className="text-sm font-semibold text-foreground">
                          {sideSpec.label}
                        </span>
                        <img
                          src={previewUrl}
                          alt={`${sideSpec.label} preview`}
                          className="max-h-44 w-full rounded-lg border border-border bg-white object-contain"
                        />
                        <span className="truncate text-xs text-muted-foreground" title={chosen.name}>
                          {chosen.name} ({Math.round(chosen.size / 1024)} KB)
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <label
                            htmlFor={inputId}
                            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-muted"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Replace image
                          </label>
                          <button
                            type="button"
                            onClick={(event) => handleRemoveFile(sideSpec.side, event)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        </div>
                        {fileInput}
                      </div>
                    );
                  }

                  return (
                    <label
                      key={sideSpec.side}
                      htmlFor={inputId}
                      className="flex min-h-[128px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-surface-soft p-4 text-center transition-colors hover:border-primary/50"
                    >
                      <FileUp className="h-6 w-6 text-primary" />
                      <span className="mt-2 text-sm font-semibold text-foreground">
                        {sideSpec.label}
                      </span>
                      <span className="mt-1 text-xs text-muted-foreground">
                        Tap to take photo or choose JPEG/PNG/WebP (max 10 MB)
                      </span>
                      {fileInput}
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-soft p-4 text-sm">
              <input
                type="checkbox"
                checked={attestationConfirmed}
                onChange={(e) => setAttestationConfirmed(e.target.checked)}
                className="mt-1 h-4 w-4 accent-primary"
              />
              <span>
                I confirm that this government ID belongs to me and that my registration details
                match the document.
              </span>
            </label>

            {issues.length > 0 && (
              <div className="form-message form-message-error" role="alert">
                <ul>
                  {issues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
            {notice && (
              <p className="form-message form-message-info" role="status">
                {notice}
              </p>
            )}

            <button className="primary-action" type="submit" disabled={submitting}>
              {submitting ? "Uploading securely..." : "Submit for Manual Review →"}
            </button>
          </form>
        )}
      </section>

      <aside className="space-y-5">
        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="text-base font-semibold">How we protect your ID</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li>• Stored in a private bucket with zero public URLs.</li>
            <li>• Random UUID filenames; your name and email are never in storage paths.</li>
            <li>• Server-side verification checks image MIME type, size, and file magic bytes.</li>
            <li>• Only authorized reviewers receive short-lived 60-second signed view links.</li>
            <li>• Never cached by the Android PWA service worker.</li>
          </ul>
          <p className="mt-3 rounded-lg bg-surface-soft p-3 text-[11px] text-muted-foreground">
            <strong>Notice:</strong> Manual visual review checks readability and visible
            consistency under OpenBid policy; it does not verify authenticity against government
            issuing databases.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="text-base font-semibold">Review History</h3>
          {auditHistory.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No review events recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {auditHistory.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-border bg-surface-soft p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <IdentityStatusBadge status={item.new_status} />
                    <span className="text-[11px] text-muted-foreground">
                      {new Date(item.created_at).toLocaleString()}
                    </span>
                  </div>
                  {item.reason && <p className="mt-2 text-foreground">{item.reason}</p>}
                  {item.user_instructions && (
                    <p className="mt-1 text-muted-foreground">{item.user_instructions}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
