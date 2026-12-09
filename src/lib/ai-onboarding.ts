import { z } from "zod";

import { normalizeUsStateCode, stateCodeSchema } from "@/lib/auth-form-schemas";

/**
 * Shared (client + server) helpers for the AI Document-First Onboarding Agent.
 * Pure functions only — no Supabase, no secrets — so they can be unit-tested.
 */

export const AI_ONBOARDING_DOCUMENT_TYPES = [
  "us_drivers_license",
  "us_state_id",
  "us_passport",
] as const;
export type AiOnboardingDocumentType = (typeof AI_ONBOARDING_DOCUMENT_TYPES)[number];

export const AI_ONBOARDING_DOCUMENT_LABELS: Record<AiOnboardingDocumentType, string> = {
  us_drivers_license: "US Driver's License",
  us_state_id: "US State ID",
  us_passport: "US Passport",
};

export type StripeMatchStatus = "matched" | "partial_match" | "no_match";
export type AiOnboardingStatus = "pending_admin_approval" | "approved" | "rejected";

/** Field keys shown on the AI preview form. */
export const AI_FIELD_KEYS = [
  "fullLegalName",
  "dateOfBirth",
  "documentType",
  "documentNumber",
  "addressLine",
  "city",
  "stateCode",
  "zipCode",
] as const;
export type AiFieldKey = (typeof AI_FIELD_KEYS)[number];

export const AI_FIELD_LABELS: Record<AiFieldKey, string> = {
  fullLegalName: "Full legal name",
  dateOfBirth: "Date of birth",
  documentType: "Document type",
  documentNumber: "Document number",
  addressLine: "Street address",
  city: "City",
  stateCode: "State",
  zipCode: "ZIP code",
};

export interface ExtractedIdFields {
  fullLegalName: string;
  /** ISO date YYYY-MM-DD, or "" when unknown. */
  dateOfBirth: string;
  documentType: AiOnboardingDocumentType | "";
  documentNumber: string;
  addressLine: string;
  city: string;
  stateCode: string;
  zipCode: string;
}

export type FieldSource = "ai" | "stripe" | "ai_stripe";

export interface MockStripeIdentityRecordLike {
  id: string;
  full_legal_name: string;
  date_of_birth: string;
  document_type: string;
  document_number: string;
  address_line: string;
  city: string;
  state_code: string;
  zip_code: string;
  stripe_verification_status: "verified" | "requires_review";
  stripe_reference_id: string;
}

export const EMPTY_EXTRACTED_FIELDS: ExtractedIdFields = {
  fullLegalName: "",
  dateOfBirth: "",
  documentType: "",
  documentNumber: "",
  addressLine: "",
  city: "",
  stateCode: "",
  zipCode: "",
};

// -----------------------------------------------------------------------------
// Normalizers
// -----------------------------------------------------------------------------
export function normalizePersonName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

export function normalizeDocumentNumber(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Accepts YYYY-MM-DD, MM/DD/YYYY, MM-DD-YYYY, M/D/YYYY. Returns YYYY-MM-DD or "". */
export function normalizeDateOfBirth(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (us) {
    month = Number(us[1]);
    day = Number(us[2]);
    year = Number(us[3]);
  } else {
    return "";
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return "";
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function normalizeZipCode(value: string): string {
  const match = /\d{5}(-\d{4})?/.exec(value);
  return match ? match[0] : "";
}

function toDocumentType(value: unknown): AiOnboardingDocumentType | "" {
  if (typeof value !== "string") return "";
  const v = value.trim().toLowerCase();
  if ((AI_ONBOARDING_DOCUMENT_TYPES as readonly string[]).includes(v)) {
    return v as AiOnboardingDocumentType;
  }
  if (v.includes("passport")) return "us_passport";
  if (v.includes("driver") || v.includes("license") || v.includes("licence")) {
    return "us_drivers_license";
  }
  if (v.includes("state") || v.includes("identification") || v === "id") return "us_state_id";
  return "";
}

/** Coerces any loosely-shaped AI output into clean, normalized fields. */
export function sanitizeExtractedFields(raw: unknown): ExtractedIdFields {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (key: string) => {
    const v = obj[key];
    return typeof v === "string" ? v.trim().slice(0, 200) : "";
  };
  return {
    fullLegalName: str("fullLegalName").replace(/\s+/g, " "),
    dateOfBirth: normalizeDateOfBirth(str("dateOfBirth")),
    documentType: toDocumentType(obj["documentType"]),
    documentNumber: normalizeDocumentNumber(str("documentNumber")).slice(0, 40),
    addressLine: str("addressLine").replace(/\s+/g, " "),
    city: str("city").replace(/\s+/g, " "),
    stateCode: normalizeUsStateCode(str("stateCode")) ?? "",
    zipCode: normalizeZipCode(str("zipCode")),
  };
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

// -----------------------------------------------------------------------------
// Mock Stripe Identity matching & merge
// -----------------------------------------------------------------------------
export function evaluateStripeMatch(
  fields: ExtractedIdFields,
  record: MockStripeIdentityRecordLike | null,
): StripeMatchStatus {
  if (!record) return "no_match";
  const docMatches =
    Boolean(fields.documentNumber) &&
    normalizeDocumentNumber(record.document_number) ===
      normalizeDocumentNumber(fields.documentNumber);
  const nameMatches =
    Boolean(fields.fullLegalName) &&
    normalizePersonName(record.full_legal_name) === normalizePersonName(fields.fullLegalName);
  const dobMatches =
    Boolean(fields.dateOfBirth) &&
    normalizeDateOfBirth(record.date_of_birth) === normalizeDateOfBirth(fields.dateOfBirth);

  if (docMatches && nameMatches && dobMatches) return "matched";
  if (docMatches || (nameMatches && dobMatches)) return "partial_match";
  return "no_match";
}

/**
 * Merges AI-extracted fields with the Mock Stripe record.
 * - matched: the verified Stripe record is authoritative for every field.
 * - partial_match: Stripe values only fill fields the AI could not read.
 * - no_match: AI values only.
 */
export function mergeWithStripeRecord(
  aiFields: ExtractedIdFields,
  record: MockStripeIdentityRecordLike | null,
  matchStatus: StripeMatchStatus,
): { fields: ExtractedIdFields; sources: Partial<Record<AiFieldKey, FieldSource>> } {
  const sources: Partial<Record<AiFieldKey, FieldSource>> = {};
  const merged: ExtractedIdFields = { ...aiFields };

  for (const key of AI_FIELD_KEYS) {
    if (aiFields[key]) sources[key] = "ai";
  }

  if (!record || matchStatus === "no_match") {
    return { fields: merged, sources };
  }

  const stripeValues: ExtractedIdFields = {
    fullLegalName: titleCase(record.full_legal_name),
    dateOfBirth: normalizeDateOfBirth(record.date_of_birth),
    documentType: toDocumentType(record.document_type),
    documentNumber: normalizeDocumentNumber(record.document_number),
    addressLine: record.address_line,
    city: record.city,
    stateCode: normalizeUsStateCode(record.state_code) ?? "",
    zipCode: normalizeZipCode(record.zip_code),
  };

  for (const key of AI_FIELD_KEYS) {
    const stripeValue = stripeValues[key];
    if (!stripeValue) continue;
    const hasAi = Boolean(aiFields[key]);
    if (matchStatus === "matched") {
      (merged as unknown as Record<string, string>)[key] = stripeValue;
      sources[key] = hasAi ? "ai_stripe" : "stripe";
    } else if (!hasAi) {
      (merged as unknown as Record<string, string>)[key] = stripeValue;
      sources[key] = "stripe";
    }
  }

  return { fields: merged, sources };
}

export function prefilledKeysFrom(fields: ExtractedIdFields): AiFieldKey[] {
  return AI_FIELD_KEYS.filter((key) => Boolean(fields[key]));
}

// -----------------------------------------------------------------------------
// Validation for the user-reviewed preview form (client + server)
// -----------------------------------------------------------------------------
export const aiOnboardingApplicationSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(255, "Email must be 255 characters or fewer."),
  accountType: z.enum(["buyer", "seller"], { error: "Choose Buyer or Seller." }),
  fullLegalName: z
    .string()
    .trim()
    .min(2, "Enter your full legal name.")
    .max(100, "Name must be 100 characters or fewer."),
  dateOfBirth: z
    .string()
    .trim()
    .refine((v) => normalizeDateOfBirth(v) !== "", "Enter a valid date of birth.")
    .refine((v) => {
      const iso = normalizeDateOfBirth(v);
      if (!iso) return false;
      const dob = new Date(`${iso}T00:00:00Z`);
      const eighteen = new Date();
      eighteen.setUTCFullYear(eighteen.getUTCFullYear() - 18);
      return dob <= eighteen && dob.getUTCFullYear() >= 1900;
    }, "You must be at least 18 years old."),
  documentType: z.enum(AI_ONBOARDING_DOCUMENT_TYPES, { error: "Choose the ID document type." }),
  documentNumber: z
    .string()
    .trim()
    .min(4, "Enter the document number shown on your ID.")
    .max(40, "Document number is too long."),
  addressLine: z.string().trim().max(200, "Address is too long.").default(""),
  city: z.string().trim().min(2, "Enter your city.").max(100, "City is too long."),
  stateCode: stateCodeSchema,
  zipCode: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, "Enter a valid 5-digit ZIP code."),
  agreementAccepted: z
    .boolean()
    .refine(Boolean, "Accept the marketplace agreement for your role to continue."),
  agreementSignature: z
    .string()
    .trim()
    .min(2, "Sign the marketplace agreement for your role.")
    .max(120000, "Signature payload is too large."),
  termsAccepted: z.boolean().refine(Boolean, "Accept the Terms and Conditions to continue."),
  privacyAcknowledged: z.boolean().refine(Boolean, "Acknowledge the Privacy Policy to continue."),
});
export type AiOnboardingApplicationInput = z.input<typeof aiOnboardingApplicationSchema>;

export const firstTimeOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(255),
  token: z
    .string()
    .trim()
    .regex(/^\d{6,10}$/, "Enter the verification code from your approval email."),
});
