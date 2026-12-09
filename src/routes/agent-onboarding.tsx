import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Camera,
  CheckCircle2,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from "lucide-react";

import { AgreementSignature } from "@/components/agreement-signature";
import { MarketplaceAuthFrame } from "@/components/marketplace-auth-frame";
import { downloadPdfFromBase64 } from "@/lib/agreement-pdf";
import {
  AI_FIELD_KEYS,
  AI_ONBOARDING_DOCUMENT_LABELS,
  AI_ONBOARDING_DOCUMENT_TYPES,
  aiOnboardingApplicationSchema,
  type AiFieldKey,
  type ExtractedIdFields,
  type FieldSource,
  type StripeMatchStatus,
} from "@/lib/ai-onboarding";
import { MAX_ID_FILE_SIZE_BYTES } from "@/lib/marketplace-schemas";
import {
  extractAndVerifyIdDocumentFn,
  submitAiOnboardingApplicationFn,
} from "@/lib/server-actions";
import { US_STATES } from "@/lib/us-states";

export const Route = createFileRoute("/agent-onboarding")({
  head: () => ({
    meta: [
      { title: "Fast-Track with Government ID | OpenBid" },
      {
        name: "description",
        content:
          "Upload your government ID and let the OpenBid AI agent prefill your application for admin approval.",
      },
    ],
  }),
  component: AgentOnboardingPage,
});

type Step = "upload" | "analyzing" | "review" | "account" | "submitted";

interface ExtractionResult {
  extractionToken: string;
  extractedFields: ExtractedIdFields;
  fieldSources: Partial<Record<AiFieldKey, FieldSource>>;
  prefilledFieldKeys: AiFieldKey[];
  stripeMatchStatus: StripeMatchStatus;
  stripeReferenceId: string | null;
  stripeVerificationStatus: "verified" | "requires_review" | null;
  aiWarning: string | null;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const SOURCE_LABEL: Record<FieldSource, string> = {
  ai: "Read by AI from your ID",
  stripe: "Filled from Stripe Identity record",
  ai_stripe: "Read by AI and confirmed by Stripe Identity",
};

function AiPrefilledBadge({
  source,
  edited,
}: {
  source?: FieldSource | undefined;
  edited: boolean;
}) {
  if (edited) {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
        Edited by you
      </span>
    );
  }
  return (
    <span
      title={source ? SOURCE_LABEL[source] : "Prefilled by the AI agent"}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700"
    >
      <Sparkles className="h-3 w-3" aria-hidden="true" />
      AI Prefilled
    </span>
  );
}

function StripeMatchBadge({
  status,
  referenceId,
  verificationStatus,
}: {
  status: StripeMatchStatus;
  referenceId: string | null;
  verificationStatus: "verified" | "requires_review" | null;
}) {
  if (status === "matched") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
        <BadgeCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        <strong>Stripe Identity — Matched{referenceId ? `: ${referenceId}` : ""}</strong>
        {verificationStatus === "requires_review" && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
            Requires manual review
          </span>
        )}
      </div>
    );
  }
  if (status === "partial_match") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
        <strong>Stripe Identity — Partial match{referenceId ? `: ${referenceId}` : ""}</strong>
        <span>Some details differ. Please double-check every field.</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
      <ShieldAlert className="h-4 w-4 text-slate-500" aria-hidden="true" />
      <strong>Stripe Identity — No matching record</strong>
      <span>An administrator will verify your ID manually.</span>
    </div>
  );
}

function AgentOnboardingPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [fields, setFields] = useState<ExtractedIdFields | null>(null);
  const [email, setEmail] = useState("");
  const [accountType, setAccountType] = useState<"buyer" | "seller">("buyer");
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [agreementSignature, setAgreementSignature] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [policyPreview, setPolicyPreview] = useState<"terms" | "privacy" | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [signedPdf, setSignedPdf] = useState<{ base64: string; fileName: string } | null>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function acceptFile(candidate: File | undefined | null) {
    if (!candidate) return;
    if (!ACCEPTED_TYPES.includes(candidate.type)) {
      setIssues(["Upload a JPEG, PNG, or WebP image of your government ID."]);
      return;
    }
    if (candidate.size > MAX_ID_FILE_SIZE_BYTES) {
      setIssues(["The image is larger than 10 MB. Please upload a smaller photo."]);
      return;
    }
    setIssues([]);
    setFile(candidate);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(candidate));
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    acceptFile(event.dataTransfer.files?.[0]);
  }

  async function runExtraction() {
    if (!file) {
      setIssues(["Choose an image of your government ID first."]);
      return;
    }
    setIssues([]);
    setStep("analyzing");
    try {
      const formData = new FormData();
      formData.append("idImage", file);
      const res = await extractAndVerifyIdDocumentFn({ data: formData });
      if (!res || "error" in res) {
        setIssues([
          res && "error" in res ? String(res.error) : "The AI agent could not process this image.",
        ]);
        setStep("upload");
        return;
      }
      setExtraction(res);
      setFields({ ...res.extractedFields });
      setStep("review");
    } catch (err) {
      setIssues([
        err instanceof Error ? err.message : "The AI agent could not process this image.",
      ]);
      setStep("upload");
    }
  }

  function updateField(key: AiFieldKey, value: string) {
    setFields((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function isPrefilled(key: AiFieldKey) {
    return Boolean(extraction?.prefilledFieldKeys.includes(key));
  }

  function isEdited(key: AiFieldKey) {
    if (!extraction || !fields) return false;
    return extraction.extractedFields[key] !== fields[key];
  }

  function fieldBadge(key: AiFieldKey) {
    if (!isPrefilled(key)) return null;
    return <AiPrefilledBadge source={extraction?.fieldSources[key]} edited={isEdited(key)} />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields || !extraction) return;

    const payload = {
      email,
      accountType,
      fullLegalName: fields.fullLegalName,
      dateOfBirth: fields.dateOfBirth,
      documentType: fields.documentType,
      documentNumber: fields.documentNumber,
      addressLine: fields.addressLine,
      city: fields.city,
      stateCode: fields.stateCode,
      zipCode: fields.zipCode,
      agreementAccepted,
      agreementSignature,
      termsAccepted,
      privacyAcknowledged,
    };
    const parsed = aiOnboardingApplicationSchema.safeParse(payload);
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => i.message));
      return;
    }

    setIssues([]);
    setSubmitting(true);
    try {
      const res = await submitAiOnboardingApplicationFn({
        data: { ...payload, extractionToken: extraction.extractionToken },
      });
      if (!res || "error" in res) {
        setIssues([res && "error" in res ? String(res.error) : "Submission failed."]);
        return;
      }
      if (res.pdfBase64 && res.pdfFileName) {
        setSignedPdf({ base64: res.pdfBase64, fileName: res.pdfFileName });
        downloadPdfFromBase64(res.pdfBase64, res.pdfFileName);
      }
      setSubmittedEmail(parsed.data.email);
      setStep("submitted");
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Submission failed."]);
    } finally {
      setSubmitting(false);
    }
  }

  function startOver() {
    setStep("upload");
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setExtraction(null);
    setFields(null);
    setIssues([]);
  }

  const issuesBlock =
    issues.length > 0 ? (
      <div className="form-message form-message-error" role="alert">
        <strong>Please review the following:</strong>
        <ul>
          {issues.map((issue, index) => (
            <li key={`${issue}-${index}`}>{issue}</li>
          ))}
        </ul>
      </div>
    ) : null;

  const stepNumber =
    step === "upload"
      ? 1
      : step === "analyzing"
        ? 2
        : step === "review"
          ? 3
          : step === "account"
            ? 4
            : 5;
  const headings: Record<Step, { eyebrow: string; title: string; intro: string }> = {
    upload: {
      eyebrow: "AI Agent · Upload ID",
      title: "Fast-track with your Government ID",
      intro:
        "Upload the front of your US driver's license, state ID, or passport. Our AI agent reads it and prefills your application.",
    },
    analyzing: {
      eyebrow: "AI Agent · Reading",
      title: "Reading your ID…",
      intro: "AI Agent is reading your ID & verifying against Stripe Identity...",
    },
    review: {
      eyebrow: "AI Agent · Review",
      title: "Review your prefilled details",
      intro:
        "Every field marked AI Prefilled came from your ID. Check each one and edit anything if needed, then continue to your account details.",
    },
    account: {
      eyebrow: "AI Agent · Account & Agreement",
      title: "Enter your email & sign agreement",
      intro:
        "Add your email address, choose your Buyer or Seller role, and sign the marketplace agreement to submit for admin review.",
    },
    submitted: {
      eyebrow: "AI Agent · Submitted",
      title: "Submitted for Admin Approval",
      intro: "Once approved, you will receive a 6-digit OTP by email for your first-time login.",
    },
  };

  return (
    <MarketplaceAuthFrame mode="register">
      <div className="form-step-heading">
        <div>
          <p className="eyebrow">{headings[step].eyebrow}</p>
          <h1 ref={headingRef} tabIndex={-1}>
            {headings[step].title}
          </h1>
          <p className="form-intro">{headings[step].intro}</p>
        </div>
        <span className="step-count">
          0{stepNumber} <span>/ 05</span>
        </span>
      </div>

      <div className="onboarding-progress" aria-label={`AI onboarding step ${stepNumber} of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={n <= stepNumber ? "is-current" : undefined} />
        ))}
      </div>

      {step === "upload" && (
        <div className="auth-form">
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? "border-primary bg-surface-blue"
                : "border-border bg-surface-soft hover:bg-muted"
            }`}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Selected government ID preview"
                className="max-h-52 w-full rounded-xl border border-border bg-white object-contain"
              />
            ) : (
              <>
                <Upload className="h-8 w-8 text-primary" aria-hidden="true" />
                <strong className="text-sm">Drag & drop your ID here, or click to browse</strong>
                <span className="text-xs text-muted-foreground">
                  JPEG, PNG, or WebP · max 10 MB
                </span>
              </>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            className="sr-only"
            onChange={handleFileChange}
            aria-label="Upload government ID image"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={handleFileChange}
            aria-label="Take a photo of your government ID"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="secondary-action flex-1"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
              Use camera instead
            </button>
            {file && (
              <button
                type="button"
                className="secondary-action flex-1"
                onClick={() => {
                  setIssues([]);
                  fileInputRef.current?.click();
                }}
              >
                <Upload className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
                Re-upload ID
              </button>
            )}
          </div>

          {file && (
            <p className="text-xs text-muted-foreground">
              Selected: <strong>{file.name}</strong> ({Math.round(file.size / 1024)} KB)
            </p>
          )}

          {issuesBlock}

          <button className="primary-action" type="button" onClick={runExtraction} disabled={!file}>
            Scan with AI Agent <span aria-hidden="true">→</span>
          </button>
          <p className="form-footnote">
            Your ID is stored in private, encrypted storage and is only visible to OpenBid
            administrators. Prefer the standard form?{" "}
            <Link to="/register" className="font-semibold underline">
              Create an account manually
            </Link>
            .
          </p>
        </div>
      )}

      {step === "analyzing" && (
        <div
          className="mt-6 flex flex-col items-center gap-4 rounded-2xl border border-border bg-surface-soft p-8 text-center"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden="true" />
          <p className="text-sm font-semibold">
            AI Agent is reading your ID &amp; verifying against Stripe Identity...
          </p>
          <p className="text-xs text-muted-foreground">This usually takes 5–15 seconds.</p>
        </div>
      )}

      {step === "review" && fields && extraction && (
        <div className="auth-form">
          <StripeMatchBadge
            status={extraction.stripeMatchStatus}
            referenceId={extraction.stripeReferenceId}
            verificationStatus={extraction.stripeVerificationStatus}
          />
          {extraction.aiWarning && (
            <p className="form-message form-message-info" role="status">
              {extraction.aiWarning}
            </p>
          )}

          <fieldset className="grid gap-3 rounded-2xl border border-border p-4">
            <legend className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Identity details
            </legend>
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor="ai-fullLegalName">Full legal name</label>
                {fieldBadge("fullLegalName")}
              </div>
              <input
                id="ai-fullLegalName"
                className="form-input"
                value={fields.fullLegalName}
                onChange={(e) => updateField("fullLegalName", e.target.value)}
                maxLength={100}
                autoComplete="name"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="field-group">
                <div className="field-label-row">
                  <label htmlFor="ai-dateOfBirth">Date of birth</label>
                  {fieldBadge("dateOfBirth")}
                </div>
                <input
                  id="ai-dateOfBirth"
                  type="date"
                  className="form-input"
                  value={fields.dateOfBirth}
                  onChange={(e) => updateField("dateOfBirth", e.target.value)}
                />
              </div>
              <div className="field-group">
                <div className="field-label-row">
                  <label htmlFor="ai-documentType">Document type</label>
                  {fieldBadge("documentType")}
                </div>
                <select
                  id="ai-documentType"
                  className="form-input"
                  value={fields.documentType}
                  onChange={(e) => updateField("documentType", e.target.value)}
                >
                  <option value="">Select document type</option>
                  {AI_ONBOARDING_DOCUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {AI_ONBOARDING_DOCUMENT_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor="ai-documentNumber">Document number</label>
                {fieldBadge("documentNumber")}
              </div>
              <input
                id="ai-documentNumber"
                className="form-input"
                value={fields.documentNumber}
                onChange={(e) => updateField("documentNumber", e.target.value.toUpperCase())}
                maxLength={40}
              />
            </div>
          </fieldset>

          <fieldset className="grid gap-3 rounded-2xl border border-border p-4">
            <legend className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Location (from your ID)
            </legend>
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor="ai-addressLine">Street address</label>
                {fieldBadge("addressLine")}
              </div>
              <input
                id="ai-addressLine"
                className="form-input"
                value={fields.addressLine}
                onChange={(e) => updateField("addressLine", e.target.value)}
                maxLength={200}
                autoComplete="street-address"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="field-group">
                <div className="field-label-row">
                  <label htmlFor="ai-city" className="whitespace-nowrap">City</label>
                  {fieldBadge("city")}
                </div>
                <input
                  id="ai-city"
                  className="form-input"
                  value={fields.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  maxLength={100}
                  autoComplete="address-level2"
                />
              </div>
              <div className="field-group">
                <div className="field-label-row">
                  <label htmlFor="ai-stateCode" className="whitespace-nowrap">State</label>
                  {fieldBadge("stateCode")}
                </div>
                <select
                  id="ai-stateCode"
                  className="form-input"
                  value={fields.stateCode}
                  onChange={(e) => updateField("stateCode", e.target.value)}
                >
                  <option value="">Select state</option>
                  {US_STATES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name} ({st.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group sm:max-w-[240px]">
                <div className="field-label-row">
                  <label htmlFor="ai-zipCode" className="whitespace-nowrap">ZIP code</label>
                  {fieldBadge("zipCode")}
                </div>
                <input
                  id="ai-zipCode"
                  className="form-input"
                  value={fields.zipCode}
                  onChange={(e) => updateField("zipCode", e.target.value.replace(/[^\d-]/g, ""))}
                  maxLength={10}
                  inputMode="numeric"
                  autoComplete="postal-code"
                />
              </div>
            </div>
          </fieldset>

          {issuesBlock}

          <div className="registration-step-actions">
            <button
              className="secondary-action"
              type="button"
              onClick={startOver}
            >
              <span aria-hidden="true">←</span> Upload a different ID
            </button>
            <button
              className="primary-action"
              type="button"
              onClick={() => {
                if (!fields.fullLegalName.trim()) {
                  setIssues(["Please enter your full legal name before continuing."]);
                  return;
                }
                setIssues([]);
                setStep("account");
              }}
            >
              Continue to Account &amp; Agreement <span aria-hidden="true">→</span>
            </button>
          </div>
          <p className="form-footnote">
            {AI_FIELD_KEYS.filter((k) => isPrefilled(k)).length} of {AI_FIELD_KEYS.length} fields
            were prefilled by the AI agent. You can edit any of them.
          </p>
        </div>
      )}

      {step === "account" && fields && extraction && (
        <form className="auth-form mt-6" onSubmit={handleSubmit} noValidate>
          <fieldset className="grid gap-3 rounded-2xl border border-border p-4">
            <legend className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Your account (enter manually)
            </legend>
            <div className="field-group">
              <label htmlFor="ai-email">Email address</label>
              <input
                id="ai-email"
                type="email"
                className="form-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                maxLength={255}
                autoComplete="email"
                required
              />
            </div>
            <div className="field-group">
              <span className="text-sm font-semibold">Account role</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account role">
                {(["buyer", "seller"] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    role="radio"
                    aria-checked={accountType === role}
                    onClick={() => {
                      setAccountType(role);
                      setAgreementAccepted(false);
                    }}
                    className={`min-h-[44px] rounded-xl border px-3 text-sm font-semibold ${
                      accountType === role
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:bg-muted"
                    }`}
                  >
                    {role === "buyer" ? "Buyer" : "Seller"}
                  </button>
                ))}
              </div>
            </div>
          </fieldset>

          <section className="grid gap-3 rounded-2xl border border-border bg-surface-soft p-4">
            <h2 className="text-sm font-bold">
              {accountType === "buyer"
                ? "Buyer Auction Purchase Agreement"
                : "Seller Auction Sale & Exclusivity Agreement"}
            </h2>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {accountType === "buyer"
                ? "Placing a bid is a binding offer. If your bid wins, you commit to buy and complete closing on that property, and may not withdraw except as expressly permitted by written seller contingency or verified title defect."
                : "If a qualified buyer wins your listed property through bidding, you commit to sell it to that buyer, and you will not sell, transfer, or accept outside offers while it is listed in an active auction or after it is won."}
            </p>
            <label className="checkbox-row flex items-start gap-2.5 text-xs font-medium">
              <input
                type="checkbox"
                checked={agreementAccepted}
                onChange={(e) => setAgreementAccepted(e.target.checked)}
              />
              <span>
                I have read and agree to the {accountType === "buyer" ? "Buyer" : "Seller"}{" "}
                Agreement.
              </span>
            </label>
            <AgreementSignature
              id="ai-agreement-signature"
              label={`${accountType === "buyer" ? "Buyer" : "Seller"} E-Signature`}
              value={agreementSignature}
              onChange={setAgreementSignature}
              signerHint={fields.fullLegalName}
            />
          </section>

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <label className="checkbox-row flex-1">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                />
                <span>I accept the Terms and Conditions.</span>
              </label>
              <button
                type="button"
                onClick={() => setPolicyPreview("terms")}
                aria-label="Preview Terms and Conditions"
                title="Preview Terms and Conditions"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="checkbox-row flex-1">
                <input
                  type="checkbox"
                  checked={privacyAcknowledged}
                  onChange={(e) => setPrivacyAcknowledged(e.target.checked)}
                />
                <span>
                  I acknowledge the Privacy Policy and consent to ID review by OpenBid staff.
                </span>
              </label>
              <button
                type="button"
                onClick={() => setPolicyPreview("privacy")}
                aria-label="Preview Privacy Policy"
                title="Preview Privacy Policy"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {policyPreview && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={policyPreview === "terms" ? "Terms and Conditions" : "Privacy Policy"}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
              onClick={() => setPolicyPreview(null)}
            >
              <div
                className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      OpenBid Legal Preview (Sample)
                    </p>
                    <h3 className="mt-0.5 text-base font-bold text-foreground">
                      {policyPreview === "terms"
                        ? "Terms and Conditions"
                        : "Privacy Policy & ID Review Consent"}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPolicyPreview(null)}
                    aria-label="Close preview"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 space-y-3 text-xs leading-relaxed text-muted-foreground">
                  {policyPreview === "terms" ? (
                    <>
                      <p>
                        <strong className="text-foreground">1. Marketplace Eligibility:</strong>{" "}
                        OpenBid provides U.S. real estate auction discovery for verified buyers and
                        sellers. All demo listings are clearly labelled as demonstration inventory.
                      </p>
                      <p>
                        <strong className="text-foreground">2. Accurate Information:</strong> You
                        confirm that all submitted identity and account details are accurate and
                        belong to you.
                      </p>
                      <p>
                        <strong className="text-foreground">3. Binding Role Agreements:</strong>{" "}
                        Auction participation is governed by the Buyer or Seller Agreement signed
                        during onboarding.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        <strong className="text-foreground">1. Private ID Storage:</strong> Your
                        government ID image is stored in a private, encrypted bucket accessible only
                        to authorized OpenBid administrators via short-lived signed URLs.
                      </p>
                      <p>
                        <strong className="text-foreground">2. AI &amp; Manual Review:</strong>{" "}
                        You consent to automated AI field extraction and manual verification by
                        OpenBid staff to confirm your identity.
                      </p>
                      <p>
                        <strong className="text-foreground">3. Location Privacy:</strong> Your
                        preferred US search location and radius are used solely to rank nearby
                        properties and are never shared publicly.
                      </p>
                    </>
                  )}
                </div>
                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPolicyPreview(null)}
                    className="min-h-[38px] rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-brand-deep"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

          {issuesBlock}

          <div className="registration-step-actions">
            <button
              className="secondary-action"
              type="button"
              onClick={() => {
                setIssues([]);
                setStep("review");
              }}
              disabled={submitting}
            >
              <span aria-hidden="true">←</span> Back to AI Preview
            </button>
            <button className="primary-action" type="submit" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit for Admin Review"}{" "}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>
      )}

      {step === "submitted" && (
        <div className="mt-6 space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              Submitted for Admin Approval
            </div>
            <p className="mt-2 text-sm text-emerald-900">
              Once approved, you will receive a 6-digit OTP by email at{" "}
              <strong>{submittedEmail}</strong> for your first-time login.
            </p>
          </div>
          {signedPdf && (
            <button
              type="button"
              className="secondary-action"
              onClick={() => downloadPdfFromBase64(signedPdf.base64, signedPdf.fileName)}
            >
              Download Signed Agreement PDF
            </button>
          )}
          <Link
            to="/first-time-login"
            search={{ email: submittedEmail }}
            className="primary-action"
          >
            I have my OTP — First-time login <span aria-hidden="true">→</span>
          </Link>
          <p className="form-footnote">
            Already have a password?{" "}
            <Link to="/login" className="font-semibold underline">
              Sign in
            </Link>
          </p>
        </div>
      )}
    </MarketplaceAuthFrame>
  );
}
