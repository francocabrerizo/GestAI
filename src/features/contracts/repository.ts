import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import { normalizeCurrency, type Currency } from "@/shared/db/types";
import {
  addMonthsToIsoDate,
  getOrgCurrentMonthIso,
  getOrgPeriodMonthDate,
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
} from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { dispatchOutboundWhatsAppReminder } from "@/shared/messaging/reminder-dispatcher";
import { isZernioConfigured } from "@/shared/messaging/zernio";
import { deleteAsset, getSignedAssetUrl, uploadAsset } from "@/shared/storage";
import {
  calculateAdjustedRent,
  calculateOwnerSettlement,
  fromCents,
  toCents,
  type AdjustmentIndex,
  type ContractSettlementSummary,
  type ContractStatus,
  type ContractSurveySummary,
  type ContractViewItem,
  type LeasesWorkspaceData,
} from "./domain";
import { buildSettlementPdfBytes } from "./pdf";

export async function getLeasesWorkspaceData(params: {
  organizationId: string;
  organizationName: string;
  timezone: string;
  defaultCurrency: Currency;
  canWriteLeases: boolean;
  canWriteBilling: boolean;
}): Promise<LeasesWorkspaceData> {
  const supabase = await createServerSupabaseClient();
  const todayIso = getOrgTodayIsoDate(params.timezone);
  const currentMonthIso = getOrgCurrentMonthIso(params.timezone);
  const currentPeriodDate = getOrgPeriodMonthDate(params.timezone);

  const [
    contractsRes,
    propertiesRes,
    contactsRes,
    currentMonthRentRes,
    settlementsRes,
    workOrdersRes,
    surveysRes,
  ] = await Promise.all([
    supabase
      .from("contracts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("end_date", { ascending: true }),
    supabase
      .from("properties")
      .select("id, title, code, address_line, owner_contact_id, operation_type")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("contacts")
      .select("id, full_name, phone, email, contact_roles")
      .eq("organization_id", params.organizationId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true }),
    supabase
      .from("financial_entries")
      .select("contract_id, status, amount, currency")
      .eq("organization_id", params.organizationId)
      .eq("entry_type", "rent_income")
      .eq("period_month", currentPeriodDate)
      .neq("status", "canceled")
      .not("contract_id", "is", null),
    supabase
      .from("financial_entries")
      .select(
        "id, contract_id, period_month, amount, commission_amount, deductions_amount, net_amount, currency, settlement_pdf_storage_path, settlement_sent_via_whatsapp_at, created_at"
      )
      .eq("organization_id", params.organizationId)
      .eq("entry_type", "owner_settlement")
      .neq("status", "canceled")
      .not("contract_id", "is", null)
      .order("period_month", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(600),
    supabase
      .from("work_orders")
      .select(
        "id, contract_id, actual_cost, estimated_cost, charged_to, status, currency, settled_in_entry_id"
      )
      .eq("organization_id", params.organizationId)
      .eq("charged_to", "owner")
      .eq("status", "completed")
      .is("settled_in_entry_id", null)
      .not("contract_id", "is", null),
    supabase
      .from("tenant_surveys")
      .select("*")
      .eq("organization_id", params.organizationId)
      .order("scheduled_send_at", { ascending: false })
      .limit(200),
  ]);

  const firstError =
    contractsRes.error ??
    propertiesRes.error ??
    contactsRes.error ??
    currentMonthRentRes.error ??
    settlementsRes.error ??
    workOrdersRes.error ??
    surveysRes.error;
  if (firstError) {
    throw new Error(
      `Error al consultar datos de alquileres: ${firstError.message}`
    );
  }

  const propMap = new Map(
    (propertiesRes.data ?? []).map((p) => [
      p.id,
      {
        title: p.code ? `[${p.code}] ${p.title}` : p.title,
        address: p.address_line,
        ownerContactId: p.owner_contact_id,
      },
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? []).map((c) => [
      c.id,
      { name: c.full_name, phone: c.phone },
    ])
  );

  const paidCurrentMonthContracts = new Set<string>();
  for (const entry of currentMonthRentRes.data ?? []) {
    if (entry.contract_id && entry.status === "paid") {
      paidCurrentMonthContracts.add(entry.contract_id);
    }
  }

  // Firma de PDFs diferida bajo demanda (cero N+1 de Storage en SSR)
  const settlementsByContract = new Map<string, ContractSettlementSummary[]>();
  for (const entry of settlementsRes.data ?? []) {
    if (!entry.contract_id) continue;
    const list = settlementsByContract.get(entry.contract_id) ?? [];
    list.push({
      id: entry.id,
      periodMonth: entry.period_month,
      grossAmount: Number(entry.amount),
      commissionAmount: Number(entry.commission_amount ?? 0),
      deductionsAmount: Number(entry.deductions_amount ?? 0),
      netAmount: Number(entry.net_amount ?? entry.amount),
      currency: normalizeCurrency(entry.currency),
      hasPdf: Boolean(entry.settlement_pdf_storage_path),
      sentViaWhatsAppAt: entry.settlement_sent_via_whatsapp_at,
      createdAt: entry.created_at,
    });
    settlementsByContract.set(entry.contract_id, list);
  }

  const contractCurrencyMap = new Map<string, Currency>(
    (contractsRes.data ?? []).map((row) => [
      row.id,
      normalizeCurrency(row.currency),
    ])
  );

  const maintenanceCentsByContract = new Map<string, number>();
  const maintenanceWorkOrderIdsByContract = new Map<string, string[]>();
  for (const wo of workOrdersRes.data ?? []) {
    if (!wo.contract_id) continue;
    const contractCurrency = contractCurrencyMap.get(wo.contract_id);
    if (!contractCurrency) continue;
    // Evitar mezclar órdenes en otra moneda en la liquidación del contrato
    if (normalizeCurrency(wo.currency) !== contractCurrency) continue;

    const cost = Number(wo.actual_cost ?? wo.estimated_cost ?? 0);
    if (cost <= 0) continue;

    maintenanceCentsByContract.set(
      wo.contract_id,
      (maintenanceCentsByContract.get(wo.contract_id) ?? 0) + toCents(cost)
    );
    const ids = maintenanceWorkOrderIdsByContract.get(wo.contract_id) ?? [];
    ids.push(wo.id);
    maintenanceWorkOrderIdsByContract.set(wo.contract_id, ids);
  }

  const surveysByContract = new Map<string, ContractSurveySummary[]>();
  for (const s of surveysRes.data ?? []) {
    const list = surveysByContract.get(s.contract_id) ?? [];
    list.push({
      id: s.id,
      periodLabel: s.period_label,
      status: s.status,
      score: s.score,
      feedback: s.feedback,
      scheduledSendAt: s.scheduled_send_at,
      respondedAt: s.responded_at,
    });
    surveysByContract.set(s.contract_id, list);
  }

  const contracts: ContractViewItem[] = (contractsRes.data ?? []).map((row) => {
    const prop = propMap.get(row.property_id);
    const tenant = contactMap.get(row.tenant_contact_id);
    const owner = row.owner_contact_id
      ? contactMap.get(row.owner_contact_id)
      : undefined;

    return {
      id: row.id,
      status: row.status as ContractStatus,
      startDate: row.start_date,
      endDate: row.end_date,
      monthlyRent: Number(row.monthly_rent),
      currency: normalizeCurrency(row.currency),
      securityDeposit:
        row.security_deposit !== null ? Number(row.security_deposit) : null,
      ownerCommissionPct: Number(row.owner_commission_pct),
      paymentDueDay: row.payment_due_day,
      adjustmentIndex: row.adjustment_index as AdjustmentIndex,
      adjustmentFrequencyMonths: row.adjustment_frequency_months,
      nextAdjustmentDate: row.next_adjustment_date,
      lastAdjustmentPct:
        row.last_adjustment_pct !== null
          ? Number(row.last_adjustment_pct)
          : null,
      lastAdjustmentAt: row.last_adjustment_at,
      notes: row.notes,
      propertyId: row.property_id,
      propertyTitle: prop?.title ?? "Propiedad",
      propertyAddress: prop?.address ?? null,
      tenantContactId: row.tenant_contact_id,
      tenantName: tenant?.name ?? "Inquilino",
      tenantPhone: tenant?.phone ?? null,
      ownerContactId: row.owner_contact_id,
      ownerName: owner?.name ?? null,
      ownerPhone: owner?.phone ?? null,
      paidCurrentMonth: paidCurrentMonthContracts.has(row.id),
      pendingOwnerMaintenanceTotal: fromCents(
        maintenanceCentsByContract.get(row.id) ?? 0
      ),
      pendingOwnerMaintenanceWorkOrderIds:
        maintenanceWorkOrderIdsByContract.get(row.id) ?? [],
      settlements: settlementsByContract.get(row.id) ?? [],
      surveys: surveysByContract.get(row.id) ?? [],
    };
  });

  return {
    contracts,
    properties: (propertiesRes.data ?? []).map((p) => ({
      id: p.id,
      label: p.code ? `[${p.code}] ${p.title}` : p.title,
      ownerContactId: p.owner_contact_id,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      label: c.full_name,
      secondary: c.phone ?? c.email,
    })),
    currentMonthIso,
    todayIso,
    defaultCurrency: params.defaultCurrency,
    organizationName: params.organizationName,
    zernioConfigured: isZernioConfigured(),
    canWriteLeases: params.canWriteLeases,
    canWriteBilling: params.canWriteBilling,
  };
}

export async function createContractRecord(params: {
  organizationId: string;
  timezone: string;
  actorUserId: string;
  propertyId: string;
  tenantContactId: string;
  ownerContactId?: string;
  status: ContractStatus;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  currency: Currency;
  securityDeposit?: number;
  ownerCommissionPct: number;
  paymentDueDay: number;
  adjustmentIndex: AdjustmentIndex;
  adjustmentFrequencyMonths?: number;
  nextAdjustmentDate?: string;
  notes?: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  await assertOrganizationReferences(supabase, params.organizationId, {
    propertyId: params.propertyId,
    contactIds: [params.tenantContactId, params.ownerContactId ?? null],
  });

  const effectiveNextAdjustment =
    params.nextAdjustmentDate ||
    (params.adjustmentIndex !== "NONE" && params.adjustmentFrequencyMonths
      ? addMonthsToIsoDate(params.startDate, params.adjustmentFrequencyMonths)
      : null);

  const { data, error } = await supabase
    .from("contracts")
    .insert({
      organization_id: params.organizationId,
      property_id: params.propertyId,
      tenant_contact_id: params.tenantContactId,
      owner_contact_id: params.ownerContactId ?? null,
      assigned_to: params.actorUserId,
      status: params.status,
      start_date: params.startDate,
      end_date: params.endDate,
      monthly_rent: params.monthlyRent,
      currency: params.currency,
      security_deposit:
        params.securityDeposit !== undefined ? params.securityDeposit : null,
      owner_commission_pct: params.ownerCommissionPct,
      payment_due_day: params.paymentDueDay,
      adjustment_index: params.adjustmentIndex,
      adjustment_frequency_months: params.adjustmentFrequencyMonths ?? null,
      next_adjustment_date: effectiveNextAdjustment,
      notes: params.notes?.trim() || null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear el contrato: ${error?.message ?? "error"}`
    );
  }

  // Sincronizar estado de propiedad si es operación de alquiler y el contrato está activo
  if (params.status === "active") {
    await supabase
      .from("properties")
      .update({ status: "rented" })
      .eq("id", params.propertyId)
      .eq("organization_id", params.organizationId)
      .eq("operation_type", "rent");

    // Programar primera encuesta trimestral automática (+3 meses en timezone de la org)
    const firstSurveyDate = addMonthsToIsoDate(params.startDate, 3);
    await supabase.from("tenant_surveys").insert({
      organization_id: params.organizationId,
      contract_id: data.id,
      tenant_contact_id: params.tenantContactId,
      period_label: `Trimestre 1 (${firstSurveyDate.slice(0, 7)})`,
      scheduled_send_at: localDateTimeToUtcIso(
        firstSurveyDate,
        "11:00",
        params.timezone
      ),
      status: "scheduled",
    });
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contract.created",
      entityType: "contract",
      entityId: data.id,
      metadata: {
        property_id: params.propertyId,
        monthly_rent: params.monthlyRent,
        currency: params.currency,
        adjustment_index: params.adjustmentIndex,
      },
    },
    supabase
  );

  return data.id;
}

export async function applyManualContractAdjustmentRecord(params: {
  organizationId: string;
  timezone: string;
  actorUserId: string;
  contractId: string;
  adjustmentPct: number;
  nextAdjustmentDate?: string;
}): Promise<{ previousRent: number; newRent: number }> {
  const supabase = await createServerSupabaseClient();

  const { data: contract, error: fetchErr } = await supabase
    .from("contracts")
    .select("id, monthly_rent, adjustment_frequency_months, next_adjustment_date")
    .eq("id", params.contractId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (fetchErr || !contract) {
    throw new Error("Contrato no encontrado.");
  }

  const previousRent = Number(contract.monthly_rent);
  const newRent = calculateAdjustedRent(previousRent, params.adjustmentPct);
  const baseDate =
    contract.next_adjustment_date ?? getOrgTodayIsoDate(params.timezone);
  const computedNext =
    params.nextAdjustmentDate ||
    (contract.adjustment_frequency_months
      ? addMonthsToIsoDate(baseDate, contract.adjustment_frequency_months)
      : null);

  const { error: updateErr } = await supabase
    .from("contracts")
    .update({
      monthly_rent: newRent,
      last_adjustment_pct: params.adjustmentPct,
      last_adjustment_at: new Date().toISOString(),
      next_adjustment_date: computedNext,
    })
    .eq("id", contract.id)
    .eq("organization_id", params.organizationId);

  if (updateErr) {
    throw new Error(`No se pudo aplicar el ajuste: ${updateErr.message}`);
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contract.adjustment_applied",
      entityType: "contract",
      entityId: contract.id,
      metadata: {
        previous_rent: previousRent,
        adjustment_pct: params.adjustmentPct,
        new_rent: newRent,
        next_adjustment_date: computedNext,
      },
    },
    supabase
  );

  return { previousRent, newRent };
}

export async function recordRentPaymentRecord(params: {
  organizationId: string;
  actorUserId: string;
  contractId: string;
  periodMonth: string;
  amount: number;
  paymentMethod?: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: contract, error: cErr } = await supabase
    .from("contracts")
    .select("id, property_id, tenant_contact_id, currency")
    .eq("id", params.contractId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (cErr || !contract) {
    throw new Error("Contrato no encontrado.");
  }

  const periodDate = `${params.periodMonth}-01`;

  // Idempotencia financiera mensual: impedir cobros duplicados (status <> 'canceled')
  const { data: existingRent } = await supabase
    .from("financial_entries")
    .select("id, status")
    .eq("organization_id", params.organizationId)
    .eq("contract_id", contract.id)
    .eq("entry_type", "rent_income")
    .eq("period_month", periodDate)
    .neq("status", "canceled")
    .limit(1)
    .maybeSingle();

  if (existingRent) {
    throw new Error(
      `Ya existe un cobro de alquiler registrado para el período ${params.periodMonth} en este contrato (estado: ${existingRent.status}). Anúlalo en Facturación si necesitas reemplazarlo.`
    );
  }

  const nowIso = new Date().toISOString();

  const { data: created, error } = await supabase
    .from("financial_entries")
    .insert({
      organization_id: params.organizationId,
      contract_id: contract.id,
      property_id: contract.property_id,
      contact_id: contract.tenant_contact_id,
      entry_type: "rent_income",
      direction: "inflow",
      status: "paid",
      period_month: periodDate,
      paid_at: nowIso,
      amount: params.amount,
      net_amount: params.amount,
      currency: normalizeCurrency(contract.currency),
      payment_method: params.paymentMethod?.trim() || "Transferencia",
      description: `Alquiler período ${params.periodMonth}`,
      created_by: params.actorUserId,
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(
      `No se pudo registrar el cobro del mes: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contract.rent_payment_recorded",
      entityType: "financial_entry",
      entityId: created.id,
      metadata: {
        contract_id: contract.id,
        period_month: params.periodMonth,
        amount: params.amount,
        currency: contract.currency,
      },
    },
    supabase
  );
}

/**
 * Genera Liquidación Mensual al Propietario:
 * 1. Calcula Alquiler - Comisión % - Gastos = Neto.
 * 2. Construye PDF liviano con `pdf-lib` y lo sube vía `src/shared/storage/index.ts`
 *    guardando únicamente `settlement_pdf_storage_path` relativo en `financial_entries`.
 * 3. Opcionalmente envía mensaje amigable + Signed URL por WhatsApp vía Zernio
 *    (reportando de forma honesta si `ZERNIO_API_KEY` aún no está configurada).
 */
export async function generateOwnerSettlementRecord(params: {
  organizationId: string;
  organizationName: string;
  timezone: string;
  actorUserId: string;
  contractId: string;
  periodMonth: string;
  rentAmount: number;
  commissionPct: number;
  deductionsAmount: number;
  deductionsNote?: string;
  sendViaWhatsApp: boolean;
  settledWorkOrderIds?: string[];
}): Promise<{
  entryId: string;
  pdfSignedUrl: string;
  whatsappSent: boolean;
  whatsappNotice?: string;
}> {
  const supabase = await createServerSupabaseClient();

  const { data: contract, error: cErr } = await supabase
    .from("contracts")
    .select("*")
    .eq("id", params.contractId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (cErr || !contract) {
    throw new Error("Contrato no encontrado.");
  }

  const periodDate = `${params.periodMonth}-01`;

  // Idempotencia financiera mensual: impedir liquidaciones duplicadas al propietario
  const { data: existingSettlement } = await supabase
    .from("financial_entries")
    .select("id, status")
    .eq("organization_id", params.organizationId)
    .eq("contract_id", contract.id)
    .eq("entry_type", "owner_settlement")
    .eq("period_month", periodDate)
    .neq("status", "canceled")
    .limit(1)
    .maybeSingle();

  if (existingSettlement) {
    throw new Error(
      `Ya existe una liquidación al propietario emitida para el período ${params.periodMonth} en este contrato. Anúlala en Facturación si necesitas reemitirla.`
    );
  }

  const [{ data: property }, { data: tenant }, { data: owner }] =
    await Promise.all([
      supabase
        .from("properties")
        .select("title, code, address_line")
        .eq("id", contract.property_id)
        .eq("organization_id", params.organizationId)
        .maybeSingle(),
      supabase
        .from("contacts")
        .select("full_name")
        .eq("id", contract.tenant_contact_id)
        .eq("organization_id", params.organizationId)
        .maybeSingle(),
      contract.owner_contact_id
        ? supabase
            .from("contacts")
            .select("full_name, phone, whatsapp_id")
            .eq("id", contract.owner_contact_id)
            .eq("organization_id", params.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const currency = normalizeCurrency(contract.currency);
  const calc = calculateOwnerSettlement({
    rentAmount: params.rentAmount,
    commissionPct: params.commissionPct,
    deductionsAmount: params.deductionsAmount,
  });

  const propertyLabel = property
    ? property.code
      ? `[${property.code}] ${property.title}`
      : property.title
    : "Propiedad";
  const ownerName = owner?.full_name ?? "Propietario";
  const tenantName = tenant?.full_name ?? "Inquilino";
  const nowIso = new Date().toISOString();

  // 1. Generar PDF liviano con pdf-lib
  const pdfBytes = await buildSettlementPdfBytes({
    organizationName: params.organizationName,
    propertyTitle: propertyLabel,
    propertyAddress: property?.address_line ?? null,
    ownerName,
    tenantName,
    periodMonth: params.periodMonth,
    currency,
    grossRent: calc.grossRent,
    commissionPct: params.commissionPct,
    commissionAmount: calc.commissionAmount,
    deductionsAmount: calc.deductionsAmount,
    deductionsNote: params.deductionsNote?.trim() || null,
    netOwnerAmount: calc.netOwnerAmount,
    generatedAtIso: getOrgTodayIsoDate(params.timezone),
  });

  // 2. Subir a Storage privado guardando ÚNICAMENTE `storage_path` relativo
  const uploaded = await uploadAsset({
    organizationId: params.organizationId,
    folder: "settlements",
    fileName: `liquidacion-${params.periodMonth}.pdf`,
    fileBody: pdfBytes,
    contentType: "application/pdf",
  });

  const pdfSignedUrl = await getSignedAssetUrl(uploaded.storagePath, {
    expiresInSeconds: 60 * 60 * 24, // 24h para descarga / envío al propietario
    downloadFileName: `liquidacion-${params.periodMonth}.pdf`,
    organizationId: params.organizationId,
  });

  let whatsappSent = false;
  let whatsappNotice: string | undefined;

  if (params.sendViaWhatsApp) {
    const ownerDestination = owner?.whatsapp_id || owner?.phone;
    if (!ownerDestination) {
      whatsappNotice =
        "El propietario no tiene teléfono/WhatsApp registrado. PDF generado y disponible para descarga.";
    } else {
      const { data: waConn } = await supabase
        .from("channel_connections")
        .select("external_account_id")
        .eq("organization_id", params.organizationId)
        .eq("provider", "zernio")
        .eq("channel", "whatsapp")
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      const friendlyMessage = [
        `Hola ${ownerName}! Te compartimos la liquidación mensual (${params.periodMonth}) de ${propertyLabel}:`,
        `• Alquiler: ${formatMoney(calc.grossRent, currency)}`,
        `• Comisión (${params.commissionPct}%): -${formatMoney(calc.commissionAmount, currency)}`,
        calc.deductionsAmount > 0
          ? `• Gastos/Mantenimiento: -${formatMoney(calc.deductionsAmount, currency)}`
          : null,
        `• Neto a transferir: ${formatMoney(calc.netOwnerAmount, currency)}`,
        `Comprobante PDF: ${pdfSignedUrl}`,
      ]
        .filter(Boolean)
        .join("\n");

      const dispatch = await dispatchOutboundWhatsAppReminder({
        organizationId: params.organizationId,
        externalAccountId: waConn?.external_account_id ?? null,
        recipientPhone: ownerDestination,
        recipientName: ownerName,
        messageBody: friendlyMessage,
        mediaUrl: pdfSignedUrl,
      });

      whatsappSent = dispatch.sent;
      if (!dispatch.sent) {
        whatsappNotice =
          dispatch.reason ??
          "PDF guardado correctamente; envío WhatsApp pendiente de Zernio.";
      }
    }
  }

  // 3. Persistir liquidación en `financial_entries`
  const { data: entry, error: entryErr } = await supabase
    .from("financial_entries")
    .insert({
      organization_id: params.organizationId,
      contract_id: contract.id,
      property_id: contract.property_id,
      contact_id: contract.owner_contact_id,
      entry_type: "owner_settlement",
      direction: "outflow",
      status: "paid",
      period_month: `${params.periodMonth}-01`,
      paid_at: nowIso,
      amount: calc.grossRent,
      currency,
      commission_amount: calc.commissionAmount,
      deductions_amount: calc.deductionsAmount,
      net_amount: calc.netOwnerAmount,
      description: `Liquidación propietario ${params.periodMonth} — ${propertyLabel}`,
      settlement_pdf_storage_path: uploaded.storagePath,
      settlement_sent_via_whatsapp_at: whatsappSent ? nowIso : null,
      created_by: params.actorUserId,
    })
    .select("id")
    .single();

  if (entryErr || !entry) {
    await deleteAsset(uploaded.storagePath, {
      organizationId: params.organizationId,
    }).catch(() => undefined);
    throw new Error(
      `No se pudo registrar la liquidación en Facturación: ${entryErr?.message ?? "error"}`
    );
  }

  // Convención contable única:
  // `rent_income` (+alquiler bruto) - `owner_settlement` (-neto transferido al propietario)
  // - `maintenance_expense` (-gastos abonados) ya retiene exactamente 1× la comisión
  // (`owner_settlement.commission_amount`). NO insertamos un `commission_income` duplicado
  // para la liquidación mensual; `commission_income` queda reservado a honorarios independientes.

  // Marcar exactamente las órdenes de mantenimiento incluidas en esta liquidación
  // (filtrando por tenant, contrato, moneda y `settled_in_entry_id IS NULL` para no absorber
  // órdenes completadas con posterioridad).
  const candidateWorkOrderIds = Array.from(
    new Set((params.settledWorkOrderIds ?? []).filter(Boolean))
  );
  let markedWorkOrderIds: string[] = [];
  if (calc.deductionsAmount > 0 && candidateWorkOrderIds.length > 0) {
    const { data: settledRows } = await supabase
      .from("work_orders")
      .update({ settled_in_entry_id: entry.id })
      .eq("organization_id", params.organizationId)
      .eq("contract_id", contract.id)
      .eq("charged_to", "owner")
      .eq("status", "completed")
      .eq("currency", currency)
      .is("settled_in_entry_id", null)
      .in("id", candidateWorkOrderIds)
      .select("id");

    markedWorkOrderIds = (settledRows ?? []).map((row) => row.id);
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contract.owner_settlement_generated",
      entityType: "financial_entry",
      entityId: entry.id,
      metadata: {
        contract_id: contract.id,
        period_month: params.periodMonth,
        net_owner_amount: calc.netOwnerAmount,
        commission_amount: calc.commissionAmount,
        deductions_amount: calc.deductionsAmount,
        settled_work_order_ids: markedWorkOrderIds,
        currency,
        pdf_storage_path: uploaded.storagePath,
        whatsapp_sent: whatsappSent,
      },
    },
    supabase
  );

  return {
    entryId: entry.id,
    pdfSignedUrl,
    whatsappSent,
    whatsappNotice,
  };
}

export async function recordTenantSurveyResponseRecord(params: {
  organizationId: string;
  actorUserId: string;
  contractId: string;
  periodLabel: string;
  score: number;
  feedback?: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: contract, error: cErr } = await supabase
    .from("contracts")
    .select("id, tenant_contact_id")
    .eq("id", params.contractId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .single();

  if (cErr || !contract) {
    throw new Error("Contrato no encontrado.");
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("tenant_surveys")
    .insert({
      organization_id: params.organizationId,
      contract_id: contract.id,
      tenant_contact_id: contract.tenant_contact_id,
      period_label: params.periodLabel,
      scheduled_send_at: nowIso,
      sent_at: nowIso,
      responded_at: nowIso,
      status: "completed",
      score: params.score,
      feedback: params.feedback?.trim() || null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo guardar la encuesta trimestral: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "tenant_survey.completed",
      entityType: "tenant_survey",
      entityId: data.id,
      metadata: {
        contract_id: contract.id,
        score: params.score,
        period_label: params.periodLabel,
      },
    },
    supabase
  );
}

/**
 * Firma bajo demanda el PDF privado de una liquidación al propietario,
 * eliminando el cuello de botella N+1 durante el renderizado inicial de /leases.
 */
export async function getSettlementPdfSignedUrl(params: {
  organizationId: string;
  entryId: string;
}): Promise<string> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("financial_entries")
    .select("id, period_month, settlement_pdf_storage_path")
    .eq("id", params.entryId)
    .eq("organization_id", params.organizationId)
    .eq("entry_type", "owner_settlement")
    .maybeSingle();

  if (error || !data || !data.settlement_pdf_storage_path) {
    throw new Error("El PDF de esta liquidación no está disponible.");
  }

  const periodSlug = data.period_month ? data.period_month.slice(0, 7) : "periodo";
  return getSignedAssetUrl(data.settlement_pdf_storage_path, {
    expiresInSeconds: 60 * 15,
    downloadFileName: `liquidacion-${periodSlug}.pdf`,
    organizationId: params.organizationId,
  });
}
