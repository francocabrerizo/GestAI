import type {
  AreaUnit,
  Currency,
  PropertyCategory,
  PropertyOperationType,
  PropertyStatus,
  Region,
} from "@/shared/db/types";

export const PROPERTY_CATEGORY_LABELS: Record<PropertyCategory, string> = {
  purchased: "Compradas",
  for_sale: "En venta",
  rented: "Alquiladas",
  for_rent: "En alquiler",
};

export const PROPERTY_OPERATION_LABELS: Record<PropertyOperationType, string> = {
  sale: "Venta / Compra",
  rent: "Alquiler",
};

export const PROPERTY_STATUS_LABELS: Record<PropertyStatus, string> = {
  available: "Disponible",
  reserved: "Reservada",
  rented: "Alquilada",
  sold: "Vendida",
  purchased: "Comprada",
  maintenance: "En mantenimiento",
  inactive: "Inactiva",
};

export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  apartment: "Departamento",
  house: "Casa",
  ph: "PH",
  commercial: "Local comercial",
  office: "Oficina",
  land: "Terreno / Lote",
  other: "Otro",
};

export function normalizePropertyCategory(
  value: string | null | undefined
): PropertyCategory {
  if (
    value === "purchased" ||
    value === "for_sale" ||
    value === "rented" ||
    value === "for_rent"
  ) {
    return value;
  }
  return "for_sale";
}

export function normalizePropertyStatus(value: string): PropertyStatus {
  if (
    value === "available" ||
    value === "reserved" ||
    value === "rented" ||
    value === "sold" ||
    value === "purchased" ||
    value === "maintenance" ||
    value === "inactive"
  ) {
    return value;
  }
  return "available";
}

export function normalizeAreaUnit(value: string): AreaUnit {
  return value === "sqft" ? "sqft" : "m2";
}

export function formatAreaWithConversion(
  area: number | null,
  unit: AreaUnit
): string | null {
  if (area === null || Number.isNaN(area)) return null;
  if (unit === "m2") {
    const sqft = Math.round(area * 10.7639);
    return `${area} m² (${sqft.toLocaleString("es-AR")} sqft)`;
  }
  const m2 = Math.round((area / 10.7639) * 10) / 10;
  return `${area.toLocaleString("en-US")} sqft (${m2} m²)`;
}

export interface PropertyMediaItem {
  id: string;
  storagePath: string;
  signedUrl: string | null;
  mediaType: "image" | "document" | "floorplan";
  mimeType: string;
  isCover: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface PropertyActiveLeaseInfo {
  contractId: string;
  status: string;
  monthlyRent: number;
  currency: Currency;
  startDate: string;
  endDate: string;
  tenantContactId: string;
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail: string | null;
}

export interface PropertyPaymentHistoryItem {
  id: string;
  entryType: string;
  status: string;
  amount: number;
  currency: Currency;
  periodMonth: string | null;
  dueDate: string | null;
  paidAt: string | null;
  description: string | null;
}

export interface PropertyListItem {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  propertyType: string;
  operationType: PropertyOperationType;
  status: PropertyStatus;
  category: PropertyCategory;
  addressLine: string | null;
  neighborhood: string | null;
  city: string | null;
  stateProvince: string | null;
  country: Region;
  price: number | null;
  expensesAmount: number | null;
  currency: Currency;
  rooms: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  totalArea: number | null;
  coveredArea: number | null;
  areaUnit: AreaUnit;
  ownerContactId: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  coverSignedUrl: string | null;
  mediaCount: number;
  activeLease: PropertyActiveLeaseInfo | null;
  createdAt: string;
}

export interface PropertyDetailData {
  media: PropertyMediaItem[];
  activeLease: PropertyActiveLeaseInfo | null;
  payments: PropertyPaymentHistoryItem[];
}

export interface PropertyFormOptions {
  agents: Array<{ userId: string; fullName: string }>;
  owners: Array<{ contactId: string; fullName: string; phone: string | null }>;
}
