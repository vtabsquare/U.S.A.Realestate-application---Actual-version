import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import type { AccountType, SignedAgreementRecord } from "@/types/database";

export interface AgreementPdfInput {
  fullName: string;
  email: string;
  accountType: AccountType;
  /** Enrolled US state (2-letter code) selected at registration. */
  stateCode?: string | undefined;
  signedAt: string;
  referenceId?: string | undefined;
  buyerAgreement?: SignedAgreementRecord | undefined;
  sellerAgreement?: SignedAgreementRecord | undefined;
}

export interface GeneratedAgreementPdf {
  bytes: Uint8Array;
  base64: string;
  fileName: string;
}

/** Standard WinAnsi fonts in pdf-lib only support Latin-1 glyphs; normalize anything outside cleanly. */
function toPdfSafeText(value: string): string {
  return value
    .replaceAll("\u2014", "-")
    .replaceAll("\u2013", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function createAgreementPdfFileName(
  fullName: string,
  accountType: AccountType,
  signedAt: string,
): string {
  const safeName =
    fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "user";
  const datePart = signedAt.slice(0, 10) || "signed";
  return `OpenBid-Agreement-${safeName}-${accountType}-${datePart}.pdf`;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(",") ? (base64.split(",")[1] ?? "") : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function downloadPdfFromBase64(base64: string, fileName: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const bytes = base64ToUint8Array(base64);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = toPdfSafeText(text);
  const words = safe.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateSignedAgreementsPdfBytes(
  input: AgreementPdfInput,
): Promise<GeneratedAgreementPdf> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle("OpenBid Executed Auction Agreement(s)");
  pdfDoc.setSubject("Signed Buyer and/or Seller Registration Agreements");
  pdfDoc.setCreator("OpenBid Marketplace");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 46;
  const contentWidth = pageWidth - margin * 2;

  const brandPurple = rgb(0.357, 0.129, 0.714);
  const deepSlate = rgb(0.067, 0.094, 0.153);
  const mutedSlate = rgb(0.32, 0.37, 0.45);
  const borderGray = rgb(0.84, 0.87, 0.91);
  const softFill = rgb(0.97, 0.975, 0.99);
  const emerald = rgb(0.02, 0.47, 0.34);

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight;

  function drawHeaderBanner(targetPage: PDFPage) {
    targetPage.drawRectangle({
      x: 0,
      y: pageHeight - 86,
      width: pageWidth,
      height: 86,
      color: brandPurple,
    });
    targetPage.drawText("OPENBID MARKETPLACE", {
      x: margin,
      y: pageHeight - 36,
      size: 16,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    targetPage.drawText("EXECUTED REGISTRATION AUCTION AGREEMENT(S)", {
      x: margin,
      y: pageHeight - 58,
      size: 10.5,
      font: fontRegular,
      color: rgb(0.92, 0.9, 1),
    });
    cursorY = pageHeight - 108;
  }

  function ensureSpace(requiredHeight: number) {
    if (cursorY - requiredHeight < 56) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      drawHeaderBanner(page);
    }
  }

  drawHeaderBanner(page);

  // Party & execution summary box
  const enrolledState = input.stateCode?.trim().toUpperCase() || "";
  const metaBoxHeight = enrolledState ? 112 : 96;
  page.drawRectangle({
    x: margin,
    y: cursorY - metaBoxHeight,
    width: contentWidth,
    height: metaBoxHeight,
    color: softFill,
    borderColor: borderGray,
    borderWidth: 1,
  });

  const roleLabel =
    input.accountType === "both"
      ? "Buyer & Seller (Dual Role)"
      : input.accountType === "buyer"
        ? "Buyer"
        : "Seller";

  const metaRows: Array<[string, string]> = [
    ["Account Holder:", toPdfSafeText(input.fullName)],
    ["Email Address:", toPdfSafeText(input.email)],
    ["Account Type:", roleLabel],
    ...(enrolledState ? ([["Enrolled State:", toPdfSafeText(enrolledState)]] as Array<[string, string]>) : []),
    ["Executed At (UTC):", toPdfSafeText(input.signedAt)],
    ["Reference ID:", toPdfSafeText(input.referenceId || "Registration-Executed")],
  ];

  let metaY = cursorY - 20;
  for (const [label, val] of metaRows) {
    page.drawText(label, {
      x: margin + 14,
      y: metaY,
      size: 9.5,
      font: fontBold,
      color: mutedSlate,
    });
    page.drawText(val, {
      x: margin + 128,
      y: metaY,
      size: 9.5,
      font: fontRegular,
      color: deepSlate,
    });
    metaY -= 16;
  }

  cursorY -= metaBoxHeight + 22;

  async function renderAgreementSection(options: {
    badge: string;
    title: string;
    clauses: string[];
    acceptanceLine: string;
    record: SignedAgreementRecord;
  }) {
    const clauseWrapped = options.clauses.map((c) => wrapText(c, fontRegular, 9.5, contentWidth - 28));
    const acceptanceWrapped = wrapText(
      options.acceptanceLine,
      fontBold,
      9.2,
      contentWidth - 28,
    );

    const totalClausesLines = clauseWrapped.reduce((acc, lines) => acc + lines.length, 0);
    const neededHeight =
      52 + totalClausesLines * 13 + clauseWrapped.length * 8 + acceptanceWrapped.length * 13 + 94;

    ensureSpace(neededHeight);

    const boxTop = cursorY;
    const boxHeight = neededHeight;

    page.drawRectangle({
      x: margin,
      y: boxTop - boxHeight,
      width: contentWidth,
      height: boxHeight,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 1,
    });

    page.drawRectangle({
      x: margin,
      y: boxTop - 32,
      width: contentWidth,
      height: 32,
      color: softFill,
      borderColor: borderGray,
      borderWidth: 1,
    });

    page.drawText(toPdfSafeText(options.badge), {
      x: margin + 14,
      y: boxTop - 13,
      size: 7.5,
      font: fontBold,
      color: brandPurple,
    });
    page.drawText(toPdfSafeText(options.title), {
      x: margin + 14,
      y: boxTop - 25,
      size: 11,
      font: fontBold,
      color: deepSlate,
    });
    page.drawText("SIGNED", {
      x: margin + contentWidth - 54,
      y: boxTop - 21,
      size: 8.5,
      font: fontBold,
      color: emerald,
    });

    let y = boxTop - 48;
    for (const lines of clauseWrapped) {
      for (const line of lines) {
        page.drawText(line, {
          x: margin + 14,
          y,
          size: 9.5,
          font: fontRegular,
          color: deepSlate,
        });
        y -= 13;
      }
      y -= 6;
    }

    for (const line of acceptanceWrapped) {
      page.drawText(line, {
        x: margin + 14,
        y,
        size: 9.2,
        font: fontBold,
        color: emerald,
      });
      y -= 13;
    }

    y -= 6;
    page.drawRectangle({
      x: margin + 14,
      y: y - 58,
      width: contentWidth - 28,
      height: 58,
      color: softFill,
      borderColor: borderGray,
      borderWidth: 1,
    });

    page.drawText("ELECTRONIC SIGNATURE:", {
      x: margin + 24,
      y: y - 16,
      size: 8,
      font: fontBold,
      color: mutedSlate,
    });

    const sig = options.record.signature.trim();
    if (sig.startsWith("data:image/png;base64,")) {
      try {
        const pngBytes = base64ToUint8Array(sig);
        const embedded = await pdfDoc.embedPng(pngBytes);
        const dims = embedded.scaleToFit(190, 34);
        page.drawImage(embedded, {
          x: margin + 24,
          y: y - 52,
          width: dims.width,
          height: dims.height,
        });
      } catch {
        page.drawText("Drawn Electronic Signature On File", {
          x: margin + 24,
          y: y - 40,
          size: 13,
          font: fontItalic,
          color: deepSlate,
        });
      }
    } else {
      page.drawText(toPdfSafeText(sig), {
        x: margin + 24,
        y: y - 42,
        size: 16,
        font: fontItalic,
        color: deepSlate,
      });
    }

    page.drawText(`Timestamp: ${toPdfSafeText(options.record.signed_at)}`, {
      x: margin + contentWidth - 220,
      y: y - 34,
      size: 8,
      font: fontRegular,
      color: mutedSlate,
    });
    page.drawText(`Version: ${toPdfSafeText(options.record.version)}`, {
      x: margin + contentWidth - 220,
      y: y - 46,
      size: 8,
      font: fontRegular,
      color: mutedSlate,
    });

    cursorY = boxTop - boxHeight - 16;
  }

  if (input.buyerAgreement?.accepted) {
    await renderAgreementSection({
      badge: "BUYER AGREEMENT",
      title: "Binding Auction Purchase Commitment",
      clauses: [
        "1. Obligation to Buy Upon Winning: By participating in any property auction on OpenBid, Buyer agrees that placing a bid constitutes a binding legal offer. If Buyer's bid is declared the winning bid, Buyer is legally obligated to purchase and complete closing on the property under the auction terms and winning price.",
        "2. No Post-Win Withdrawal: Winning bidders may not retract, cancel, or walk away from a won auction except as expressly permitted by written seller contingency or verified title defect.",
      ],
      acceptanceLine:
        "[Accepted] Buyer explicitly agreed to buy any property they participate in bidding on and win.",
      record: input.buyerAgreement,
    });
  }

  if (input.sellerAgreement?.accepted) {
    await renderAgreementSection({
      badge: "SELLER AGREEMENT",
      title: "Binding Auction Sale & Exclusivity Commitment",
      clauses: [
        "1. Obligation to Sell to Winning Bidder: If a qualified buyer wins Seller's listed property through bidding on OpenBid (meeting any stated reserve), Seller is legally obligated to sell and convey the property to that winning buyer under the auction closing terms.",
        "2. Prohibition on Selling Apart: Seller agrees not to sell, transfer, negotiate side agreements, or accept outside/apart offers for the property while listed in an active auction or after a buyer has won the bid.",
      ],
      acceptanceLine:
        "[Accepted] Seller explicitly agreed to sell to the winning bidder and not sell the property apart.",
      record: input.sellerAgreement,
    });
  }

  // Footer note
  const pages = pdfDoc.getPages();
  for (let i = 0; i < pages.length; i += 1) {
    const p = pages[i];
    if (!p) continue;
    p.drawText(
      `OpenBid Marketplace Executed Agreement Packet  |  Page ${i + 1} of ${pages.length}`,
      {
        x: margin,
        y: 26,
        size: 8,
        font: fontRegular,
        color: mutedSlate,
      },
    );
  }

  const bytes = await pdfDoc.save();
  const base64 = uint8ArrayToBase64(bytes);
  const fileName = createAgreementPdfFileName(input.fullName, input.accountType, input.signedAt);
  return { bytes, base64, fileName };
}
