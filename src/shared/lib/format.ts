export type RegionCode = "AR" | "US";
export type CurrencyCode = "USD" | "ARS";

export function formatMoney(
  amount: number,
  currency: CurrencyCode = "USD"
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const hasCents = Math.abs(safeAmount % 1) > 0.001;
  const locale = currency === "ARS" ? "es-AR" : "en-US";
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(safeAmount);

  return currency === "ARS" ? `ARS $${formatted}` : `$${formatted}`;
}

export function formatCompactMoney(
  amount: number,
  currency: CurrencyCode = "USD"
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const locale = currency === "ARS" ? "es-AR" : "en-US";
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(safeAmount);

  return currency === "ARS" ? `ARS $${formatted}` : `$${formatted}`;
}

export function getTodayIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatSpanishLongDate(date: Date = new Date()): string {
  const formatted = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);

  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatTimeShort(timeValue: string | null | undefined): string {
  if (!timeValue) return "Sin hora";
  // Supports "HH:MM:SS" or "HH:MM"
  const parts = timeValue.split(":");
  if (parts.length < 2) return timeValue;
  return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
}

export function formatDateTimeEs(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return new Intl.DateTimeFormat("es-AR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
