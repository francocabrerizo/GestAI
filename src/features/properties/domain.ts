import type {
  AreaUnit,
  Currency,
  PropertyCategory,
  PropertyOperationType,
  PropertyStatus,
  Region,
} from "@/shared/db/types";

export type PropertyTypeValue =
  | "apartment"
  | "house"
  | "ph"
  | "commercial"
  | "office"
  | "land"
  | "other";

export type PropertyOperationIntent = "rent" | "sale" | "purchased";

export const PROPERTY_CATEGORY_LABELS: Record<PropertyCategory, string> = {
  purchased: "Compradas",
  for_sale: "En venta",
  rented: "Alquiladas",
  for_rent: "En alquiler",
};

export const PROPERTY_OPERATION_LABELS: Record<PropertyOperationType, string> = {
  sale: "Venta",
  rent: "Alquiler",
};

export const PROPERTY_OPERATION_INTENT_LABELS: Record<
  PropertyOperationIntent,
  string
> = {
  rent: "Alquiler",
  sale: "Venta",
  purchased: "Comprada",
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

export const PROPERTY_TYPE_LABELS: Record<PropertyTypeValue, string> = {
  apartment: "Departamento",
  house: "Casa",
  ph: "PH",
  commercial: "Local",
  office: "Oficina",
  land: "Terreno",
  other: "Otro",
};

export const VALID_STATUSES_BY_OPERATION: Record<
  PropertyOperationType,
  PropertyStatus[]
> = {
  sale: ["available", "reserved", "sold", "purchased", "maintenance", "inactive"],
  rent: ["available", "reserved", "rented", "maintenance", "inactive"],
};

export const PROPERTY_AUDIT_ACTION_LABELS: Record<string, string> = {
  "property.created": "Propiedad agregada a la cartera",
  "property.updated": "Ficha actualizada",
  "property.status_changed": "Cambio de estado",
  "property.agent_assigned": "Cambio de responsable",
  "property.soft_deleted": "Propiedad archivada",
  "property_media.uploaded": "Nuevo archivo cargado",
  "property_media.deleted": "Archivo eliminado",
  "property_media.cover_updated": "Portada actualizada",
};

export function derivePropertyCategory(
  operationType: PropertyOperationType,
  status: PropertyStatus
): PropertyCategory {
  if (status === "rented") return "rented";
  if (status === "sold" || status === "purchased") return "purchased";
  if (operationType === "rent") return "for_rent";
  return "for_sale";
}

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

export function normalizePropertyType(value: string): PropertyTypeValue {
  if (
    value === "apartment" ||
    value === "house" ||
    value === "ph" ||
    value === "commercial" ||
    value === "office" ||
    value === "land" ||
    value === "other"
  ) {
    return value;
  }
  return "other";
}

export function normalizeAreaUnit(value: string): AreaUnit {
  return value === "sqft" ? "sqft" : "m2";
}

export function formatAreaUnitLabel(unit: AreaUnit): string {
  return unit === "sqft" ? "sqft" : "m²";
}

export function formatAreaShort(
  area: number | null,
  unit: AreaUnit
): string | null {
  if (area === null || Number.isNaN(area)) return null;
  if (unit === "m2") {
    return `${area.toLocaleString("es-AR")} m²`;
  }
  return `${area.toLocaleString("en-US")} sqft`;
}

export function formatAreaWithConversion(
  area: number | null,
  unit: AreaUnit
): string | null {
  if (area === null || Number.isNaN(area)) return null;
  if (unit === "m2") {
    const sqft = Math.round(area * 10.7639);
    return `${area.toLocaleString("es-AR")} m² (${sqft.toLocaleString("es-AR")} sqft)`;
  }
  const m2 = Math.round((area / 10.7639) * 10) / 10;
  return `${area.toLocaleString("en-US")} sqft (${m2.toLocaleString("es-AR")} m²)`;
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

export interface PropertyAuditItem {
  id: string;
  action: string;
  label: string;
  actorType: string;
  createdAt: string;
  detail: string | null;
}

export interface PropertyListItem {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  propertyType: PropertyTypeValue;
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
  imageCount: number;
  activeLease: PropertyActiveLeaseInfo | null;
  createdAt: string;
}

export interface PropertyDetailData {
  media: PropertyMediaItem[];
  activeLease: PropertyActiveLeaseInfo | null;
  payments: PropertyPaymentHistoryItem[];
  auditLogs: PropertyAuditItem[];
}

export interface PropertyFormOptions {
  agents: Array<{ userId: string; fullName: string }>;
  owners: Array<{ contactId: string; fullName: string; phone: string | null }>;
}
