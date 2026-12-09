import { describe, expect, it } from "vitest";

import {
  aiOnboardingApplicationSchema,
  EMPTY_EXTRACTED_FIELDS,
  evaluateStripeMatch,
  firstTimeOtpSchema,
  mergeWithStripeRecord,
  normalizeDateOfBirth,
  normalizePersonName,
  prefilledKeysFrom,
  sanitizeExtractedFields,
  type MockStripeIdentityRecordLike,
} from "@/lib/ai-onboarding";

const elena: MockStripeIdentityRecordLike = {
  id: "rec-1",
  full_legal_name: "Elena Rostova",
  date_of_birth: "1990-04-15",
  document_type: "us_drivers_license",
  document_number: "D9482710",
  address_line: "742 Evergreen Terrace",
  city: "Los Angeles",
  state_code: "CA",
  zip_code: "90012",
  stripe_verification_status: "verified",
  stripe_reference_id: "vs_mock_ca_001",
};

describe("normalizers", () => {
  it("parses US and ISO dates and rejects impossible ones", () => {
    expect(normalizeDateOfBirth("04/15/1990")).toBe("1990-04-15");
    expect(normalizeDateOfBirth("1990-04-15")).toBe("1990-04-15");
    expect(normalizeDateOfBirth("02/30/1990")).toBe("");
    expect(normalizeDateOfBirth("garbage")).toBe("");
  });

  it("compares names regardless of case, order, and punctuation", () => {
    expect(normalizePersonName("ROSTOVA, ELENA")).toBe(normalizePersonName("Elena Rostova"));
  });

  it("sanitizes loose AI output", () => {
    const fields = sanitizeExtractedFields({
      fullLegalName: "  ELENA   ROSTOVA ",
      dateOfBirth: "04/15/1990",
      documentType: "California Driver License",
      documentNumber: "d948-2710",
      stateCode: "ca",
      zipCode: "LOS ANGELES CA 90012",
      city: 42,
    });
    expect(fields.fullLegalName).toBe("ELENA ROSTOVA");
    expect(fields.dateOfBirth).toBe("1990-04-15");
    expect(fields.documentType).toBe("us_drivers_license");
    expect(fields.documentNumber).toBe("D9482710");
    expect(fields.stateCode).toBe("CA");
    expect(fields.zipCode).toBe("90012");
    expect(fields.city).toBe("");
  });
});

describe("Mock Stripe matching", () => {
  const ai = sanitizeExtractedFields({
    fullLegalName: "ELENA ROSTOVA",
    dateOfBirth: "1990-04-15",
    documentNumber: "D9482710",
  });

  it("is matched when document number, name and DOB agree", () => {
    expect(evaluateStripeMatch(ai, elena)).toBe("matched");
  });

  it("is partial when only some identifiers agree", () => {
    expect(evaluateStripeMatch({ ...ai, dateOfBirth: "1991-01-01" }, elena)).toBe("partial_match");
    expect(evaluateStripeMatch({ ...ai, documentNumber: "X0000000" }, elena)).toBe("partial_match");
  });

  it("is no_match without a record", () => {
    expect(evaluateStripeMatch(ai, null)).toBe("no_match");
  });

  it("fills location from the verified record on a match", () => {
    const { fields, sources } = mergeWithStripeRecord(ai, elena, "matched");
    expect(fields.city).toBe("Los Angeles");
    expect(fields.stateCode).toBe("CA");
    expect(fields.zipCode).toBe("90012");
    expect(fields.fullLegalName).toBe("Elena Rostova");
    expect(sources.city).toBe("stripe");
    expect(sources.documentNumber).toBe("ai_stripe");
    expect(prefilledKeysFrom(fields)).toHaveLength(8);
  });

  it("never overwrites AI values on a partial match", () => {
    const partialAi = { ...ai, fullLegalName: "Elena R Rostova" };
    const { fields } = mergeWithStripeRecord(partialAi, elena, "partial_match");
    expect(fields.fullLegalName).toBe("Elena R Rostova");
    expect(fields.city).toBe("Los Angeles");
  });

  it("returns nothing prefilled when AI read nothing and no record matched", () => {
    const { fields } = mergeWithStripeRecord(EMPTY_EXTRACTED_FIELDS, null, "no_match");
    expect(prefilledKeysFrom(fields)).toHaveLength(0);
  });
});

describe("application validation", () => {
  const valid = {
    email: "Elena@Example.com",
    accountType: "buyer",
    fullLegalName: "Elena Rostova",
    dateOfBirth: "1990-04-15",
    documentType: "us_drivers_license",
    documentNumber: "D9482710",
    addressLine: "742 Evergreen Terrace",
    city: "Los Angeles",
    stateCode: "CA",
    zipCode: "90012",
    agreementAccepted: true,
    agreementSignature: "Elena Rostova",
    termsAccepted: true,
    privacyAcknowledged: true,
  };

  it("accepts a complete application and lowercases email", () => {
    const parsed = aiOnboardingApplicationSchema.parse(valid);
    expect(parsed.email).toBe("elena@example.com");
  });

  it("rejects minors, bad ZIPs, and unsigned agreements", () => {
    const now = new Date();
    const minorDob = `${now.getUTCFullYear() - 10}-01-01`;
    expect(
      aiOnboardingApplicationSchema.safeParse({ ...valid, dateOfBirth: minorDob }).success,
    ).toBe(false);
    expect(aiOnboardingApplicationSchema.safeParse({ ...valid, zipCode: "9001" }).success).toBe(
      false,
    );
    expect(
      aiOnboardingApplicationSchema.safeParse({ ...valid, agreementAccepted: false }).success,
    ).toBe(false);
  });

  it("validates OTP format", () => {
    expect(firstTimeOtpSchema.safeParse({ email: "a@b.co", token: "123456" }).success).toBe(true);
    expect(firstTimeOtpSchema.safeParse({ email: "a@b.co", token: "12ab" }).success).toBe(false);
  });
});
