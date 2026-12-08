/**
 * Sanitizadores defensivos de URLs y enlaces dinámicos en UI para impedir
 * inyección de esquemas peligrosos (`javascript:`, `data:`, `vbscript:`) o
 * manipulación de ruta en enlaces externos.
 */

export function sanitizeTelHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/[^0-9+*#()\-.\s]/g, "");
  const digits = cleaned.replace(/[^\d]/g, "");
  if (digits.length < 3) return null;
  return `tel:${cleaned.replace(/\s+/g, "")}`;
}

export function sanitizeMailtoHref(
  email: string | null | undefined
): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  if (!/^[^\s@<>"]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(trimmed)) {
    return null;
  }
  return `mailto:${trimmed}`;
}

export function sanitizeInstagramHref(
  handle: string | null | undefined
): { username: string; href: string } | null {
  if (!handle) return null;
  const trimmed = handle.trim();
  if (trimmed.includes("..") || trimmed.includes("\\")) {
    return null;
  }

  const cleaned = trimmed
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/\/.*$/, "")
    .trim();

  // Instagram solo admite letras, números, puntos (no consecutivos ni al inicio/fin) y guiones bajos (máx. 30 caracteres)
  if (
    !/^[a-zA-Z0-9._]{1,30}$/.test(cleaned) ||
    cleaned.startsWith(".") ||
    cleaned.endsWith(".") ||
    cleaned.includes("..")
  ) {
    return null;
  }

  return {
    username: cleaned,
    href: `https://instagram.com/${encodeURIComponent(cleaned)}`,
  };
}

export function sanitizeExternalHttpUrl(
  rawUrl: string | null | undefined
): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
