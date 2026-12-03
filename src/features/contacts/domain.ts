import type { ContactRole, Currency } from "@/shared/db/types";

export type ContactCategoryFilter =
  | "all"
  | "purchased"
  | "for_sale"
  | "rented"
  | "for_rent";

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

export const CONTACT_STATUS_LABELS: Record<string, string> = {
  active: "Activo",
  inactive: "Inactivo",
  archived: "Archivado",
};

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
  return valid.length > 0 ? valid : ["lead"];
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
  categoryTag: "none" | "purchased" | "for_sale" | "rented" | "for_rent";
  status: "active" | "inactive" | "archived";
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

export interface RecentContactMessage {
  conversationId: string;
  contactId: string;
  contactName: string;
  channel: string;
  aiMode: string;
  preview: string;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface ContactHistoryData {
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
