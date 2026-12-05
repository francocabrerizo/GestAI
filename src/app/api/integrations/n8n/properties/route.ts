import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditLog } from "@/shared/audit";
import { PERMISSIONS } from "@/shared/auth/permissions";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import {
  normalizeCurrency,
  normalizeRegion,
  type Json,
  type PropertyOperationType,
} from "@/shared/db/types";
import { deleteAsset, uploadAsset } from "@/shared/storage";
import {
  derivePropertyCategory,
  normalizeAreaUnit,
  normalizePropertyCategory,
  normalizePropertyType,
} from "@/features/properties/domain";
import {
  coerceExternalDraftRecord,
  formatPropertyCommercialShareText,
  getMissingPropertyIntakeFields,
  normalizePropertyIntakeToPayload,
  propertyIntakeDraftSchema,
  type PropertyIntakeMediaItem,
} from "@/features/properties/intake";

const ALLOWED_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "application/pdf",
]);
const MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function verifyN8nSecret(request: NextRequest): {
  configured: boolean;
  valid: boolean;
} {
  const expected = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!expected) {
    return { configured: false, valid: false };
  }

  const headerSecret = request.headers.get("x-n8n-secret")?.trim() ?? "";
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const provided = bearer || headerSecret;

  if (!provided) {
    return { configured: true, valid: false };
  }

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return { configured: true, valid: false };
  }

  return { configured: true, valid: crypto.timingSafeEqual(a, b) };
}

function normalizePhoneDigits(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/[^\d]/g, "");
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return true;
    }
  }

  return false;
}

function inferMimeType(
  explicitMime?: string,
  fileName?: string,
  fallbackHeader?: string | null
): string | null {
  const candidates = [explicitMime, fallbackHeader];
  for (const raw of candidates) {
    if (!raw) continue;
    const clean = raw.split(";")[0]?.trim().toLowerCase();
    if (clean && ALLOWED_MEDIA_MIMES.has(clean)) return clean;
  }

  const ext = fileName?.split(".").pop()?.trim().toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "avif") return "image/avif";
  if (ext === "pdf") return "application/pdf";
  return null;
}

function defaultExtensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/avif") return "avif";
  if (mime === "application/pdf") return "pdf";
  return "jpg";
}

async function resolveMediaBinary(
  item: PropertyIntakeMediaItem,
  index: number
): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string }> {
  if (item.base64) {
    let rawBase64 = item.base64.trim();
    let dataUrlMime: string | undefined;
    const dataUrlMatch = rawBase64.match(
      /^data:([a-zA-Z0-9/+.-]+);base64,([\s\S]+)$/
    );
    if (dataUrlMatch) {
      dataUrlMime = dataUrlMatch[1];
      rawBase64 = dataUrlMatch[2];
    }

    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.byteLength === 0) {
      throw new Error(`Archivo #${index + 1}: base64 vacío.`);
    }
    if (buffer.byteLength > MAX_MEDIA_BYTES) {
      throw new Error(`Archivo #${index + 1}: supera el límite de 15 MB.`);
    }

    const mimeType = inferMimeType(
      item.mimeType ?? dataUrlMime,
      item.filename,
      null
    );
    if (!mimeType) {
      throw new Error(
        `Archivo #${index + 1}: formato no admitido (solo JPG, PNG, WEBP, AVIF o PDF).`
      );
    }

    const fileName =
      item.filename?.trim() ||
      `whatsapp-photo-${index + 1}.${defaultExtensionForMime(mimeType)}`;

    return {
      bytes: new Uint8Array(buffer),
      mimeType,
      fileName,
    };
  }

  if (item.url) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(item.url);
    } catch {
      throw new Error(`Archivo #${index + 1}: URL inválida.`);
    }

    if (parsedUrl.protocol !== "https:") {
      throw new Error(
        `Archivo #${index + 1}: solo se permiten URLs HTTPS públicas.`
      );
    }
    if (isPrivateOrBlockedHost(parsedUrl.hostname)) {
      throw new Error(`Archivo #${index + 1}: host de descarga no permitido.`);
    }

    const response = await fetch(parsedUrl.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(
        `Archivo #${index + 1}: descarga fallida (HTTP ${response.status}).`
      );
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_MEDIA_BYTES) {
      throw new Error(`Archivo #${index + 1}: supera el límite de 15 MB.`);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      throw new Error(`Archivo #${index + 1}: archivo descargado vacío.`);
    }
    if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
      throw new Error(`Archivo #${index + 1}: supera el límite de 15 MB.`);
    }

    const urlFilename = parsedUrl.pathname.split("/").pop() || undefined;
    const mimeType = inferMimeType(
      item.mimeType,
      item.filename ?? urlFilename,
      response.headers.get("content-type")
    );
    if (!mimeType) {
      throw new Error(
        `Archivo #${index + 1}: tipo de archivo no admitido (solo JPG, PNG, WEBP, AVIF o PDF).`
      );
    }

    const fileName =
      item.filename?.trim() ||
      urlFilename ||
      `whatsapp-photo-${index + 1}.${defaultExtensionForMime(mimeType)}`;

    return {
      bytes: new Uint8Array(arrayBuffer),
      mimeType,
      fileName,
    };
  }

  throw new Error(`Archivo #${index + 1}: falta url o base64.`);
}

async function resolveActorAndOrg(params: {
  actorPhone?: string;
  actorEmail?: string;
  requestedOrgId?: string;
}): Promise<
  | {
      ok: true;
      user: {
        id: string;
        email: string;
        fullName: string;
        phone: string | null;
      };
      organization: {
        id: string;
        name: string;
        defaultRegion: "AR" | "US";
        defaultCurrency: "USD" | "ARS";
        timezone: string;
      };
    }
  | { ok: false; status: number; error: string; extra?: Record<string, unknown> }
> {
  const admin = createAdminSupabaseClient();

  if (params.requestedOrgId && !UUID_REGEX.test(params.requestedOrgId)) {
    return {
      ok: false,
      status: 400,
      error: "organization_id debe ser un UUID válido.",
    };
  }

  let matchedUsers: Array<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
  }> = [];

  if (params.actorEmail) {
    const cleanEmail = params.actorEmail.trim().toLowerCase();
    const { data: userRow } = await admin
      .from("users")
      .select("id, email, full_name, phone")
      .ilike("email", cleanEmail)
      .maybeSingle();

    if (userRow) {
      matchedUsers = [userRow];
    }
  } else if (params.actorPhone) {
    const targetDigits = normalizePhoneDigits(params.actorPhone);
    if (targetDigits.length < 7) {
      return {
        ok: false,
        status: 400,
        error: "actor_phone debe contener al menos 7 dígitos.",
      };
    }

    // Si viene organization_id, acotamos la búsqueda exclusivamente a miembros activos de esa org.
    let candidateUsers: Array<{
      id: string;
      email: string;
      full_name: string;
      phone: string | null;
    }> = [];

    if (params.requestedOrgId) {
      const { data: orgMembers } = await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", params.requestedOrgId)
        .eq("is_active", true);

      const memberUserIds = (orgMembers ?? []).map((m) => m.user_id);
      if (memberUserIds.length > 0) {
        const { data: usersRows } = await admin
          .from("users")
          .select("id, email, full_name, phone")
          .in("id", memberUserIds)
          .not("phone", "is", null);
        candidateUsers = usersRows ?? [];
      }
    } else {
      const { data: usersRows } = await admin
        .from("users")
        .select("id, email, full_name, phone")
        .not("phone", "is", null)
        .limit(500);
      candidateUsers = usersRows ?? [];
    }

    const exactMatches = candidateUsers.filter(
      (u) => normalizePhoneDigits(u.phone) === targetDigits
    );
    if (exactMatches.length > 0) {
      matchedUsers = exactMatches;
    } else if (targetDigits.length >= 10) {
      const tail10 = targetDigits.slice(-10);
      matchedUsers = candidateUsers.filter((u) => {
        const uDigits = normalizePhoneDigits(u.phone);
        return uDigits.length >= 10 && uDigits.slice(-10) === tail10;
      });
    }
  }

  if (matchedUsers.length === 0) {
    return {
      ok: false,
      status: 403,
      error:
        "No encontramos un usuario activo en Gest asociado al teléfono o correo indicado.",
    };
  }

  if (matchedUsers.length > 1) {
    return {
      ok: false,
      status: 409,
      error:
        "El teléfono coincide con más de un usuario. Envía actor_email u organization_id para desambiguar.",
    };
  }

  const actor = matchedUsers[0];

  let membershipQuery = admin
    .from("organization_members")
    .select("id, organization_id, role_id, is_active")
    .eq("user_id", actor.id)
    .eq("is_active", true);

  if (params.requestedOrgId) {
    membershipQuery = membershipQuery.eq(
      "organization_id",
      params.requestedOrgId
    );
  }

  const { data: memberships } = await membershipQuery;
  const activeMemberships = memberships ?? [];

  if (activeMemberships.length === 0) {
    return {
      ok: false,
      status: 403,
      error: "El usuario no posee una membresía activa en la organización.",
    };
  }

  if (activeMemberships.length > 1) {
    return {
      ok: false,
      status: 409,
      error:
        "El usuario pertenece a múltiples organizaciones. Envía organization_id explícitamente.",
      extra: {
        organization_ids: activeMemberships.map((m) => m.organization_id),
      },
    };
  }

  const membership = activeMemberships[0];
  const organizationId = membership.organization_id;

  // Validación RBAC estricta acotada al organizationId resuelto
  const [{ data: role }, { data: org }] = await Promise.all([
    admin
      .from("roles")
      .select("id, name, is_system_owner")
      .eq("id", membership.role_id)
      .eq("organization_id", organizationId)
      .maybeSingle(),
    admin
      .from("organizations")
      .select("id, name, default_region, default_currency, timezone")
      .eq("id", organizationId)
      .single(),
  ]);

  if (!role || !org) {
    return {
      ok: false,
      status: 403,
      error: "No se pudo verificar el rol u organización del usuario.",
    };
  }

  if (!role.is_system_owner) {
    const { data: permRow } = await admin
      .from("role_permissions")
      .select("permission_key")
      .eq("organization_id", organizationId)
      .eq("role_id", role.id)
      .eq("permission_key", PERMISSIONS.PROPERTIES_WRITE)
      .maybeSingle();

    if (!permRow) {
      return {
        ok: false,
        status: 403,
        error:
          "El usuario no tiene permiso para crear o publicar propiedades (properties:write).",
      };
    }
  }

  return {
    ok: true,
    user: {
      id: actor.id,
      email: actor.email,
      fullName: actor.full_name,
      phone: actor.phone,
    },
    organization: {
      id: org.id,
      name: org.name,
      defaultRegion: normalizeRegion(org.default_region),
      defaultCurrency: normalizeCurrency(org.default_currency),
      timezone: org.timezone,
    },
  };
}

export async function POST(request: NextRequest) {
  const secretCheck = verifyN8nSecret(request);
  if (!secretCheck.configured) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "N8N_WEBHOOK_SECRET no está configurado en el servidor para habilitar la integración de propiedades.",
      },
      { status: 503 }
    );
  }

  if (!secretCheck.valid) {
    return NextResponse.json(
      { ok: false, error: "Credencial de integración n8n inválida." },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Cuerpo JSON inválido." },
      { status: 400 }
    );
  }

  const mode = String(body.mode ?? "")
    .trim()
    .toLowerCase();
  if (mode !== "validate" && mode !== "publish") {
    return NextResponse.json(
      {
        ok: false,
        error: 'El campo "mode" es obligatorio y debe ser "validate" o "publish".',
      },
      { status: 400 }
    );
  }

  const actorPhone =
    typeof body.actor_phone === "string" && body.actor_phone.trim()
      ? body.actor_phone.trim()
      : undefined;
  const actorEmail =
    typeof body.actor_email === "string" && body.actor_email.trim()
      ? body.actor_email.trim()
      : undefined;
  const requestedOrgId =
    typeof body.organization_id === "string" && body.organization_id.trim()
      ? body.organization_id.trim()
      : undefined;

  if (!actorPhone && !actorEmail) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Debes enviar "actor_phone" o "actor_email" para identificar al agente/broker.',
      },
      { status: 400 }
    );
  }

  const resolved = await resolveActorAndOrg({
    actorPhone,
    actorEmail,
    requestedOrgId,
  });
  if (!resolved.ok) {
    return NextResponse.json(
      { ok: false, error: resolved.error, ...(resolved.extra ?? {}) },
      { status: resolved.status }
    );
  }

  const { user: actorUser, organization } = resolved;
  const organizationId = organization.id;
  const allowPriceOnRequest = body.allow_price_on_request === true;

  // Fusiona campos de `draft` (preferido) con fallback de nivel raíz para comodidad en n8n
  const rawDraftSource: Record<string, unknown> =
    body.draft && typeof body.draft === "object" && !Array.isArray(body.draft)
      ? { ...body, ...(body.draft as Record<string, unknown>) }
      : body;

  const coercedDraft = coerceExternalDraftRecord(rawDraftSource);
  const parsedDraft = propertyIntakeDraftSchema.safeParse(coercedDraft);

  if (!parsedDraft.success) {
    return NextResponse.json(
      {
        ok: false,
        mode,
        error:
          parsedDraft.error.issues[0]?.message ??
          "El borrador contiene campos con formato inválido.",
        issues: parsedDraft.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const missingFields = getMissingPropertyIntakeFields(coercedDraft, {
    allowPriceOnRequest,
  });

  const orgDefaults = {
    country: organization.defaultRegion,
    currency: organization.defaultCurrency,
  };

  let normalizedPayload;
  try {
    normalizedPayload = normalizePropertyIntakeToPayload(
      coercedDraft,
      orgDefaults
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        mode,
        error:
          err instanceof Error
            ? err.message
            : "No se pudo normalizar el borrador de la propiedad.",
      },
      { status: 400 }
    );
  }

  // MODO 1: VALIDATE (n8n consulta qué falta preguntar por WhatsApp)
  if (mode === "validate") {
    const derivedCategory = derivePropertyCategory(
      normalizedPayload.operationType,
      normalizedPayload.status
    );

    return NextResponse.json(
      {
        ok: true,
        mode: "validate",
        ready: missingFields.length === 0,
        missing_fields: missingFields,
        next_question: missingFields[0]?.question ?? null,
        normalized_preview: {
          title: normalizedPayload.title,
          property_type: normalizedPayload.propertyType,
          operation_type: normalizedPayload.operationType,
          status: normalizedPayload.status,
          category: derivedCategory,
          address_line: normalizedPayload.addressLine || null,
          neighborhood: normalizedPayload.neighborhood || null,
          city: normalizedPayload.city || null,
          country: normalizedPayload.country,
          price: normalizedPayload.price ?? null,
          expenses_amount: normalizedPayload.expensesAmount ?? null,
          currency: normalizedPayload.currency,
          rooms: normalizedPayload.rooms ?? null,
          bedrooms: normalizedPayload.bedrooms ?? null,
          bathrooms: normalizedPayload.bathrooms ?? null,
          total_area: normalizedPayload.totalArea ?? null,
          covered_area: normalizedPayload.coveredArea ?? null,
          area_unit: normalizedPayload.areaUnit,
          media_count: parsedDraft.data.media?.length ?? 0,
        },
        organization: {
          id: organization.id,
          name: organization.name,
        },
        actor: {
          id: actorUser.id,
          full_name: actorUser.fullName,
        },
      },
      { status: 200 }
    );
  }

  // MODO 2: PUBLISH
  const externalRequestId =
    typeof body.external_request_id === "string"
      ? body.external_request_id.trim()
      : "";

  if (!externalRequestId || externalRequestId.length > 120) {
    return NextResponse.json(
      {
        ok: false,
        mode: "publish",
        error:
          'Debes enviar "external_request_id" (1 a 120 caracteres) para garantizar idempotencia al publicar.',
      },
      { status: 400 }
    );
  }

  if (missingFields.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        mode: "publish",
        ready: false,
        error:
          "Faltan datos esenciales antes de publicar la propiedad en cartera.",
        missing_fields: missingFields,
        next_question: missingFields[0]?.question ?? null,
      },
      { status: 422 }
    );
  }

  const admin = createAdminSupabaseClient();
  const externalEventId = `n8n:property:${organizationId}:${externalRequestId}`;

  // Verificación de idempotencia en webhook_events (provider = 'generic')
  const { data: existingEvent } = await admin
    .from("webhook_events")
    .select("id, organization_id, processing_status, payload")
    .eq("provider", "generic")
    .eq("external_event_id", externalEventId)
    .maybeSingle();

  if (existingEvent) {
    if (
      existingEvent.processing_status === "processed" &&
      existingEvent.organization_id === organizationId
    ) {
      const storedPayload =
        existingEvent.payload &&
        typeof existingEvent.payload === "object" &&
        !Array.isArray(existingEvent.payload)
          ? (existingEvent.payload as Record<string, unknown>)
          : null;
      const storedResult =
        storedPayload?.result &&
        typeof storedPayload.result === "object" &&
        !Array.isArray(storedPayload.result)
          ? (storedPayload.result as Record<string, unknown>)
          : null;

      if (storedResult?.property_id) {
        return NextResponse.json(
          {
            ok: true,
            mode: "publish",
            idempotent_replay: true,
            property_id: storedResult.property_id,
            title: storedResult.title,
            summary_whatsapp: storedResult.summary_whatsapp,
            photos_uploaded: storedResult.photos_uploaded ?? 0,
            media_warnings: storedResult.media_warnings ?? [],
          },
          { status: 200 }
        );
      }
    }

    if (existingEvent.processing_status === "received") {
      return NextResponse.json(
        {
          ok: false,
          mode: "publish",
          error: "Esta solicitud ya está siendo procesada.",
        },
        { status: 409 }
      );
    }
  }

  let webhookEventId: string | null = null;
  if (existingEvent && existingEvent.processing_status === "failed") {
    const { data: resetRow } = await admin
      .from("webhook_events")
      .update({
        processing_status: "received",
        error_message: null,
        processed_at: null,
      })
      .eq("id", existingEvent.id)
      .eq("organization_id", organizationId)
      .select("id")
      .maybeSingle();
    webhookEventId = resetRow?.id ?? existingEvent.id;
  } else {
    const { data: createdEvent, error: eventInsertError } = await admin
      .from("webhook_events")
      .insert({
        organization_id: organizationId,
        provider: "generic",
        external_event_id: externalEventId,
        event_type: "n8n.property.publish",
        signature_valid: true,
        processing_status: "received",
        payload: {
          source: "n8n_whatsapp",
          external_request_id: externalRequestId,
          actor_user_id: actorUser.id,
        } as NonNullable<Json>,
      })
      .select("id")
      .single();

    if (eventInsertError) {
      if (eventInsertError.code === "23505") {
        return NextResponse.json(
          {
            ok: false,
            mode: "publish",
            error: "Solicitud duplicada detectada en curso.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          mode: "publish",
          error: `No se pudo registrar el evento de idempotencia: ${eventInsertError.message}`,
        },
        { status: 500 }
      );
    }
    webhookEventId = createdEvent.id;
  }

  const markEventFailed = async (message: string) => {
    if (!webhookEventId) return;
    await admin
      .from("webhook_events")
      .update({
        processing_status: "failed",
        error_message: message.slice(0, 500),
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId)
      .eq("organization_id", organizationId);
  };

  try {
    // Validar referencias opcionales dentro del mismo tenant (anti-leak cross-tenant)
    let safeOwnerContactId: string | null = null;
    if (normalizedPayload.ownerContactId) {
      const { data: ownerRow } = await admin
        .from("contacts")
        .select("id")
        .eq("id", normalizedPayload.ownerContactId)
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!ownerRow) {
        await markEventFailed(
          "owner_contact_id no pertenece a la organización."
        );
        return NextResponse.json(
          {
            ok: false,
            mode: "publish",
            error:
              "El propietario indicado (owner_contact_id) no pertenece a esta organización.",
          },
          { status: 400 }
        );
      }
      safeOwnerContactId = ownerRow.id;
    }

    let safeAssignedAgentId: string | null = actorUser.id;
    if (normalizedPayload.assignedAgentId) {
      const { data: agentMember } = await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", organizationId)
        .eq("user_id", normalizedPayload.assignedAgentId)
        .eq("is_active", true)
        .maybeSingle();

      if (!agentMember) {
        await markEventFailed(
          "assigned_agent_id no pertenece a la organización."
        );
        return NextResponse.json(
          {
            ok: false,
            mode: "publish",
            error:
              "El agente indicado (assigned_agent_id) no es miembro activo de esta organización.",
          },
          { status: 400 }
        );
      }
      safeAssignedAgentId = agentMember.user_id;
    }

    // Crear propiedad estrictamente bajo organizationId
    const { data: createdProperty, error: insertError } = await admin
      .from("properties")
      .insert({
        organization_id: organizationId,
        title: normalizedPayload.title,
        code: normalizedPayload.code || null,
        description: normalizedPayload.description || null,
        property_type: normalizedPayload.propertyType,
        operation_type: normalizedPayload.operationType,
        status: normalizedPayload.status,
        owner_contact_id: safeOwnerContactId,
        assigned_agent_id: safeAssignedAgentId,
        address_line: normalizedPayload.addressLine || null,
        neighborhood: normalizedPayload.neighborhood || null,
        city: normalizedPayload.city || null,
        state_province: normalizedPayload.stateProvince || null,
        country: normalizedPayload.country,
        price: normalizedPayload.price ?? null,
        expenses_amount: normalizedPayload.expensesAmount ?? null,
        currency: normalizedPayload.currency,
        rooms: normalizedPayload.rooms ?? null,
        bedrooms: normalizedPayload.bedrooms ?? null,
        bathrooms: normalizedPayload.bathrooms ?? null,
        total_area: normalizedPayload.totalArea ?? null,
        covered_area: normalizedPayload.coveredArea ?? null,
        area_unit: normalizedPayload.areaUnit,
      })
      .select(
        "id, title, property_type, operation_type, status, category, address_line, neighborhood, city, rooms, bedrooms, bathrooms, total_area, covered_area, area_unit, price, expenses_amount, currency, description"
      )
      .single();

    if (insertError || !createdProperty) {
      const errMsg = `No se pudo crear la propiedad: ${insertError?.message ?? "sin datos"}`;
      await markEventFailed(errMsg);
      return NextResponse.json(
        { ok: false, mode: "publish", error: errMsg },
        { status: 500 }
      );
    }

    // Descargar / decodificar y subir fotos recibidas en `media` vía src/shared/storage/index.ts
    const mediaItems = parsedDraft.data.media ?? [];
    let photosUploaded = 0;
    let hasCoverAssigned = false;
    const mediaWarnings: string[] = [];

    // Respetar bandera `isCover` ordenando primero la portada explícita si existe
    const orderedMedia = [
      ...mediaItems.filter((m) => m.isCover === true),
      ...mediaItems.filter((m) => m.isCover !== true),
    ];

    for (let i = 0; i < orderedMedia.length; i += 1) {
      const mediaItem = orderedMedia[i];
      try {
        const binary = await resolveMediaBinary(mediaItem, i);
        const uploaded = await uploadAsset({
          organizationId,
          folder: `properties/${createdProperty.id}`,
          fileName: binary.fileName,
          fileBody: binary.bytes,
          contentType: binary.mimeType,
        });

        const mediaType =
          binary.mimeType === "application/pdf" ? "document" : "image";
        const isCover = mediaType === "image" && !hasCoverAssigned;

        const { error: mediaInsertError } = await admin
          .from("property_media")
          .insert({
            organization_id: organizationId,
            property_id: createdProperty.id,
            storage_path: uploaded.storagePath,
            media_type: mediaType,
            mime_type: binary.mimeType,
            file_size_bytes: binary.bytes.byteLength,
            is_cover: isCover,
            sort_order: i,
            uploaded_by: actorUser.id,
          });

        if (mediaInsertError) {
          await deleteAsset(uploaded.storagePath).catch(() => {});
          mediaWarnings.push(
            `Archivo #${i + 1}: no se pudo registrar en base de datos.`
          );
          continue;
        }

        if (isCover) {
          hasCoverAssigned = true;
        }
        photosUploaded += 1;
      } catch (mediaErr) {
        mediaWarnings.push(
          mediaErr instanceof Error
            ? mediaErr.message
            : `Archivo #${i + 1}: error al procesar.`
        );
      }
    }

    const summaryWhatsapp = formatPropertyCommercialShareText({
      title: createdProperty.title,
      category: normalizePropertyCategory(createdProperty.category),
      propertyType: normalizePropertyType(createdProperty.property_type),
      addressLine: createdProperty.address_line,
      neighborhood: createdProperty.neighborhood,
      city: createdProperty.city,
      rooms: createdProperty.rooms,
      bedrooms: createdProperty.bedrooms,
      bathrooms: createdProperty.bathrooms,
      totalArea:
        createdProperty.total_area !== null
          ? Number(createdProperty.total_area)
          : null,
      coveredArea:
        createdProperty.covered_area !== null
          ? Number(createdProperty.covered_area)
          : null,
      areaUnit: normalizeAreaUnit(createdProperty.area_unit),
      price:
        createdProperty.price !== null ? Number(createdProperty.price) : null,
      expensesAmount:
        createdProperty.expenses_amount !== null
          ? Number(createdProperty.expenses_amount)
          : null,
      currency: normalizeCurrency(createdProperty.currency),
      description: createdProperty.description,
    });

    await recordAuditLog(
      {
        organizationId,
        actorType: "ai_agent",
        actorId: actorUser.id,
        action: "property.created",
        entityType: "property",
        entityId: createdProperty.id,
        metadata: {
          source: "n8n_whatsapp",
          external_request_id: externalRequestId,
          actor_email: actorUser.email,
          actor_phone: actorUser.phone,
          title: createdProperty.title,
          operation_type: createdProperty.operation_type as PropertyOperationType,
          status: createdProperty.status,
          category: createdProperty.category,
          photos_uploaded: photosUploaded,
        },
      },
      admin
    );

    const publishResult = {
      property_id: createdProperty.id,
      title: createdProperty.title,
      summary_whatsapp: summaryWhatsapp,
      photos_uploaded: photosUploaded,
      media_warnings: mediaWarnings,
    };

    if (webhookEventId) {
      await admin
        .from("webhook_events")
        .update({
          processing_status: "processed",
          processed_at: new Date().toISOString(),
          payload: {
            source: "n8n_whatsapp",
            external_request_id: externalRequestId,
            actor_user_id: actorUser.id,
            result: publishResult,
          } as NonNullable<Json>,
        })
        .eq("id", webhookEventId)
        .eq("organization_id", organizationId);
    }

    return NextResponse.json(
      {
        ok: true,
        mode: "publish",
        ...publishResult,
      },
      { status: 201 }
    );
  } catch (unexpectedErr) {
    const msg =
      unexpectedErr instanceof Error
        ? unexpectedErr.message
        : "Error inesperado al publicar propiedad desde n8n.";
    await markEventFailed(msg);
    return NextResponse.json(
      { ok: false, mode: "publish", error: msg },
      { status: 500 }
    );
  }
}
