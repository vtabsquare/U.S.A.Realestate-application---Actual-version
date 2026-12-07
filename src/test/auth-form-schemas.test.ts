import { describe, expect, it } from "vitest";

import { loginSchema, registrationSchema } from "@/lib/auth-form-schemas";

const validRegistration = {
  fullName: "Jordan Taylor",
  email: "jordan@example.com",
  password: "SecurePass123",
  confirmPassword: "SecurePass123",
  accountType: "buyer",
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

describe("login form validation", () => {
  it("requires a valid email and a non-empty password", () => {
    expect(loginSchema.safeParse({ email: "jordan@example.com", password: "anything" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "invalid", password: "" }).success).toBe(false);
  });
});