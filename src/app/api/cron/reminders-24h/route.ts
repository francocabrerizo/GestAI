import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditLog } from "@/shared/audit";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import {
  formatDateTimeInTimezone,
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
  if (!expected) {
    return { ok: false, configured: false };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = request.headers.get("x-cron-secret")?.trim() ?? "";
  const provided = bearer || headerSecret;

  if (!provided) {
    return { ok: false, configured: true };
  }

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return { ok: false, configured: true };
  }

  return { ok: crypto.timingSafeEqual(a, b), configured: true };
}

async function handleRemindersCron(request: NextRequest) {
  const authCheck = verifyCronSecret(request);
  if (!authCheck.configured) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "CRON_SECRET no está configurado en las variables de entorno del servidor.",
      },
      { status: 503 }
    );
  }

  if (!authCheck.ok) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: 401 }
    );
  }

  const admin = createAdminSupabaseClient();
  const now = new Date();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const { data: pendingEvents, error } = await admin
    .from("calendar_events")
    .select(
      "id, organization_id, title, start_at, event_type, contact_id, property_id"
    )
    .eq("reminder_24h_enabled", true)
    .is("reminder_24h_sent_at", null)
    .in("status", ["scheduled", "confirmed"])
    .gte("start_at", now.toISOString())
    .lte("start_at", in24Hours.toISOString())
    .order("start_at", { ascending: true })
    .limit(100);

  if (error) {
    console.error("[cron/reminders-24h] query error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Error al consultar eventos pendientes.",
      },
      { status: 500 }
    );
  }

  const events = pendingEvents ?? [];
  if (events.length === 0) {
    return NextResponse.json({
      ok: true,
      checkedAt: now.toISOString(),
      candidates: 0,
      sent: 0,
      skipped: 0,
      zernioConfigured: isMessagingProviderConfigured(),
    });
  }

  if (!isMessagingProviderConfigured()) {
    return NextResponse.json({
      ok: true,
      checkedAt: now.toISOString(),
      candidates: events.length,
      sent: 0,
      skipped: events.length,
      zernioConfigured: false,
      notice:
        "ZERNIO_API_KEY no configurada. Los recordatorios 24h no se marcaron como enviados para preservar idempotencia.",
    });
  }

  let sentCount = 0;
  let skippedCount = 0;
  const errors: Array<{ eventId: string; reason: string }> = [];

  for (const event of events) {
    if (!event.contact_id) {
      skippedCount += 1;
      continue;
    }

    const [{ data: org }, { data: contact }, { data: channelConn }] =
      await Promise.all([
        admin
          .from("organizations")
          .select("timezone, default_region")
          .eq("id", event.organization_id)
          .maybeSingle(),
        admin
          .from("contacts")
          .select("full_name, phone, whatsapp_id")
          .eq("id", event.contact_id)
          .eq("organization_id", event.organization_id)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("channel_connections")
          .select("external_account_id")
          .eq("organization_id", event.organization_id)
          .eq("provider", "zernio")
          .eq("channel", "whatsapp")
          .eq("status", "active")
          .limit(1)
          .maybeSingle(),
      ]);

    const destination = contact?.whatsapp_id || contact?.phone;
    if (!contact || !destination) {
      skippedCount += 1;
      continue;
    }

    const orgTimezone = resolveOrganizationTimezone(
      org?.timezone,
      org?.default_region === "US" ? "US" : "AR"
    );
    const localStartLabel = formatDateTimeInTimezone(event.start_at, orgTimezone);

    const messageBody = `Hola ${contact.full_name}, te recordamos tu cita "${event.title}" programada para ${localStartLabel}. ¿Nos confirmas tu asistencia respondiendo este mensaje?`;

    const dispatch = await dispatchOutboundWhatsAppReminder({
      organizationId: event.organization_id,
      externalAccountId: channelConn?.external_account_id,
      recipientPhone: destination,
      recipientName: contact.full_name,
      messageBody,
    });

    if (!dispatch.sent) {
      skippedCount += 1;
      errors.push({
        eventId: event.id,
        reason: dispatch.reason ?? "Error desconocido al despachar mensaje",
      });
      continue;
    }

    // Marca idempotente con filtro explícito de organization_id
    const { error: markSentError } = await admin
      .from("calendar_events")
      .update({ reminder_24h_sent_at: new Date().toISOString() })
      .eq("id", event.id)
      .eq("organization_id", event.organization_id)
      .is("reminder_24h_sent_at", null);

    if (markSentError) {
      console.error(
        `[cron/reminders-24h] failed to mark reminder_24h_sent_at for event ${event.id}:`,
        markSentError
      );
      errors.push({
        eventId: event.id,
        reason: "Recordatorio despachado pero falló la marca de estado.",
      });
      continue;
    }

    await recordAuditLog(
      {
        organizationId: event.organization_id,
        actorType: "system",
        actorId: null,
        action: "calendar_event.reminder_24h_sent",
        entityType: "calendar_event",
        entityId: event.id,
        metadata: {
          contact_id: event.contact_id,
          timezone: orgTimezone,
          external_message_id: dispatch.externalMessageId ?? null,
        },
      },
      admin
    );

    sentCount += 1;
  }

  return NextResponse.json({
    ok: true,
    checkedAt: now.toISOString(),
    candidates: events.length,
    sent: sentCount,
    skipped: skippedCount,
    zernioConfigured: true,
    errors,
  });
}

export async function POST(request: NextRequest) {
  return handleRemindersCron(request);
}

export async function GET(request: NextRequest) {
  return handleRemindersCron(request);
}
