import { describe, expect, it } from "vitest";

import { loginSchema, normalizeUsStateCode, registrationSchema } from "@/lib/auth-form-schemas";

const validRegistration = {
  fullName: "Jordan Taylor",
  email: "jordan@example.com",
  password: "SecurePass123",
  confirmPassword: "SecurePass123",
  accountType: "buyer",
  stateCode: "TX",
  termsAccepted: true,
  privacyAcknowledged: true,
};

describe("registration form validation", () => {
  it("accepts a complete buyer registration", () => {
    expect(registrationSchema.safeParse(validRegistration).success).toBe(true);
  });

  it("rejects mismatched passwords and missing policy acknowledgements", () => {
    const result = registrationSchema.safeParse({
      ...validRegistration,
      confirmPassword: "a-different-password",
      termsAccepted: false,
      privacyAcknowledged: false,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((issue) => issue.message);
      expect(messages).toContain("Passwords do not match.");
      expect(messages).toContain("Accept the Terms and Conditions to continue.");
      expect(messages).toContain("Acknowledge the Privacy Policy to continue.");
    }
  });

  it("rejects invalid email, too-short password, and unknown account types", () => {
    const result = registrationSchema.safeParse({
      ...validRegistration,
      email: "not-an-email",
      password: "short",
      confirmPassword: "short",
      accountType: "admin",
    });

    expect(result.success).toBe(false);
  });
});

describe("registration role and US state enrollment", () => {
  it("accepts Seller registrations", () => {
    expect(registrationSchema.safeParse({ ...validRegistration, accountType: "seller" }).success).toBe(
      true,
    );
  });

  it("rejects the removed \"both\" role", () => {
    const result = registrationSchema.safeParse({ ...validRegistration, accountType: "both" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain("Choose Buyer or Seller.");
    }
  });

  it("requires a valid US state code and normalizes case", () => {
    const missing = registrationSchema.safeParse({ ...validRegistration, stateCode: "" });
    expect(missing.success).toBe(false);

    const invalid = registrationSchema.safeParse({ ...validRegistration, stateCode: "ZZ" });
    expect(invalid.success).toBe(false);

    const lower = registrationSchema.safeParse({ ...validRegistration, stateCode: "ca" });
    expect(lower.success).toBe(true);
    if (lower.success) expect(lower.data.stateCode).toBe("CA");

    expect(registrationSchema.safeParse({ ...validRegistration, stateCode: "DC" }).success).toBe(
      true,
    );
  });

  it("normalizeUsStateCode returns a clean code or null", () => {
    expect(normalizeUsStateCode(" tx ")).toBe("TX");
    expect(normalizeUsStateCode("XX")).toBeNull();
    expect(normalizeUsStateCode(undefined)).toBeNull();
  });
});

describe("login form validation", () => {
  it("requires a valid email and a non-empty password", () => {
    expect(loginSchema.safeParse({ email: "jordan@example.com", password: "anything" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "invalid", password: "" }).success).toBe(false);
  });
});