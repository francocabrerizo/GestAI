import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { Currency } from "@/shared/db/types";
import { formatMoney } from "@/shared/lib/format";

export interface SettlementPdfInput {
  organizationName: string;
  propertyTitle: string;
  propertyAddress?: string | null;
  ownerName: string;
  tenantName: string;
  periodMonth: string; // YYYY-MM
  currency: Currency;
  grossRent: number;
  commissionPct: number;
  commissionAmount: number;
  deductionsAmount: number;
  deductionsNote?: string | null;
  netOwnerAmount: number;
  generatedAtIso: string;
}

/**
 * Normaliza caracteres fuera del rango WinAnsi (StandardFonts de pdf-lib)
 * para evitar errores en nombres con símbolos especiales.
 */
function safePdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

/**
 * Genera un PDF liviano y profesional de Liquidación Mensual al Propietario
 * usando `pdf-lib` puro en servidor (cero Chromium/Puppeteer -> contenedor VPS mínimo).
 */
export async function buildSettlementPdfBytes(
  input: SettlementPdfInput
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const emerald = rgb(0.06, 0.72, 0.51);
  const darkText = rgb(0.08, 0.09, 0.1);
  const mutedText = rgb(0.38, 0.42, 0.46);
  const borderGray = rgb(0.86, 0.88, 0.9);
  const surfaceBg = rgb(0.96, 0.98, 0.97);

  // Header bar
  page.drawRectangle({
    x: 0,
    y: height - 96,
    width,
    height: 96,
    color: rgb(0.04, 0.05, 0.05),
  });

  page.drawText(safePdfText(input.organizationName.toUpperCase()), {
    x: 48,
    y: height - 42,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText("LIQUIDACION MENSUAL AL PROPIETARIO", {
    x: 48,
    y: height - 64,
    size: 10,
    font: fontBold,
    color: emerald,
  });

  page.drawText(safePdfText(`Periodo: ${input.periodMonth}`), {
    x: width - 170,
    y: height - 52,
    size: 11,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  // Property & parties block
  let y = height - 134;
  page.drawRectangle({
    x: 48,
    y: y - 78,
    width: width - 96,
    height: 86,
    color: surfaceBg,
    borderColor: borderGray,
    borderWidth: 1,
  });

  page.drawText("DATOS DEL CONTRATO", {
    x: 64,
    y: y - 10,
    size: 8.5,
    font: fontBold,
    color: emerald,
  });

  page.drawText(safePdfText(`Propiedad: ${input.propertyTitle}`), {
    x: 64,
    y: y - 28,
    size: 10.5,
    font: fontBold,
    color: darkText,
  });

  if (input.propertyAddress) {
    page.drawText(safePdfText(`Direccion: ${input.propertyAddress}`), {
      x: 64,
      y: y - 44,
      size: 9.5,
      font: fontRegular,
      color: mutedText,
    });
  }

  page.drawText(safePdfText(`Propietario: ${input.ownerName}`), {
    x: 64,
    y: y - 62,
    size: 9.5,
    font: fontRegular,
    color: darkText,
  });

  page.drawText(safePdfText(`Inquilino: ${input.tenantName}`), {
    x: width / 2 + 12,
    y: y - 62,
    size: 9.5,
    font: fontRegular,
    color: darkText,
  });

  // Financial Breakdown
  y -= 118;
  page.drawText("DETALLE DE LIQUIDACION", {
    x: 48,
    y,
    size: 10,
    font: fontBold,
    color: darkText,
  });

  y -= 14;
  page.drawLine({
    start: { x: 48, y },
    end: { x: width - 48, y },
    thickness: 1,
    color: borderGray,
  });

  const rows: Array<{ label: string; value: string; bold?: boolean }> = [
    {
      label: `Alquiler mensual cobrado (${input.periodMonth})`,
      value: formatMoney(input.grossRent, input.currency),
    },
    {
      label: `(-) Comision inmobiliaria (${input.commissionPct}%)`,
      value: `- ${formatMoney(input.commissionAmount, input.currency)}`,
    },
    {
      label: input.deductionsNote
        ? `(-) Gastos / Deducciones (${input.deductionsNote})`
        : "(-) Gastos de mantenimiento / deducciones",
      value: `- ${formatMoney(input.deductionsAmount, input.currency)}`,
    },
  ];

  for (const row of rows) {
    y -= 28;
    page.drawText(safePdfText(row.label), {
      x: 48,
      y,
      size: 10.5,
      font: row.bold ? fontBold : fontRegular,
      color: darkText,
    });
    page.drawText(safePdfText(row.value), {
      x: width - 190,
      y,
      size: 10.5,
      font: fontBold,
      color: darkText,
    });
  }

  // Net Total Box
  y -= 48;
  page.drawRectangle({
    x: 48,
    y: y - 14,
    width: width - 96,
    height: 44,
    color: rgb(0.92, 0.99, 0.96),
    borderColor: emerald,
    borderWidth: 1.2,
  });

  page.drawText("NETO A LIQUIDAR AL PROPIETARIO", {
    x: 64,
    y: y + 4,
    size: 11,
    font: fontBold,
    color: darkText,
  });

  page.drawText(safePdfText(formatMoney(input.netOwnerAmount, input.currency)), {
    x: width - 190,
    y: y + 4,
    size: 13,
    font: fontBold,
    color: rgb(0.02, 0.48, 0.34),
  });

  // Footer
  page.drawText(
    safePdfText(
      `Documento interno generado por GestAI el ${input.generatedAtIso.slice(0, 10)}. No sustituye comprobante fiscal.`
    ),
    {
      x: 48,
      y: 48,
      size: 8.5,
      font: fontRegular,
      color: mutedText,
    }
  );

  return pdfDoc.save();
}
