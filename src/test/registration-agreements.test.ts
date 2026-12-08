import { describe, expect, it } from "vitest";

import { generateSignedAgreementsPdfBytes } from "@/lib/agreement-pdf";
import { registrationWithAgreementsSchema } from "@/lib/auth-form-schemas";

const basePayload = {
  fullName: "Alex Rivera",
  email: "alex@example.com",
  password: "Password123!",
  confirmPassword: "Password123!",
  stateCode: "FL",
  termsAccepted: true,
  privacyAcknowledged: true,
};

describe("registrationWithAgreementsSchema", () => {
  it("accepts buyer registration only when Buyer agreement is checked and signed", () => {
    const valid = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "buyer",
      buyerAgreementAccepted: true,
      buyerSignature: "Alex Rivera",
      sellerAgreementAccepted: false,
      sellerSignature: "",
    });
    expect(valid.success).toBe(true);

    const missingAcceptance = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "buyer",
      buyerAgreementAccepted: false,
      buyerSignature: "Alex Rivera",
      sellerAgreementAccepted: false,
      sellerSignature: "",
    });
    expect(missingAcceptance.success).toBe(false);

    const missingSignature = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "buyer",
      buyerAgreementAccepted: true,
      buyerSignature: " ",
      sellerAgreementAccepted: false,
      sellerSignature: "",
    });
    expect(missingSignature.success).toBe(false);
  });

  it("accepts seller registration only when Seller agreement is checked and signed", () => {
    const valid = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "seller",
      buyerAgreementAccepted: false,
      buyerSignature: "",
      sellerAgreementAccepted: true,
      sellerSignature: "Alex Rivera",
    });
    expect(valid.success).toBe(true);

    const missingSellerConsent = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "seller",
      buyerAgreementAccepted: true,
      buyerSignature: "Alex Rivera",
      sellerAgreementAccepted: false,
      sellerSignature: "",
    });
    expect(missingSellerConsent.success).toBe(false);
  });

  it("rejects the removed \"both\" role even when both agreements are signed", () => {
    const bothRole = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      accountType: "both",
      buyerAgreementAccepted: true,
      buyerSignature: "Alex Rivera",
      sellerAgreementAccepted: true,
      sellerSignature: "Alex Rivera",
    });
    expect(bothRole.success).toBe(false);
  });

  it("requires a valid enrolled US state", () => {
    const missingState = registrationWithAgreementsSchema.safeParse({
      ...basePayload,
      stateCode: "",
      accountType: "buyer",
      buyerAgreementAccepted: true,
      buyerSignature: "Alex Rivera",
    });
    expect(missingState.success).toBe(false);
  });
});

describe("generateSignedAgreementsPdfBytes", () => {
  it("generates a valid PDF document with expected filename and base64 payload for buyer and seller", async () => {
    const signedAt = "2026-12-07T18:59:41.000Z";
    const pdf = await generateSignedAgreementsPdfBytes({
      fullName: "Keerthna Palanisamy",
      email: "keerthna@example.com",
      accountType: "both",
      signedAt,
      referenceId: "user-12345",
      buyerAgreement: {
        accepted: true,
        signature: "Keerthna Palanisamy",
        signed_at: signedAt,
        version: "2026-v1",
        summary: "Buyer commits to purchase if won.",
      },
      sellerAgreement: {
        accepted: true,
        signature: "Keerthna Palanisamy",
        signed_at: signedAt,
        version: "2026-v1",
        summary: "Seller commits to sell to winning bidder and not sell apart.",
      },
    });

    expect(pdf.fileName).toBe("OpenBid-Agreement-keerthna-palanisamy-both-2026-12-07.pdf");
    expect(pdf.bytes.length).toBeGreaterThan(500);
    // PDF files start with "%PDF-"
    const header = String.fromCharCode(...pdf.bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
    expect(pdf.base64.length).toBeGreaterThan(500);
  });

  it("generates a single-role buyer PDF that includes the enrolled state", async () => {
    const signedAt = "2026-12-08T10:00:00.000Z";
    const pdf = await generateSignedAgreementsPdfBytes({
      fullName: "Alex Rivera",
      email: "alex@example.com",
      accountType: "buyer",
      stateCode: "FL",
      signedAt,
      buyerAgreement: {
        accepted: true,
        signature: "Alex Rivera",
        signed_at: signedAt,
        version: "2026-v1",
        summary: "Buyer commits to purchase if won.",
      },
    });

    expect(pdf.fileName).toBe("OpenBid-Agreement-alex-rivera-buyer-2026-12-08.pdf");
    expect(String.fromCharCode(...pdf.bytes.slice(0, 5))).toBe("%PDF-");
  });
});
