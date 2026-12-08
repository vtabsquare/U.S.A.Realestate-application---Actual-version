import { z } from "zod";
import type { IdDocumentSide, IdDocumentType } from "@/types/database";

export const ID_DOCUMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: IdDocumentType;
  label: string;
  requiredSides: ReadonlyArray<{ side: IdDocumentSide; label: string }>;
  helper: string;
}> = [
  {
    value: "us_drivers_license",
    label: "US Driver's License",
    requiredSides: [
      { side: "front", label: "Front of Driver's License" },
      { side: "back", label: "Back of Driver's License" },
    ],
    helper: "Upload clear photos of both the front and back of your valid US Driver's License.",
  },
  {
    value: "us_state_id",
    label: "US State ID",
    requiredSides: [
      { side: "front", label: "Front of State ID" },
      { side: "back", label: "Back of State ID" },
    ],
    helper: "Upload clear photos of both the front and back of your US State-issued ID card.",
  },
  {
    value: "us_passport",
    label: "US Passport",
    requiredSides: [{ side: "identity_page", label: "Identity / Photo Page" }],
    helper: "Upload a clear photo of the full identity/photo page of your US Passport.",
  },
  {
    value: "us_passport_card",
    label: "US Passport Card",
    requiredSides: [
      { side: "front", label: "Front of Passport Card" },
      { side: "back", label: "Back of Passport Card" },
    ],
    helper: "Upload clear photos of both the front and back of your US Passport Card.",
  },
  {
    value: "permanent_resident_card",
    label: "Permanent Resident Card (Green Card / Form I-551)",
    requiredSides: [
      { side: "front", label: "Front of Green Card" },
      { side: "back", label: "Back of Green Card" },
    ],
    helper: "Upload clear photos of both the front and back of your Permanent Resident Card (Form I-551).",
  },
];

export const ALLOWED_ID_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_ID_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const identitySubmissionSchema = z.object({
  documentType: z.enum([
    "us_drivers_license",
    "us_state_id",
    "us_passport",
    "us_passport_card",
    "permanent_resident_card",
  ]),
  attestationConfirmed: z
    .boolean()
    .refine(Boolean, "Confirm that this document belongs to you and your details are accurate."),
});

export const adminReviewDecisionSchema = z
  .object({
    action: z.enum(["start_review", "approve", "request_resubmission", "reject", "escalate"]),
    reason: z.string().trim().max(1000, "Reason must be 1000 characters or fewer.").optional(),
    userInstructions: z
      .string()
      .trim()
      .max(1000, "Instructions must be 1000 characters or fewer.")
      .optional(),
    internalNotes: z.string().trim().max(2000, "Internal notes must be 2000 characters or fewer.").optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.action === "request_resubmission" ||
        data.action === "reject" ||
        data.action === "escalate") &&
      (!data.reason || data.reason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A clear reason (at least 5 characters) is required for this decision.",
      });
    }
    if (
      data.action === "request_resubmission" &&
      (!data.userInstructions || data.userInstructions.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["userInstructions"],
        message: "Provide user-facing instructions explaining what must be re-uploaded.",
      });
    }
  });

export const BUYER_PROPERTY_TYPES = [
  "Single-family home",
  "Multifamily",
  "Condo",
  "Townhouse",
  "Vacant land",
  "Commercial",
  "Industrial",
] as const;

export const BUYER_CONDITIONS = [
  "Move-in ready",
  "Minor repairs",
  "Renovation needed",
  "Distressed",
  "No preference",
] as const;

export const BUYER_BEDROOM_OPTIONS = ["Studio", "1", "2", "3", "4+", "No preference"] as const;
export const BUYER_BATHROOM_OPTIONS = ["1", "2", "3", "4+", "No preference"] as const;
export const BUYER_SIZE_OPTIONS = [
  "Under 1,000 sq ft",
  "1,000 - 1,800 sq ft",
  "1,800 - 2,800 sq ft",
  "2,800 - 4,500 sq ft",
  "4,500+ sq ft",
  "No preference",
] as const;

export const buyerQuestionnaireSchema = z
  .object({
    buyingAs: z.enum(["individual", "company"]),
    firstTimeBuyer: z.enum(["yes", "no"]),
    propertyTypes: z.array(z.string()).min(1, "Select at least one property type."),
    minBudgetUsd: z.number().min(0, "Minimum budget cannot be negative.").max(100000000),
    maxBudgetUsd: z.number().min(0, "Maximum budget cannot be negative.").max(100000000),
    acceptableConditions: z.array(z.string()).min(1, "Select at least one property condition."),
    bedroomsPreference: z.string().min(1, "Select a bedroom preference."),
    bathroomsPreference: z.string().min(1, "Select a bathroom preference."),
    sizePreference: z.string().min(1, "Select a property size preference."),
    purchaseMethod: z.enum(["cash", "financing", "both", "not_sure"]),
    fundsAvailable: z.enum(["yes", "no", "prefer_not_to_say"]),
    mortgagePreapproval: z.enum(["yes", "no", "not_applicable", "in_progress"]),
  })
  .refine((val) => val.minBudgetUsd <= val.maxBudgetUsd, {
    path: ["maxBudgetUsd"],
    message: "Minimum budget must not exceed maximum budget.",
  });

export const SELLER_BUSINESS_PROPERTY_TYPES = [
  "Residential",
  "Multifamily",
  "Land",
  "Commercial",
  "Industrial",
  "Other",
] as const;

export const SELLER_PORTFOLIO_PROPERTY_TYPES = [
  "Single-family residential",
  "Multifamily",
  "Condo",
  "Townhouse",
  "Vacant land",
  "Commercial",
  "Industrial",
  "Other",
] as const;

export const SELLER_COUNT_RANGES = [
  "1",
  "2-5",
  "6-10",
  "11-25",
  "26-50",
  "More than 50",
  "Not sure",
] as const;

export const SELLER_RELATIONSHIPS = [
  "Property owner",
  "Authorized representative of owner",
  "Real estate broker or agent",
  "Auction company representative",
  "Asset manager",
  "Other",
] as const;

export const sellerQuestionnaireSchema = z
  .object({
    registeringAs: z.enum(["individual", "company"]),
    fullName: z.string().trim().min(2, "Enter your full name.").max(100),
    companyName: z.string().trim().max(150).optional(),
    businessEmail: z.string().trim().email("Enter a valid business email address.").max(255),
    associatedWithAuctionCompany: z.enum(["yes", "no"]),
    propertyTypes: z.array(z.string()).min(1, "Select at least one property type you deal with."),
    operatingStates: z.array(z.string()).min(1, "Select at least one US state or region."),
    hasAvailableProperties: z.enum(["yes", "no", "planning"]),
    propertyCountRange: z.string().optional(),
    relationshipToProperties: z.string().optional(),
    portfolioPropertyTypes: z.array(z.string()),
    scheduledForAuction: z.enum(["yes", "no", "some", "not_yet"]).optional(),
    portfolioStates: z.array(z.string()),
    requestOnboardingContact: z.enum(["yes", "no"]),
  })
  .superRefine((data, ctx) => {
    if (data.registeringAs === "company" && (!data.companyName || data.companyName.trim().length < 2)) {
      ctx.addIssue({
        code: "custom",
        path: ["companyName"],
        message: "Enter your company name when registering as a company.",
      });
    }
    if (data.hasAvailableProperties === "yes") {
      if (!data.propertyCountRange) {
        ctx.addIssue({
          code: "custom",
          path: ["propertyCountRange"],
          message: "Select approximately how many properties you represent or manage.",
        });
      }
      if (!data.relationshipToProperties) {
        ctx.addIssue({
          code: "custom",
          path: ["relationshipToProperties"],
          message: "Select your relationship to these properties.",
        });
      }
      if (data.portfolioPropertyTypes.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["portfolioPropertyTypes"],
          message: "Select at least one available portfolio property type.",
        });
      }
      if (!data.scheduledForAuction) {
        ctx.addIssue({
          code: "custom",
          path: ["scheduledForAuction"],
          message: "Indicate whether any properties are currently scheduled for auction.",
        });
      }
      if (data.portfolioStates.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["portfolioStates"],
          message: "Select at least one US state where these properties are located.",
        });
      }
    }
  });

export const MIN_SEARCH_RADIUS_MILES = 5;
export const MAX_SEARCH_RADIUS_MILES = 500;
export const PRESET_RADII_MILES = [10, 25, 50, 100] as const;

export const locationQuestionnaireSchema = z.object({
  entryMode: z.enum(["gps", "manual"]),
  stateCode: z.string().trim().min(2, "Select a US state.").max(2),
  city: z.string().trim().min(2, "Enter a US city name.").max(100),
  zipCode: z
    .string()
    .trim()
    .regex(/^(\d{5})?$/, "Enter a valid 5-digit US ZIP code or leave blank.")
    .optional(),
  radiusMiles: z
    .number()
    .min(MIN_SEARCH_RADIUS_MILES, `Radius must be at least ${MIN_SEARCH_RADIUS_MILES} miles.`)
    .max(MAX_SEARCH_RADIUS_MILES, `Radius cannot exceed ${MAX_SEARCH_RADIUS_MILES} miles.`),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  locationConfirmed: z.boolean().refine(Boolean, "Confirm your preferred search location before saving."),
});
