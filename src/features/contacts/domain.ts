import type { ContactRole, Currency } from "@/shared/db/types";

export type ContactCategoryFilter =
  | "all"
  | "purchased"
  | "for_sale"
  | "rented"
  | "for_rent";

export type ContactCategoryTag =
  | "none"
  | "purchased"
  | "for_sale"
  | "rented"
  | "for_rent";

export type ContactStatus = "active" | "inactive" | "archived";

export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  lead: "Lead",
  tenant: "Inquilino",
  owner: "Propietario",
  buyer: "Comprador",
  provider: "Proveedor",
  other: "Otro",
};

/**
 * Colores semánticos sobrios y accesibles (AA en Dark y Light Mode) por rol de contacto.
 */
export const CONTACT_ROLE_BADGE_CLASSES: Record<ContactRole, string> = {
  owner:
    "border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/14 dark:text-emerald-300",
  tenant:
    "border border-amber-500/30 bg-amber-500/12 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/14 dark:text-amber-300",
  lead:
    "border border-sky-500/30 bg-sky-500/12 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/14 dark:text-sky-300",
  buyer:
    "border border-violet-500/30 bg-violet-500/12 text-violet-700 dark:border-violet-400/25 dark:bg-violet-400/14 dark:text-violet-300",
  provider:
    "border border-slate-400/35 bg-slate-500/10 text-slate-700 dark:border-slate-400/25 dark:bg-slate-400/14 dark:text-slate-300",
  other:
    "border border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-zinc-300",
};

export const CONTACT_CATEGORY_LABELS: Record<ContactCategoryFilter, string> = {
  all: "Todos",
  purchased: "Compradas",
  for_sale: "En venta",
  rented: "Alquiladas",
  for_rent: "En alquiler",
};

export const CONTACT_CATEGORY_TAG_LABELS: Record<ContactCategoryTag, string> = {
  none: "General",
  for_rent: "En alquiler",
  rented: "Alquiladas",
  for_sale: "En venta",
  purchased: "Compradas",
};

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  active: "Activo",
  inactive: "Inactivo",
  archived: "Archivado",
};

export function formatSelectedRolesCount(count: number): string {
  if (count === 0) return "Elige al menos 1";
  return count === 1 ? "1 seleccionado" : `${count} seleccionados`;
}

export function getContactInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function normalizeContactRoles(roles: string[] | null): ContactRole[] {
  const valid = (roles ?? []).filter(
    (r): r is ContactRole =>
      r === "lead" ||
      r === "tenant" ||
      r === "owner" ||
      r === "buyer" ||
      r === "provider" ||
      r === "other"
  );
  return valid.length > 0 ? Array.from(new Set(valid)) : ["lead"];
}

export function computeAgeFromBirthDate(
  birthDate: string | null | undefined
): number | null {
  if (!birthDate) return null;
  const parsed = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && today.getDate() < parsed.getDate())
  ) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

export interface ContactPaymentSnapshot {
  amount: number;
  currency: Currency;
  date: string;
  status: string;
}

export interface ContactListItem {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  whatsappId: string | null;
  instagramHandle: string | null;
  nationalId: string | null;
  birthDate: string | null;
  age: number | null;
  avatarSignedUrl: string | null;
  contactRoles: ContactRole[];
  categoryTag: ContactCategoryTag;
  status: ContactStatus;
  sourceChannel: string;
  assignedTo: string | null;
  assignedAgentName: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  currency: Currency;
  tags: string[];
  notes: string | null;
  lastPaidPayment: ContactPaymentSnapshot | null;
  nextDuePayment: ContactPaymentSnapshot | null;
  conversationId: string | null;
  /** Direcciones/títulos de propiedades donde figura como propietario o inquilino activo (búsqueda directa). */
  linkedPropertyAddresses: string[];
  createdAt: string;
}

export interface ContactLinkedProperty {
  id: string;
  title: string;
  category: string;
  status: string;
  addressLine: string | null;
  neighborhood: string | null;
  relation: "owner" | "tenant";
}

export interface ContactHistoryData {
  properties: ContactLinkedProperty[];
  payments: Array<{
    id: string;
    entryType: string;
    status: string;
    amount: number;
    currency: Currency;
    date: string | null;
    description: string | null;
  }>;
  deals: Array<{
    id: string;
    title: string;
    stage: string;
    status: string;
    createdAt: string;
  }>;
  contracts: Array<{
    id: string;
    propertyId: string;
    propertyTitle: string | null;
    relation: "tenant" | "owner";
    status: string;
    monthlyRent: number;
    currency: Currency;
    startDate: string;
    endDate: string;
  }>;
  events: Array<{
    id: string;
    title: string;
    eventType: string;
    startAt: string;
    status: string;
  }>;
}
