import { describe, expect, it } from "vitest";

import { forgotPasswordSchema, resetPasswordSchema } from "@/lib/auth-form-schemas";
import {
  ID_DOCUMENT_TYPE_OPTIONS,
  adminReviewDecisionSchema,
  buyerQuestionnaireSchema,
  identitySubmissionSchema,
  locationQuestionnaireSchema,
  sellerQuestionnaireSchema,
} from "@/lib/marketplace-schemas";

describe("government ID verification schemas", () => {
  it("supports exactly the 5 accepted US document types with correct required sides", () => {
    expect(ID_DOCUMENT_TYPE_OPTIONS).toHaveLength(5);
    const byType = Object.fromEntries(ID_DOCUMENT_TYPE_OPTIONS.map((o) => [o.value, o.requiredSides.map((s) => s.side)]));
    expect(byType["us_drivers_license"]).toEqual(["front", "back"]);
    expect(byType["us_state_id"]).toEqual(["front", "back"]);
    expect(byType["us_passport"]).toEqual(["identity_page"]);
    expect(byType["us_passport_card"]).toEqual(["front", "back"]);
    expect(byType["permanent_resident_card"]).toEqual(["front", "back"]);
  });

  it("requires attestation confirmation for ID submission", () => {
    expect(
      identitySubmissionSchema.safeParse({
        documentType: "us_passport",
        attestationConfirmed: false,
      }).success,
    ).toBe(false);
    expect(
      identitySubmissionSchema.safeParse({
        documentType: "us_passport",
        attestationConfirmed: true,
      }).success,
    ).toBe(true);
  });

  it("requires reason for reject/escalate and instructions for resubmission", () => {
    expect(
      adminReviewDecisionSchema.safeParse({ action: "reject", reason: "" }).success,
    ).toBe(false);
    expect(
      adminReviewDecisionSchema.safeParse({
        action: "request_resubmission",
        reason: "Blurry photo",
        userInstructions: "",
      }).success,
    ).toBe(false);
    expect(
      adminReviewDecisionSchema.safeParse({
        action: "request_resubmission",
        reason: "Front image is cropped",
        userInstructions: "Re-upload the full uncropped front of your driver's license.",
      }).success,
    ).toBe(true);
    expect(adminReviewDecisionSchema.safeParse({ action: "approve" }).success).toBe(true);
  });
});

describe("buyer questionnaire schema", () => {
  const validBuyer = {
    buyingAs: "individual",
    firstTimeBuyer: "yes",
    propertyTypes: ["Single-family home", "Townhouse"],
    minBudgetUsd: 150000,
    maxBudgetUsd: 400000,
    acceptableConditions: ["Move-in ready", "Minor repairs"],
    bedroomsPreference: "3",
    bathroomsPreference: "2",
    sizePreference: "1,800 - 2,800 sq ft",
    purchaseMethod: "financing",
    fundsAvailable: "yes",
    mortgagePreapproval: "in_progress",
  };

  it("accepts valid buyer answers", () => {
    expect(buyerQuestionnaireSchema.safeParse(validBuyer).success).toBe(true);
  });

  it("rejects minimum budget greater than maximum budget", () => {
    const result = buyerQuestionnaireSchema.safeParse({
      ...validBuyer,
      minBudgetUsd: 500000,
      maxBudgetUsd: 300000,
    });
    expect(result.success).toBe(false);
  });
});

describe("seller questionnaire schema", () => {
  const baseSeller = {
    registeringAs: "individual",
    fullName: "Alex Morgan",
    businessEmail: "alex@morganassets.com",
    associatedWithAuctionCompany: "no",
    propertyTypes: ["Residential"],
    operatingStates: ["TX", "FL"],
    hasAvailableProperties: "no",
    portfolioPropertyTypes: [],
    portfolioStates: [],
    requestOnboardingContact: "yes",
  };

  it("does not require portfolio details when hasAvailableProperties is no", () => {
    expect(sellerQuestionnaireSchema.safeParse(baseSeller).success).toBe(true);
  });

  it("requires companyName when registering as company", () => {
    expect(
      sellerQuestionnaireSchema.safeParse({
        ...baseSeller,
        registeringAs: "company",
        companyName: "",
      }).success,
    ).toBe(false);
  });

  it("requires portfolio fields when hasAvailableProperties is yes", () => {
    expect(
      sellerQuestionnaireSchema.safeParse({
        ...baseSeller,
        hasAvailableProperties: "yes",
      }).success,
    ).toBe(false);

    expect(
      sellerQuestionnaireSchema.safeParse({
        ...baseSeller,
        hasAvailableProperties: "yes",
        propertyCountRange: "2-5",
        relationshipToProperties: "Property owner",
        portfolioPropertyTypes: ["Multifamily"],
        scheduledForAuction: "some",
        portfolioStates: ["TX"],
      }).success,
    ).toBe(true);
  });
});

describe("location and password recovery schemas", () => {
  it("validates US location radius bounds", () => {
    expect(
      locationQuestionnaireSchema.safeParse({
        entryMode: "manual",
        stateCode: "TX",
        city: "Austin",
        zipCode: "78704",
        radiusMiles: 25,
        latitude: 30.2672,
        longitude: -97.7431,
        locationConfirmed: true,
      }).success,
    ).toBe(true);

    expect(
      locationQuestionnaireSchema.safeParse({
        entryMode: "manual",
        stateCode: "TX",
        city: "Austin",
        radiusMiles: 900,
        latitude: null,
        longitude: null,
        locationConfirmed: true,
      }).success,
    ).toBe(false);
  });

  it("validates forgot/reset password schemas", () => {
    expect(forgotPasswordSchema.safeParse({ email: "user@example.com" }).success).toBe(true);
    expect(
      resetPasswordSchema.safeParse({
        password: "NewPassword123",
        confirmPassword: "DifferentPassword",
      }).success,
    ).toBe(false);
  });
});
