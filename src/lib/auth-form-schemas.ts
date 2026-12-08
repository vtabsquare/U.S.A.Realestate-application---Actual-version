import { z } from "zod";

import { US_STATES } from "@/lib/us-states";

export const US_STATE_CODES: readonly string[] = US_STATES.map((state) => state.code);

/** New registrations are single-role. Legacy "both" rows remain supported elsewhere. */
export const REGISTRATION_ACCOUNT_TYPES = ["buyer", "seller"] as const;
export type RegistrationAccountType = (typeof REGISTRATION_ACCOUNT_TYPES)[number];

export const SEPARATE_ROLE_ACCOUNT_MESSAGE =
  "Please register as either Buyer or Seller. Use a separate email address to create an account for the other role.";

export function normalizeUsStateCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return US_STATE_CODES.includes(code) ? code : null;
}

export const stateCodeSchema = z
  .string({ error: "Select the US state you are enrolling in." })
  .trim()
  .toUpperCase()
  .refine((value) => US_STATE_CODES.includes(value), "Select the US state you are enrolling in.");

const registrationBaseShape = {
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full legal name.")
    .max(100, "Name must be 100 characters or fewer."),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(255, "Email must be 255 characters or fewer."),
  password: z
    .string()
    .min(8, "Use at least 8 characters for your password.")
    .max(128, "Password must be 128 characters or fewer."),
  confirmPassword: z.string(),
  accountType: z.enum(REGISTRATION_ACCOUNT_TYPES, { error: "Choose Buyer or Seller." }),
  stateCode: stateCodeSchema,
  termsAccepted: z.boolean().refine(Boolean, "Accept the Terms and Conditions to continue."),
  privacyAcknowledged: z.boolean().refine(Boolean, "Acknowledge the Privacy Policy to continue."),
};

/** Step 1 of /register (account details, no agreement fields). */
export const registrationSchema = z
  .object(registrationBaseShape)
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const registrationWithAgreementsSchema = z
  .object({
    ...registrationBaseShape,
    buyerAgreementAccepted: z.boolean().default(false),
    buyerSignature: z.string().trim().max(120000, "Signature payload is too large.").default(""),
    sellerAgreementAccepted: z.boolean().default(false),
    sellerSignature: z.string().trim().max(120000, "Signature payload is too large.").default(""),
  })
  .superRefine((value, ctx) => {
    if (value.password !== value.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }

    const requiresBuyer = value.accountType === "buyer";
    const requiresSeller = value.accountType === "seller";

    if (requiresBuyer) {
      if (!value.buyerAgreementAccepted) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["buyerAgreementAccepted"],
          message:
            "Accept the Binding Buyer Auction Agreement committing to buy any property you win.",
        });
      }
      if (value.buyerSignature.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["buyerSignature"],
          message: "Sign the Binding Buyer Auction Agreement before registering.",
        });
      }
    }

    if (requiresSeller) {
      if (!value.sellerAgreementAccepted) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sellerAgreementAccepted"],
          message:
            "Accept the Binding Seller Exclusivity & Sale Agreement committing to sell to the winning bidder and not sell apart.",
        });
      }
      if (value.sellerSignature.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sellerSignature"],
          message: "Sign the Binding Seller Exclusivity & Sale Agreement before registering.",
        });
      }
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(255, "Email must be 255 characters or fewer."),
  password: z.string().min(1, "Enter your password.").max(128, "Password must be 128 characters or fewer."),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(255, "Email must be 255 characters or fewer."),
});

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Use at least 8 characters for your password.")
      .max(128, "Password must be 128 characters or fewer."),
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });