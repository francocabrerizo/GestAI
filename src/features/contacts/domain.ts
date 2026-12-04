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
