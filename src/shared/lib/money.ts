import type { Currency } from "@/shared/db/types";

/** Límite máximo exacto de columnas `NUMERIC(14,2)` en PostgreSQL. */
export const MAX_MONEY_AMOUNT = 999_999_999_999.99;

/**
 * Parser robusto de montos en formato LATAM/Argentina y Estados Unidos,
 * además de atajos conversacionales de WhatsApp ("850 mil", "1,5 millones"):
 * - "900.000" -> 900000
 * - "175.500" -> 175500
 * - "1.250.000,50" -> 1250000.5
 * - "900,000" -> 900000
 * - "1,250,000.50" -> 1250000.5
 * - "540000" -> 540000
 * - "175.50" -> 175.5
 * - "850 mil" / "850k" -> 850000
 */
export function parseLocalizedMoneyInput(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0 || raw > MAX_MONEY_AMOUNT) return null;
    return Math.round(raw * 100) / 100;
  }

  let text = String(raw).trim();
  if (!text) return null;

  // Rechazar negativos explícitos
  if (/^\s*-/.test(text)) return null;

  // Quitar prefijos/símbolos monetarios frecuentes
  text = text
    .replace(/\b(ARS|USD|US\$|U\$S|PESOS|DOLARES|DÓLARES)\b/gi, "")
    .replace(/US\$|U\$S|\$|€/gi, "")
    .trim();

  if (!text) return null;

  // Detectar multiplicadores conversacionales ("850 mil", "850k", "1,5 millones", "1.5M")
  let multiplier = 1;
  const shorthandMatch = text.match(
    /^([0-9.,\s]+)\s*(mil|k|millones|millón|millon|m)$/i
  );
  if (shorthandMatch) {
    text = shorthandMatch[1].trim();
    const unit = shorthandMatch[2].toLowerCase();
    if (unit === "mil" || unit === "k") {
      multiplier = 1_000;
    } else {
      multiplier = 1_000_000;
    }
  }

  // Limpiar espacios internos entre dígitos (ej. "900 000")
  const compact = text.replace(/\s+/g, "");
  if (!/^[0-9]+(?:[.,][0-9]+)*$/.test(compact)) {
    return null;
  }

  const hasDot = compact.includes(".");
  const hasComma = compact.includes(",");
  let normalizedNumberStr = compact;

  if (hasDot && hasComma) {
    // El último separador es decimal; el anterior es separador de miles
    const lastDot = compact.lastIndexOf(".");
    const lastComma = compact.lastIndexOf(",");
    if (lastComma > lastDot) {
      // Ej. "1.250.000,50"
      normalizedNumberStr = compact.replace(/\./g, "").replace(",", ".");
    } else {
      // Ej. "1,250,000.50"
      normalizedNumberStr = compact.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = compact.split(".");
    if (parts.length > 2) {
      // Múltiples puntos -> separador de miles ("1.250.000")
      const allThousands = parts.slice(1).every((seg) => seg.length === 3);
      if (!allThousands) return null;
      normalizedNumberStr = parts.join("");
    } else {
      const [intPart, fracPart] = parts;
      // Si hay multiplicador ("1.5 millones" / "175.5 mil"), un único punto es decimal
      // salvo que sea exactamente 3 dígitos y > 0 sin multiplicador ("900.000", "175.500")
      if (
        multiplier === 1 &&
        fracPart.length === 3 &&
        intPart.length >= 1 &&
        !/^0+$/.test(intPart)
      ) {
        normalizedNumberStr = `${intPart}${fracPart}`;
      } else {
        normalizedNumberStr = `${intPart}.${fracPart}`;
      }
    }
  } else if (hasComma) {
    const parts = compact.split(",");
    if (parts.length > 2) {
      // Múltiples comas -> separador de miles ("1,250,000")
      const allThousands = parts.slice(1).every((seg) => seg.length === 3);
      if (!allThousands) return null;
      normalizedNumberStr = parts.join("");
    } else {
      const [intPart, fracPart] = parts;
      if (
        multiplier === 1 &&
        fracPart.length === 3 &&
        intPart.length >= 1 &&
        !/^0+$/.test(intPart)
      ) {
        normalizedNumberStr = `${intPart}${fracPart}`;
      } else {
        normalizedNumberStr = `${intPart}.${fracPart}`;
      }
    }
  }

  const parsed = Number(normalizedNumberStr) * multiplier;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_MONEY_AMOUNT) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

/**
 * Formatea un valor numérico guardado para editarlo cómodamente en un input de texto
 * según la moneda elegida (ej. 900000 ARS -> "900.000", 185000 USD -> "185,000").
 */
export function formatLocalizedMoneyInput(
  amount: number | null | undefined,
  currency: Currency
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "";
  }
  const hasCents = Math.abs(amount % 1) > 0.001;
  const locale = currency === "ARS" ? "es-AR" : "en-US";
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(amount);
}
