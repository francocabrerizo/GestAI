import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { normalizeCurrency, type Currency } from "@/shared/db/types";
import { getOrgCurrentMonthIso } from "@/shared/lib/dates";
import { getSignedAssetUrl, uploadAsset } from "@/shared/storage";
import {
  normalizeEntryType,
  normalizeFinancialStatus,
  type BillingWorkspaceData,
  type FinancialDirection,
  type FinancialEntryType,
  type FinancialEntryViewItem,
  type FinancialStatus,
} from "./domain";

export async function getBillingWorkspaceData(params: {
  organizationId: string;
  defaultCurrency: Currency;
  canWrite: boolean;
  timezone: string;
}): Promise<BillingWorkspaceData> {
  const supabase = await createServerSupabaseClient();

  const [entriesRes, propertiesRes, contactsRes] = await Promise.all([
    supabase
      .from("financial_entries")
      .select("*")
      .eq("organization_id", params.organizationId)
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("properties")
      .select("id, title, code")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("contacts")
      .select("id, full_name")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true }),
  ]);

  if (entriesRes.error) {
    throw new Error(
      `Error al consultar facturación: ${entriesRes.error.message}`
    );
  }

  const propertyMap = new Map(
    (propertiesRes.data ?? []).map((p) => [
      p.id,
      p.code ? `[${p.code}] ${p.title}` : p.title,
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c.full_name])
  );

  const entries: FinancialEntryViewItem[] = await Promise.all(
    (entriesRes.data ?? []).map(async (row) => {
      const [receiptSignedUrl, settlementPdfSignedUrl] = await Promise.all([
        row.receipt_storage_path
          ? getSignedAssetUrl(row.receipt_storage_path, {
              expiresInSeconds: 60 * 30,
            }).catch(() => null)
          : Promise.resolve(null),
        row.settlement_pdf_storage_path
          ? getSignedAssetUrl(row.settlement_pdf_storage_path, {
              expiresInSeconds: 60 * 30,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      return {
        id: row.id,
        entryType: normalizeEntryType(row.entry_type),
        direction: row.direction === "outflow" ? "outflow" : "inflow",
        status: normalizeFinancialStatus(row.status),
        periodMonth: row.period_month,
        dueDate: row.due_date,
        paidAt: row.paid_at,
        amount: Number(row.amount),
        currency: normalizeCurrency(row.currency),
        commissionAmount:
          row.commission_amount !== null ? Number(row.commission_amount) : null,
        deductionsAmount:
          row.deductions_amount !== null ? Number(row.deductions_amount) : null,
        netAmount: row.net_amount !== null ? Number(row.net_amount) : null,
        paymentMethod: row.payment_method,
        description: row.description,
        propertyId: row.property_id,
        propertyTitle: row.property_id
          ? propertyMap.get(row.property_id) ?? null
          : null,
        contactId: row.contact_id,
        contactName: row.contact_id
          ? contactMap.get(row.contact_id) ?? null
          : null,
        contractId: row.contract_id,
        receiptSignedUrl,
        settlementPdfSignedUrl,
        settlementSentViaWhatsappAt: row.settlement_sent_via_whatsapp_at,
        createdAt: row.created_at,
      };
    })
  );

  return {
    entries,
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
    })),
    defaultCurrency: params.defaultCurrency,
    canWrite: params.canWrite,
    currentMonthIso: getOrgCurrentMonthIso(params.timezone),
    organizationTimezone: params.timezone,
  };
}

export async function createFinancialEntryRecord(params: {
  organizationId: string;
  actorUserId: string;
  entryType: FinancialEntryType;
  direction: FinancialDirection;
  status: FinancialStatus;
  periodMonth?: string;
  dueDate?: string;
  amount: number;
  currency: Currency;
  paymentMethod?: string;
  description: string;
  propertyId?: string;
  contactId?: string;
  contractId?: string;
  receiptStoragePath?: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  const periodMonthDate = params.periodMonth
    ? `${params.periodMonth}-01`
    : null;

  const { data, error } = await supabase
    .from("financial_entries")
    .insert({
      organization_id: params.organizationId,
      entry_type: params.entryType,
      direction: params.direction,
      status: params.status,
      period_month: periodMonthDate,
      due_date: params.dueDate || null,
      paid_at: params.status === "paid" ? new Date().toISOString() : null,
      amount: params.amount,
      currency: params.currency,
      net_amount: params.amount,
      payment_method: params.paymentMethod?.trim() || null,
      description: params.description,
      property_id: params.propertyId ?? null,
      contact_id: params.contactId ?? null,
      contract_id: params.contractId ?? null,
      receipt_storage_path: params.receiptStoragePath ?? null,
      created_by: params.actorUserId,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo registrar el movimiento financiero: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "financial_entry.created",
      entityType: "financial_entry",
      entityId: data.id,
      metadata: {
        entry_type: params.entryType,
        amount: params.amount,
        currency: params.currency,
        status: params.status,
      },
    },
    supabase
  );

  return data.id;
}

export async function updateFinancialEntryStatusRecord(params: {
  organizationId: string;
  actorUserId: string;
  entryId: string;
  status: FinancialStatus;
  paymentMethod?: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("financial_entries")
    .update({
      status: params.status,
      paid_at: params.status === "paid" ? new Date().toISOString() : null,
      ...(params.paymentMethod?.trim()
        ? { payment_method: params.paymentMethod.trim() }
        : {}),
    })
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId);

  if (error) {
    throw new Error(
      `No se pudo actualizar el estado del movimiento: ${error.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "financial_entry.status_updated",
      entityType: "financial_entry",
      entityId: params.entryId,
      metadata: { status: params.status },
    },
    supabase
  );
}

export async function uploadFinancialReceiptRecord(params: {
  organizationId: string;
  actorUserId: string;
  entryId: string;
  file: File;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  const buffer = await params.file.arrayBuffer();
  const uploaded = await uploadAsset({
    organizationId: params.organizationId,
    folder: "receipts",
    fileName: params.file.name || "comprobante.pdf",
    fileBody: new Uint8Array(buffer),
    contentType: params.file.type || "application/octet-stream",
  });

  const { error } = await supabase
    .from("financial_entries")
    .update({ receipt_storage_path: uploaded.storagePath })
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId);

  if (error) {
    throw new Error(
      `Se subió el comprobante pero no se pudo asociar al movimiento: ${error.message}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "financial_entry.receipt_uploaded",
      entityType: "financial_entry",
      entityId: params.entryId,
      metadata: { storage_path: uploaded.storagePath },
    },
    supabase
  );

  return uploaded.storagePath;
}
