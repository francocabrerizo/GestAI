import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditLog } from "@/shared/audit";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import {
  addMonthsToIsoDate,
  getOrgTodayIsoDate,
  localDateTimeToUtcIso,
  resolveOrganizationTimezone,
} from "@/shared/lib/dates";
import {
  dispatchOutboundWhatsAppReminder,
  isMessagingProviderConfigured,
} from "@/shared/messaging/reminder-dispatcher";

function verifyCronSecret(request: NextRequest): {
  ok: boolean;
  configured: boolean;
} {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return { ok: false, configured: false };

  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = request.headers.get("x-cron-secret")?.trim() ?? "";
  const provided = bearer || headerSecret;
  if (!provided) return { ok: false, configured: true };

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return { ok: false, configured: true };

  return { ok: crypto.timingSafeEqual(a, b), configured: true };
}

async function handleTenantSurveysCron(request: NextRequest) {
  const check = verifyCronSecret(request);
  if (!check.configured) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET no configurado en el servidor." },
      { status: 503 }
    );
  }
  if (!check.ok) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: 401 }
    );
  }

  const admin = createAdminSupabaseClient();
  const now = new Date();
  const nowIso = now.toISOString();

  const { data: dueSurveys, error } = await admin
    .from("tenant_surveys")
    .select("id, organization_id, contract_id, tenant_contact_id, period_label")
    .eq("status", "scheduled")
    .lte("scheduled_send_at", nowIso)
    .limit(100);

  if (error) {
    console.error("[cron/tenant-surveys] query error:", error);
    return NextResponse.json(
      { ok: false, error: "Error consultando encuestas programadas." },
      { status: 500 }
    );
  }

  const candidates = dueSurveys ?? [];
  if (candidates.length === 0) {
    return NextResponse.json({
      ok: true,
      checkedAt: nowIso,
      candidates: 0,
      sent: 0,
      zernioConfigured: isMessagingProviderConfigured(),
    });
  }

  if (!isMessagingProviderConfigured()) {
    return NextResponse.json({
      ok: true,
      checkedAt: nowIso,
      candidates: candidates.length,
      sent: 0,
      zernioConfigured: false,
      notice:
        "ZERNIO_API_KEY no configurada. Las encuestas trimestrales permanecen en estado 'scheduled' para preservar idempotencia.",
    });
  }

  let sent = 0;
  for (const survey of candidates) {
    const [{ data: org }, { data: contract }, { data: tenant }, { data: waConn }] =
      await Promise.all([
        admin
          .from("organizations")
          .select("timezone, default_region")
          .eq("id", survey.organization_id)
          .maybeSingle(),
        admin
          .from("contracts")
          .select("id, status")
          .eq("id", survey.contract_id)
          .eq("organization_id", survey.organization_id)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("contacts")
          .select("full_name, phone, whatsapp_id")
          .eq("id", survey.tenant_contact_id)
          .eq("organization_id", survey.organization_id)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("channel_connections")
          .select("external_account_id")
          .eq("organization_id", survey.organization_id)
          .eq("provider", "zernio")
          .eq("channel", "whatsapp")
          .eq("status", "active")
          .limit(1)
          .maybeSingle(),
      ]);

    // No enviar encuestas de contratos terminados/vencidos o borrados
    if (
      !contract ||
      (contract.status !== "active" && contract.status !== "expiring")
    ) {
      await admin
        .from("tenant_surveys")
        .update({ status: "expired" })
        .eq("id", survey.id)
        .eq("organization_id", survey.organization_id)
        .eq("status", "scheduled");
      continue;
    }

    const destination = tenant?.whatsapp_id || tenant?.phone;
    if (!tenant || !destination) continue;

    const dispatch = await dispatchOutboundWhatsAppReminder({
      organizationId: survey.organization_id,
      externalAccountId: waConn?.external_account_id ?? null,
      recipientPhone: destination,
      recipientName: tenant.full_name,
      messageBody: `Hola ${tenant.full_name}! Queremos saber cómo viene tu experiencia con la propiedad y nuestra atención (${survey.period_label}). ¿Del 1 al 10 cómo nos calificarías?`,
    });

    if (!dispatch.sent) continue;

    const { error: markSentErr } = await admin
      .from("tenant_surveys")
      .update({ status: "sent", sent_at: nowIso })
      .eq("id", survey.id)
      .eq("organization_id", survey.organization_id)
      .eq("status", "scheduled");

    if (markSentErr) {
      console.error(
        `[cron/tenant-surveys] failed to update survey ${survey.id}:`,
        markSentErr
      );
      continue;
    }

    // Programar la próxima encuesta trimestral (+3 meses) usando la zona horaria real de la organización
    const orgTimezone = resolveOrganizationTimezone(
      org?.timezone,
      org?.default_region === "US" ? "US" : "AR"
    );
    const todayLocal = getOrgTodayIsoDate(orgTimezone, now);
    const nextLocalDate = addMonthsToIsoDate(todayLocal, 3);
    const nextScheduledUtc = localDateTimeToUtcIso(
      nextLocalDate,
      "11:00",
      orgTimezone
    );

    const { error: nextInsertErr } = await admin.from("tenant_surveys").insert({
      organization_id: survey.organization_id,
      contract_id: survey.contract_id,
      tenant_contact_id: survey.tenant_contact_id,
      period_label: `Trimestre ${nextLocalDate.slice(0, 7)}`,
      scheduled_send_at: nextScheduledUtc,
      status: "scheduled",
    });
    if (nextInsertErr) {
      console.error(
        `[cron/tenant-surveys] failed to schedule next survey for contract ${survey.contract_id}:`,
        nextInsertErr
      );
    }

    await recordAuditLog(
      {
        organizationId: survey.organization_id,
        actorType: "system",
        actorId: null,
        action: "tenant_survey.sent",
        entityType: "tenant_survey",
        entityId: survey.id,
        metadata: {
          contract_id: survey.contract_id,
          timezone: orgTimezone,
          external_message_id: dispatch.externalMessageId ?? null,
        },
      },
      admin
    );

    sent += 1;
  }

  return NextResponse.json({
    ok: true,
    checkedAt: nowIso,
    candidates: candidates.length,
    sent,
    zernioConfigured: true,
  });
}

export async function POST(request: NextRequest) {
  return handleTenantSurveysCron(request);
}

export async function GET(request: NextRequest) {
  return handleTenantSurveysCron(request);
}
