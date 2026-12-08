import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import { normalizeCurrency, type Currency } from "@/shared/db/types";
import { getOrgCurrentMonthIso } from "@/shared/lib/dates";
import { deleteAsset, getSignedAssetUrl, uploadAsset } from "@/shared/storage";
import {
  normalizeEntryType,
  normalizeFinancialStatus,
  summarizeBillingByCurrency,
  type BillingWorkspaceData,
  type FinancialDirection,
  type FinancialEntrySummaryInput,
  type FinancialEntryType,
  type FinancialEntryViewItem,
  type FinancialStatus,
} from "./domain";

const LEDGER_PAGE_LIMIT = 300;
const KPI_AGGREGATION_BATCH_SIZE = 1000;

async function fetchAllEntriesForKpiSummary(
  organizationId: string
): Promise<{ rows: FinancialEntrySummaryInput[]; totalCount: number }> {
  const supabase = await createServerSupabaseClient();
  const rows: FinancialEntrySummaryInput[] = [];
  let totalCount = 0;
  let offset = 0;

  while (true) {
    const { data, error, count } = await supabase
      .from("financial_entries")
      .select(
        "entry_type, direction, status, amount, net_amount, commission_amount, currency, contract_id, period_month",
        offset === 0 ? { count: "exact" } : undefined
      )
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .range(offset, offset + KPI_AGGREGATION_BATCH_SIZE - 1);

    if (error) {
      throw new Error(
        `Error al calcular totales de facturación: ${error.message}`
      );
    }

    if (offset === 0 && typeof count === "number") {
      totalCount = count;
    }

    const batch = data ?? [];
    for (const row of batch) {
      rows.push({
        entryType: normalizeEntryType(row.entry_type),
        direction: row.direction === "outflow" ? "outflow" : "inflow",
        status: normalizeFinancialStatus(row.status),
        amount: Number(row.amount),
        netAmount: row.net_amount !== null ? Number(row.net_amount) : null,
        commissionAmount:
          row.commission_amount !== null ? Number(row.commission_amount) : null,
        currency: normalizeCurrency(row.currency),
        contractId: row.contract_id,
        periodMonth: row.period_month,
      });
    }

    if (batch.length < KPI_AGGREGATION_BATCH_SIZE) {
      break;
    }
    offset += KPI_AGGREGATION_BATCH_SIZE;
  }

  return { rows, totalCount: totalCount || rows.length };
}

export async function getBillingWorkspaceData(params: {
  organizationId: string;
  defaultCurrency: Currency;
  canWrite: boolean;
  timezone: string;
}): Promise<BillingWorkspaceData> {
  const supabase = await createServerSupabaseClient();

  const [entriesRes, kpiSummary, propertiesRes, contactsRes] =
    await Promise.all([
      supabase
        .from("financial_entries")
        .select("*")
        .eq("organization_id", params.organizationId)
        .order("created_at", { ascending: false })
        .limit(LEDGER_PAGE_LIMIT),
      fetchAllEntriesForKpiSummary(params.organizationId),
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

  // Sin N+1 de firmado de Storage: exponemos flags booleanos y firmamos bajo demanda al abrir
  const entries: FinancialEntryViewItem[] = (entriesRes.data ?? []).map(
    (row) => ({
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
      hasReceipt: Boolean(row.receipt_storage_path),
      hasSettlementPdf: Boolean(row.settlement_pdf_storage_path),
      settlementSentViaWhatsappAt: row.settlement_sent_via_whatsapp_at,
      createdAt: row.created_at,
    })
  );

  return {
    entries,
    totalsByCurrency: summarizeBillingByCurrency(kpiSummary.rows),
    totalEntriesCount: kpiSummary.totalCount,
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

export async function getFinancialEntryDocumentSignedUrl(params: {
  organizationId: string;
  entryId: string;
  kind: "receipt" | "settlement_pdf";
}): Promise<string> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("financial_entries")
    .select("id, receipt_storage_path, settlement_pdf_storage_path")
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Movimiento financiero no encontrado.");
  }

  const storagePath =
    params.kind === "settlement_pdf"
      ? data.settlement_pdf_storage_path
      : data.receipt_storage_path;

  if (!storagePath) {
    throw new Error("Este movimiento no tiene el documento adjunto.");
  }

  return getSignedAssetUrl(storagePath, {
    expiresInSeconds: 60 * 15,
    organizationId: params.organizationId,
  });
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

  await assertOrganizationReferences(supabase, params.organizationId, {
    propertyId: params.propertyId ?? null,
    contactIds: [params.contactId ?? null],
    contractId: params.contractId ?? null,
  });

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

  const { data: updatedEntry, error } = await supabase
    .from("financial_entries")
    .update({
      status: params.status,
      paid_at: params.status === "paid" ? new Date().toISOString() : null,
      ...(params.paymentMethod?.trim()
        ? { payment_method: params.paymentMethod.trim() }
        : {}),
    })
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(
      `No se pudo actualizar el estado del movimiento: ${error.message}`
    );
  }

  if (!updatedEntry) {
    throw new Error("Movimiento financiero no encontrado en tu organización.");
  }

  // Si se anula una liquidación a propietario, liberar las órdenes de mantenimiento asociadas
  // para que vuelvan a figurar pendientes en la próxima liquidación.
  if (params.status === "canceled") {
    const { error: releaseError } = await supabase
      .from("work_orders")
      .update({ settled_in_entry_id: null })
      .eq("organization_id", params.organizationId)
      .eq("settled_in_entry_id", params.entryId);

    if (releaseError) {
      throw new Error(
        `Movimiento anulado pero no se pudieron liberar las órdenes de mantenimiento asociadas: ${releaseError.message}`
      );
    }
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
  contentType?: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  const { data: existingEntry, error: existingErr } = await supabase
    .from("financial_entries")
    .select("id, receipt_storage_path")
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId)
    .maybeSingle();

  if (existingErr || !existingEntry) {
    throw new Error("Movimiento financiero no encontrado en tu organización.");
  }

  const buffer = await params.file.arrayBuffer();
  const uploaded = await uploadAsset({
    organizationId: params.organizationId,
    folder: "receipts",
    fileName: params.file.name || "comprobante.pdf",
    fileBody: new Uint8Array(buffer),
    contentType: params.contentType || params.file.type || "application/pdf",
  });

  const { data: updatedEntry, error } = await supabase
    .from("financial_entries")
    .update({ receipt_storage_path: uploaded.storagePath })
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId)
    .select("id")
    .maybeSingle();

  if (error || !updatedEntry) {
    await deleteAsset(uploaded.storagePath, {
      organizationId: params.organizationId,
    }).catch(() => undefined);
    throw new Error(
      `No se pudo asociar el comprobante al movimiento: ${error?.message ?? "movimiento no encontrado"}`
    );
  }

  if (
    existingEntry.receipt_storage_path &&
    existingEntry.receipt_storage_path !== uploaded.storagePath
  ) {
    await deleteAsset(existingEntry.receipt_storage_path, {
      organizationId: params.organizationId,
    }).catch(() => undefined);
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
