import type { Currency, Region } from "@/shared/db/types";

export const OWNER_ROLE_NAME = "Propietario";
export const OWNER_ROLE_DESCRIPTION =
  "Rol fundador de la organización con acceso completo a todos los módulos.";

export function deriveDefaultCurrency(region: Region): Currency {
  return region === "US" ? "USD" : "ARS";
}

export function slugifyOrganizationName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return base || "inmobiliaria";
}

export function buildUniqueOrganizationSlug(name: string): string {
  const base = slugifyOrganizationName(name);
  const suffix = crypto.randomUUID().slice(0, 6);
  return `${base}-${suffix}`;
}

export function sanitizeNextPath(nextPath?: string | null): string {
  if (!nextPath) return "/";
  if (!nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }
  if (nextPath.startsWith("/login") || nextPath.startsWith("/register")) {
    return "/";
  }
  return nextPath;
}
