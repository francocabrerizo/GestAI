import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { recordAuditLog } from "@/shared/audit";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
  type PermissionKey,
  type PermissionSubject,
} from "@/shared/auth/permissions";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import type { AiActionProposalRow, NonNullJson } from "@/shared/db/types";
import { MAX_MONEY_AMOUNT } from "@/shared/lib/money";
import {
  DEFAULT_TIMEZONE,
  getOrgDateParts,
  getOrgTodayIsoDate,
} from "@/shared/lib/dates";
import { sendOrganizationWebPush } from "@/shared/notifications/push";
import {
  buildCalendarProposalReasoning,
  getRouteContextLabel,
  mapCalendarRowsToConflicts,
  parseSchedulingPrompt,
} from "@/features/ai-copilot/domain";
import { getLlmConfigStatus, resolveLanguageModel } from "./provider";

export type AiQueryEntity =
  | "properties"
  | "contacts"
  | "deals"
  | "contracts"
  | "financial_entries"
  | "team";

export const AI_QUERY_ENTITY_LABELS: Record<AiQueryEntity, string> = {
  properties: "Propiedades",
  contacts: "Contactos",
  deals: "Embudo comercial",
  contracts: "Alquileres y contratos",
  financial_entries: "Facturación y caja",
  team: "Mi equipo",
};

export const AI_QUERY_ENTITY_PERMISSIONS: Record<
  AiQueryEntity,
  readonly PermissionKey[]
> = {
  properties: [PERMISSIONS.PROPERTIES_READ, PERMISSIONS.PROPERTIES_WRITE],
  contacts: [PERMISSIONS.CONTACTS_READ, PERMISSIONS.CONTACTS_WRITE],
  deals: [PERMISSIONS.DEALS_READ, PERMISSIONS.DEALS_WRITE],
  contracts: [PERMISSIONS.LEASES_READ, PERMISSIONS.LEASES_WRITE],
  financial_entries: [PERMISSIONS.BILLING_READ, PERMISSIONS.BILLING_WRITE],
  team: [PERMISSIONS.TEAM_MANAGE],
};

export function canAccessAiQueryEntity(
  subject: PermissionSubject,
  entity: AiQueryEntity
): boolean {
  if (entity === "team") {
    return (
      hasPermission(subject, PERMISSIONS.TEAM_MANAGE) ||
      subject.permissions.includes("team:read")
    );
  }
  return hasAnyPermission(subject, AI_QUERY_ENTITY_PERMISSIONS[entity]);
}

export function canAccessAiChatRead(subject: PermissionSubject): boolean {
  return hasAnyPermission(subject, [
    PERMISSIONS.CHAT_READ,
    PERMISSIONS.CHAT_WRITE,
  ]);
}

export function canAccessAiAction(
  subject: PermissionSubject,
  action:
    | "propose_calendar_event"
    | "propose_task_or_schedule"
    | "propose_property"
    | "propose_contact"
    | "propose_human_takeover"
): boolean {
  switch (action) {
    case "propose_calendar_event":
      return hasPermission(subject, PERMISSIONS.CALENDAR_WRITE);
    case "propose_task_or_schedule":
      return hasPermission(subject, PERMISSIONS.DASHBOARD_READ);
    case "propose_property":
      return hasPermission(subject, PERMISSIONS.PROPERTIES_WRITE);
    case "propose_contact":
      return hasPermission(subject, PERMISSIONS.CONTACTS_WRITE);
    case "propose_human_takeover":
      return hasPermission(subject, PERMISSIONS.CHAT_WRITE);
  }
}

export interface CopilotTurnInput {
  organizationId: string;
  organizationName: string;
  timezone: string;
  userId: string;
  userName: string;
  permissionSubject: PermissionSubject;
  pathname: string;
  prompt: string;
}

export interface CopilotTurnResult {
  answer: string;
  createdProposals: AiActionProposalRow[];
  usedLlm: boolean;
  provider: string;
  model: string;
}

async function insertProposal(params: {
  organizationId: string;
  userId: string;
  conversationId?: string | null;
  actionType: string;
  title: string;
  reasoning: string;
  payload: NonNullJson;
  pathname: string;
}): Promise<AiActionProposalRow> {
  const supabase = await createServerSupabaseClient();

  const { data: proposal, error } = await supabase
    .from("ai_action_proposals")
    .insert({
      organization_id: params.organizationId,
      requested_by_user_id: params.userId,
      conversation_id: params.conversationId ?? null,
      action_type: params.actionType,
      title: params.title,
      reasoning: params.reasoning,
      payload: params.payload,
      status: "pending",
    })
    .select("*")
    .single();

  if (error || !proposal) {
    throw new Error(
      `No se pudo crear la propuesta de IA: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "ai_agent",
      actorId: params.userId,
      action: "ai_proposal.created",
      entityType: "ai_action_proposal",
      entityId: proposal.id,
      metadata: {
        action_type: proposal.action_type,
        title: proposal.title,
        pathname: params.pathname,
      },
    },
    supabase
  );

  // Notificación Web Push no bloqueante para nuevas propuestas de Gest AI
  await sendOrganizationWebPush({
    organizationId: params.organizationId,
    payload: {
      title: "Nueva propuesta de Gest AI",
      body: proposal.title.slice(0, 140),
      url: "/ai",
    },
  }).catch(() => undefined);

  return proposal;
}

/**
 * Construye las 6 herramientas oficiales de Gest AI estrictamente bajo RLS
 * y RBAC por módulo (validando permisos reales del usuario antes de leer o proponer).
 * Ninguna herramienta muta tablas de negocio directamente: toda escritura
 * se registra en `ai_action_proposals` para confirmación humana explícita.
 */
export function buildGestAiTools(params: {
  organizationId: string;
  userId: string;
  permissionSubject: PermissionSubject;
  pathname: string;
  timezone: string;
  createdProposals: AiActionProposalRow[];
  getSupabaseClient?: typeof createServerSupabaseClient;
  insertProposalFn?: typeof insertProposal;
}) {
  const getClient = params.getSupabaseClient ?? createServerSupabaseClient;
  const createProposal = params.insertProposalFn ?? insertProposal;
  const { permissionSubject } = params;

  return {
    // TOOL 1: Consultar propiedades, contactos, contratos, cobranzas y equipo
    queryCrmData: tool({
      description:
        "Consulta datos reales de la inmobiliaria (propiedades, contactos, oportunidades/embudo, contratos de alquiler, movimientos financieros o miembros del equipo) respetando RLS y permisos RBAC por módulo.",
      inputSchema: z.object({
        entity: z.enum([
          "properties",
          "contacts",
          "deals",
          "contracts",
          "financial_entries",
          "team",
        ]),
        search: z.string().optional(),
        limit: z.number().int().min(1).max(20).optional().default(10),
      }),
      execute: async ({ entity, search, limit }) => {
        if (!canAccessAiQueryEntity(permissionSubject, entity)) {
          return {
            allowed: false,
            entity,
            count: 0,
            items: [],
            message: `Acceso denegado: tu rol no cuenta con permisos para consultar ${AI_QUERY_ENTITY_LABELS[entity]}.`,
          };
        }

        const supabase = await getClient();
        const term = search?.trim().toLowerCase() ?? "";

        if (entity === "properties") {
          const { data } = await supabase
            .from("properties")
            .select(
              "id, code, title, category, operation_type, status, price, currency, neighborhood, city"
            )
            .eq("organization_id", params.organizationId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(30);
          const rows = (data ?? []).filter(
            (r) =>
              !term ||
              `${r.title} ${r.code ?? ""} ${r.neighborhood ?? ""} ${r.city ?? ""}`
                .toLowerCase()
                .includes(term)
          );
          return { allowed: true, count: rows.length, items: rows.slice(0, limit) };
        }

        if (entity === "contacts") {
          const { data } = await supabase
            .from("contacts")
            .select(
              "id, full_name, phone, email, contact_roles, source_channel, budget_min, budget_max, currency"
            )
            .eq("organization_id", params.organizationId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(30);
          const rows = (data ?? []).filter(
            (r) =>
              !term ||
              `${r.full_name} ${r.phone ?? ""} ${r.email ?? ""}`
                .toLowerCase()
                .includes(term)
          );
          return { allowed: true, count: rows.length, items: rows.slice(0, limit) };
        }

        if (entity === "deals") {
          const { data } = await supabase
            .from("deals")
            .select(
              "id, title, stage, status, estimated_value, currency, assigned_to, next_step, last_status_note"
            )
            .eq("organization_id", params.organizationId)
            .is("deleted_at", null)
            .order("stage_changed_at", { ascending: false })
            .limit(30);
          const rows = (data ?? []).filter(
            (r) =>
              !term ||
              `${r.title} ${r.stage} ${r.next_step ?? ""}`
                .toLowerCase()
                .includes(term)
          );
          return { allowed: true, count: rows.length, items: rows.slice(0, limit) };
        }

        if (entity === "contracts") {
          const { data } = await supabase
            .from("contracts")
            .select(
              "id, status, monthly_rent, currency, start_date, end_date, adjustment_index, next_adjustment_date, owner_commission_pct"
            )
            .eq("organization_id", params.organizationId)
            .is("deleted_at", null)
            .order("end_date", { ascending: true })
            .limit(limit);
          return { allowed: true, count: (data ?? []).length, items: data ?? [] };
        }

        if (entity === "financial_entries") {
          const { data } = await supabase
            .from("financial_entries")
            .select(
              "id, entry_type, direction, status, amount, net_amount, currency, period_month, description"
            )
            .eq("organization_id", params.organizationId)
            .order("created_at", { ascending: false })
            .limit(limit);
          return { allowed: true, count: (data ?? []).length, items: data ?? [] };
        }

        // team
        const { data } = await supabase
          .from("organization_members")
          .select(
            "id, user_id, member_type, is_active, rating_avg, rating_count, users!organization_members_user_id_fkey(full_name, email), roles(name)"
          )
          .eq("organization_id", params.organizationId)
          .eq("is_active", true)
          .limit(limit);
        return { allowed: true, count: (data ?? []).length, items: data ?? [] };
      },
    }),

    // TOOL 2: Resumir conversaciones e historial de un lead / oportunidad
    summarizeLeadContext: tool({
      description:
        "Lee los mensajes recientes del Inbox Multicanal y el estado comercial de un contacto o conversación para generar un resumen ejecutivo o sugerencia de respuesta.",
      inputSchema: z.object({
        query: z.string().describe("Nombre del contacto o tema a buscar"),
      }),
      execute: async ({ query }) => {
        if (!canAccessAiChatRead(permissionSubject)) {
          return {
            allowed: false,
            found: false,
            message:
              "Acceso denegado: tu rol no cuenta con permisos para consultar el Inbox Multicanal.",
          };
        }

        const supabase = await getClient();
        const needle = query.trim().toLowerCase();

        const { data: conversations } = await supabase
          .from("conversations")
          .select(
            "id, channel, ai_mode, status, last_message_preview, last_message_at, contact_id, property_id, deal_id, contacts(full_name, phone, budget_min, budget_max, currency)"
          )
          .eq("organization_id", params.organizationId)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(20);

        const matched = (conversations ?? []).filter((c) => {
          const contact = Array.isArray(c.contacts)
            ? c.contacts[0]
            : c.contacts;
          const hay = `${contact?.full_name ?? ""} ${
            c.last_message_preview ?? ""
          }`.toLowerCase();
          return !needle || hay.includes(needle);
        });

        const top = matched[0];
        if (!top) {
          return {
            allowed: true,
            found: false,
            message: "No se encontraron conversaciones que coincidan.",
          };
        }

        const { data: msgs } = await supabase
          .from("messages")
          .select("direction, sender_type, sender_display_name, body, created_at")
          .eq("organization_id", params.organizationId)
          .eq("conversation_id", top.id)
          .order("created_at", { ascending: false })
          .limit(12);

        return {
          allowed: true,
          found: true,
          conversation: top,
          recentMessages: (msgs ?? []).reverse(),
        };
      },
    }),

    // TOOL 3: Verificar disponibilidad real en `calendar_events` y proponer visita
    proposeCalendarEvent: tool({
      description:
        "Verifica disponibilidad real en el calendario y crea una PROPUESTA aprobable (`ai_action_proposals`) para agendar una visita, reunión o vencimiento con aviso automático 24h.",
      inputSchema: z.object({
        title: z.string().min(2),
        description: z.string().optional().default(""),
        eventType: z
          .enum(["showing", "deadline", "meeting", "maintenance", "other"])
          .default("showing"),
        startAtIso: z
          .string()
          .describe("Fecha y hora de inicio en formato ISO 8601"),
        endAtIso: z
          .string()
          .describe("Fecha y hora de fin en formato ISO 8601"),
        dealId: z.string().uuid().optional(),
        propertyId: z.string().uuid().optional(),
        contactId: z.string().uuid().optional(),
      }),
      execute: async (input) => {
        if (!canAccessAiAction(permissionSubject, "propose_calendar_event")) {
          return {
            allowed: false,
            status: "denied",
            message:
              "Acceso denegado: tu rol no cuenta con permiso de escritura en Calendario.",
          };
        }

        const startDate = new Date(input.startAtIso);
        const endDate = new Date(input.endAtIso);
        if (
          Number.isNaN(startDate.getTime()) ||
          Number.isNaN(endDate.getTime()) ||
          endDate.getTime() <= startDate.getTime()
        ) {
          return {
            allowed: true,
            status: "invalid_input",
            message:
              "Las fechas/horas del evento son inválidas o la hora de fin no es posterior al inicio.",
          };
        }

        const startAtIso = startDate.toISOString();
        const endAtIso = endDate.toISOString();

        const supabase = await getClient();
        try {
          await assertOrganizationReferences(supabase, params.organizationId, {
            dealId: input.dealId ?? null,
            propertyId: input.propertyId ?? null,
            contactIds: [input.contactId ?? null],
          });
        } catch (err) {
          return {
            allowed: true,
            status: "invalid_input",
            message:
              err instanceof Error
                ? err.message
                : "Alguna referencia vinculada no pertenece a tu organización.",
          };
        }

        const { data: conflictRows } = await supabase
          .from("calendar_events")
          .select("id, title, start_at, end_at")
          .eq("organization_id", params.organizationId)
          .in("status", ["scheduled", "confirmed"])
          .lt("start_at", endAtIso)
          .gt("end_at", startAtIso);

        const conflicts = mapCalendarRowsToConflicts(conflictRows ?? []);
        const reasoning = buildCalendarProposalReasoning({
          startAtIso,
          endAtIso,
          conflicts,
          pathname: params.pathname,
          timezone: params.timezone,
        });

        const proposal = await createProposal({
          organizationId: params.organizationId,
          userId: params.userId,
          actionType: "create_calendar_event",
          title: input.title,
          reasoning,
          pathname: params.pathname,
          payload: {
            kind: "create_calendar_event",
            title: input.title,
            description: input.description,
            event_type: input.eventType,
            start_at: startAtIso,
            end_at: endAtIso,
            reminder_24h_enabled: true,
            deal_id: input.dealId ?? null,
            property_id: input.propertyId ?? null,
            contact_id: input.contactId ?? null,
            context_pathname: params.pathname,
            conflicts: conflicts.map((c) => ({
              id: c.id,
              title: c.title,
              start_at: c.start_at,
              end_at: c.end_at,
            })),
          },
        });

        params.createdProposals.push(proposal);
        return {
          allowed: true,
          proposalId: proposal.id,
          conflictsCount: conflicts.length,
          status: "pending_human_approval",
        };
      },
    }),

    // TOOL 4: Proponer tarea (`tasks`) o ítem en Cronograma diario (`daily_schedule_items`)
    proposeTaskOrSchedule: tool({
      description:
        "Crea una PROPUESTA aprobable para añadir una tarea pendiente con prioridad o una actividad al Cronograma diario de hoy.",
      inputSchema: z.object({
        target: z.enum(["task", "daily_schedule"]),
        title: z.string().min(2),
        description: z.string().optional().default(""),
        priority: z
          .enum(["urgent", "high", "medium", "low"])
          .optional()
          .default("medium"),
        scheduledTimeHHMM: z
          .string()
          .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
          .optional(),
      }),
      execute: async (input) => {
        if (!canAccessAiAction(permissionSubject, "propose_task_or_schedule")) {
          return {
            allowed: false,
            status: "denied",
            message:
              "Acceso denegado: tu rol no cuenta con permiso sobre el Dashboard operativo.",
          };
        }

        if (input.target === "task") {
          const proposal = await createProposal({
            organizationId: params.organizationId,
            userId: params.userId,
            actionType: "create_task",
            title: input.title,
            reasoning: `Propongo crear la tarea "${input.title}" con prioridad ${input.priority}. Requiere tu confirmación antes de guardarse.`,
            pathname: params.pathname,
            payload: {
              kind: "create_task",
              title: input.title,
              description: input.description,
              priority: input.priority,
              context_pathname: params.pathname,
            },
          });
          params.createdProposals.push(proposal);
          return {
            allowed: true,
            proposalId: proposal.id,
            status: "pending_human_approval",
          };
        }

        const today = getOrgTodayIsoDate(params.timezone);
        const proposal = await createProposal({
          organizationId: params.organizationId,
          userId: params.userId,
          actionType: "add_daily_schedule_item",
          title: input.title,
          reasoning: `Propongo sumar "${input.title}" al Cronograma diario de hoy (${today}) con etiqueta IA.`,
          pathname: params.pathname,
          payload: {
            kind: "add_daily_schedule_item",
            title: input.title,
            scheduled_date: today,
            scheduled_time: input.scheduledTimeHHMM
              ? `${input.scheduledTimeHHMM}:00`
              : null,
            source: "ai",
            context_pathname: params.pathname,
          },
        });
        params.createdProposals.push(proposal);
        return {
          allowed: true,
          proposalId: proposal.id,
          status: "pending_human_approval",
        };
      },
    }),

    // TOOL 5: Asistir en alta guiada de propiedad o contacto (vía propuesta aprobable)
    proposeCrmRecord: tool({
      description:
        "Propone el alta guiada de una nueva propiedad o un nuevo contacto en el CRM. Siempre crea una propuesta aprobable antes de persistir.",
      inputSchema: z.object({
        recordType: z.enum(["property", "contact"]),
        titleOrName: z.string().min(2),
        operationType: z.enum(["sale", "rent"]).optional().default("sale"),
        price: z.number().finite().nonnegative().max(MAX_MONEY_AMOUNT).optional(),
        currency: z.enum(["USD", "ARS"]).optional().default("USD"),
        neighborhood: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
        contactRoles: z
          .array(
            z.enum(["lead", "tenant", "owner", "buyer", "provider", "other"])
          )
          .optional()
          .default(["lead"]),
        notes: z.string().optional(),
      }),
      execute: async (input) => {
        if (input.recordType === "property") {
          if (!canAccessAiAction(permissionSubject, "propose_property")) {
            return {
              allowed: false,
              status: "denied",
              message:
                "Acceso denegado: tu rol no cuenta con permiso de escritura en Propiedades.",
            };
          }

          const proposal = await createProposal({
            organizationId: params.organizationId,
            userId: params.userId,
            actionType: "create_property",
            title: `Alta de propiedad: ${input.titleOrName}`,
            reasoning: `Propongo cargar la propiedad "${input.titleOrName}" (${input.operationType === "rent" ? "Alquiler" : "Venta"}${input.price ? `, ${input.currency} ${input.price}` : ""}). Confirma para guardarla en Mis propiedades.`,
            pathname: params.pathname,
            payload: {
              kind: "create_property",
              title: input.titleOrName,
              operation_type: input.operationType,
              status: "available",
              price: input.price ?? null,
              currency: input.currency,
              neighborhood: input.neighborhood ?? null,
              description: input.notes ?? null,
              context_pathname: params.pathname,
            },
          });
          params.createdProposals.push(proposal);
          return {
            allowed: true,
            proposalId: proposal.id,
            status: "pending_human_approval",
          };
        }

        if (!canAccessAiAction(permissionSubject, "propose_contact")) {
          return {
            allowed: false,
            status: "denied",
            message:
              "Acceso denegado: tu rol no cuenta con permiso de escritura en Contactos.",
          };
        }

        const proposal = await createProposal({
          organizationId: params.organizationId,
          userId: params.userId,
          actionType: "create_contact",
          title: `Alta de contacto: ${input.titleOrName}`,
          reasoning: `Propongo registrar al contacto "${input.titleOrName}" con rol(es) ${input.contactRoles.join(", ")}. Confirma para guardarlo en Contactos.`,
          pathname: params.pathname,
          payload: {
            kind: "create_contact",
            full_name: input.titleOrName,
            phone: input.phone ?? null,
            email: input.email ?? null,
            contact_roles: input.contactRoles,
            currency: input.currency,
            notes: input.notes ?? null,
            context_pathname: params.pathname,
          },
        });
        params.createdProposals.push(proposal);
        return {
          allowed: true,
          proposalId: proposal.id,
          status: "pending_human_approval",
        };
      },
    }),

    // TOOL 6: Proponer activación de Human Takeover en una conversación
    proposeHumanTakeover: tool({
      description:
        "Propone pausar el modo automático de IA y activar Human Takeover en una conversación del Inbox cuando el cliente requiere atención humana directa.",
      inputSchema: z.object({
        conversationId: z.string().uuid(),
        reason: z.string().min(3),
      }),
      execute: async ({ conversationId, reason }) => {
        if (!canAccessAiAction(permissionSubject, "propose_human_takeover")) {
          return {
            allowed: false,
            status: "denied",
            message:
              "Acceso denegado: tu rol no cuenta con permiso de escritura en el Inbox Multicanal.",
          };
        }

        const supabase = await getClient();
        try {
          await assertOrganizationReferences(supabase, params.organizationId, {
            conversationId,
          });
        } catch (err) {
          return {
            allowed: true,
            status: "invalid_input",
            message:
              err instanceof Error
                ? err.message
                : "La conversación seleccionada no pertenece a tu organización.",
          };
        }

        const proposal = await createProposal({
          organizationId: params.organizationId,
          userId: params.userId,
          conversationId,
          actionType: "enable_human_takeover",
          title: "Activar Human Takeover en conversación",
          reasoning: `Motivo: ${reason}. Al aprobar, Gest AI pausará respuestas automáticas en este hilo para atención humana directa.`,
          pathname: params.pathname,
          payload: {
            kind: "enable_human_takeover",
            conversation_id: conversationId,
            reason,
            context_pathname: params.pathname,
          },
        });
        params.createdProposals.push(proposal);
        return {
          allowed: true,
          proposalId: proposal.id,
          status: "pending_human_approval",
        };
      },
    }),
  };
}

/**
 * Fallback honesto cuando `LLM_API_KEY` no está configurada:
 * Ejecuta consultas reales de lectura en Supabase bajo RLS y crea propuestas reales
 * en `ai_action_proposals` para intenciones detectables de agenda, tareas o altas.
 */
async function runDeterministicRlsFallback(
  input: CopilotTurnInput,
  config: { provider: string; model: string }
): Promise<CopilotTurnResult> {
  const supabase = await createServerSupabaseClient();
  const lower = input.prompt.toLowerCase();
  const createdProposals: AiActionProposalRow[] = [];
  const subject = input.permissionSubject;

  // Consultas de lectura directa respetando RBAC por módulo
  const isReadOnlyQuestion =
    /cuant|cuánt|resum|analiz|disponib|cartera|propiedad|contrato|embudo|alquiler|equipo|chat|factur|caja|quién|quien|cuál|cual/.test(
      lower
    ) && !/agend|program|sumar al cronograma|crear tarea|nueva tarea/.test(lower);

  if (isReadOnlyQuestion) {
    const allowProps = canAccessAiQueryEntity(subject, "properties");
    const allowDeals = canAccessAiQueryEntity(subject, "deals");
    const allowContracts = canAccessAiQueryEntity(subject, "contracts");
    const allowTeam = canAccessAiQueryEntity(subject, "team");
    const allowChat = canAccessAiChatRead(subject);

    const [propsRes, dealsRes, contractsRes, membersRes, convsRes] =
      await Promise.all([
        allowProps
          ? supabase
              .from("properties")
              .select("id, category", { count: "exact" })
              .eq("organization_id", input.organizationId)
              .is("deleted_at", null)
          : Promise.resolve(null),
        allowDeals
          ? supabase
              .from("deals")
              .select("id, stage, assigned_to")
              .eq("organization_id", input.organizationId)
              .is("deleted_at", null)
          : Promise.resolve(null),
        allowContracts
          ? supabase
              .from("contracts")
              .select("id, status, monthly_rent, currency")
              .eq("organization_id", input.organizationId)
              .is("deleted_at", null)
          : Promise.resolve(null),
        allowTeam
          ? supabase
              .from("organization_members")
              .select(
                "id, rating_avg, users!organization_members_user_id_fkey(full_name)"
              )
              .eq("organization_id", input.organizationId)
              .eq("is_active", true)
          : Promise.resolve(null),
        allowChat
          ? supabase
              .from("conversations")
              .select("id, ai_mode, unread_count")
              .eq("organization_id", input.organizationId)
              .eq("status", "open")
          : Promise.resolve(null),
      ]);

    const lines: string[] = [
      `Resumen real de ${input.organizationName} (desde ${getRouteContextLabel(input.pathname)}):`,
    ];

    if (allowProps && propsRes) {
      lines.push(`• Propiedades activas: ${propsRes.count ?? 0}`);
    }
    if (allowDeals && dealsRes) {
      const deals = dealsRes.data ?? [];
      const unassignedDeals = deals.filter((d) => !d.assigned_to).length;
      lines.push(
        `• Oportunidades en embudo: ${deals.length} (${unassignedDeals} sin asignar)`
      );
    }
    if (allowContracts && contractsRes) {
      const activeContracts = (contractsRes.data ?? []).filter(
        (c) => c.status === "active" || c.status === "expiring"
      );
      lines.push(`• Contratos de alquiler vigentes: ${activeContracts.length}`);
    }
    if (allowTeam && membersRes) {
      lines.push(
        `• Miembros activos del equipo: ${(membersRes.data ?? []).length}`
      );
    }
    if (allowChat && convsRes) {
      lines.push(
        `• Conversaciones abiertas en Inbox: ${(convsRes.data ?? []).length}`
      );
    }

    if (lines.length === 1) {
      lines.push(
        "• Tu rol actual no cuenta con permisos de lectura habilitados para los módulos consultados."
      );
    }

    lines.push(
      "",
      `Nota: LLM_API_KEY no está configurada aún en servidor (${config.provider}/${config.model}). Configúrala en .env.local para respuestas conversacionales abiertas con las 6 tools.`
    );

    return {
      answer: lines.join("\n"),
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  // Crear tarea explícita
  if (/crear tarea|nueva tarea|asignar tarea|recordarme/.test(lower)) {
    if (!canAccessAiAction(subject, "propose_task_or_schedule")) {
      return {
        answer:
          "Tu rol no cuenta con permisos para proponer tareas operativas en el Dashboard.",
        createdProposals,
        usedLlm: false,
        provider: config.provider,
        model: config.model,
      };
    }

    const cleanTitle = input.prompt
      .replace(/^(crear tarea|nueva tarea|asignar tarea|recordarme)\s*:?\s*/i, "")
      .trim();
    const priority = /urgente/.test(lower)
      ? "urgent"
      : /alta|importante/.test(lower)
        ? "high"
        : "medium";
    const proposal = await insertProposal({
      organizationId: input.organizationId,
      userId: input.userId,
      actionType: "create_task",
      title: cleanTitle || input.prompt.slice(0, 90),
      reasoning: `Propuesta creada en modo local (sin LLM_API_KEY). Al aprobar se creará la tarea con prioridad "${priority}".`,
      pathname: input.pathname,
      payload: {
        kind: "create_task",
        title: cleanTitle || input.prompt.slice(0, 90),
        description: `Solicitado desde ${getRouteContextLabel(input.pathname)}`,
        priority,
        context_pathname: input.pathname,
      },
    });
    createdProposals.push(proposal);
    return {
      answer: `${proposal.reasoning} (Configura LLM_API_KEY para activar ${config.provider}/${config.model}).`,
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  // Alta guiada de propiedad o contacto
  if (/nueva propiedad|cargar propiedad|alta de propiedad|registrar propiedad/.test(lower)) {
    if (!canAccessAiAction(subject, "propose_property")) {
      return {
        answer:
          "Tu rol no cuenta con permiso de escritura en Propiedades para proponer altas.",
        createdProposals,
        usedLlm: false,
        provider: config.provider,
        model: config.model,
      };
    }

    const title = input.prompt
      .replace(/.*?(propiedad)\s*:?\s*/i, "")
      .trim() || "Nueva propiedad asistida";
    const operationType = /alquil/.test(lower) ? "rent" : "sale";
    const proposal = await insertProposal({
      organizationId: input.organizationId,
      userId: input.userId,
      actionType: "create_property",
      title: `Alta de propiedad: ${title.slice(0, 80)}`,
      reasoning:
        "Propuesta de alta guiada lista para revisión humana. Al aprobar se creará en Mis propiedades.",
      pathname: input.pathname,
      payload: {
        kind: "create_property",
        title: title.slice(0, 120),
        operation_type: operationType,
        status: "available",
        price: null,
        currency: "USD",
        neighborhood: null,
        description: input.prompt,
        context_pathname: input.pathname,
      },
    });
    createdProposals.push(proposal);
    return {
      answer: proposal.reasoning ?? "Propuesta de propiedad creada.",
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  if (/nuevo contacto|registrar contacto|alta de contacto/.test(lower)) {
    if (!canAccessAiAction(subject, "propose_contact")) {
      return {
        answer:
          "Tu rol no cuenta con permiso de escritura en Contactos para proponer altas.",
        createdProposals,
        usedLlm: false,
        provider: config.provider,
        model: config.model,
      };
    }

    const name =
      input.prompt.replace(/.*?(contacto)\s*:?\s*/i, "").trim() ||
      "Nuevo contacto";
    const proposal = await insertProposal({
      organizationId: input.organizationId,
      userId: input.userId,
      actionType: "create_contact",
      title: `Alta de contacto: ${name.slice(0, 80)}`,
      reasoning:
        "Propuesta de alta guiada lista para revisión humana. Al aprobar se creará en Contactos.",
      pathname: input.pathname,
      payload: {
        kind: "create_contact",
        full_name: name.slice(0, 120),
        phone: null,
        email: null,
        contact_roles: ["lead"],
        currency: "USD",
        notes: input.prompt,
        context_pathname: input.pathname,
      },
    });
    createdProposals.push(proposal);
    return {
      answer: proposal.reasoning ?? "Propuesta de contacto creada.",
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  // Por defecto: agenda / cronograma diario con verificación real de choques
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const intent = parseSchedulingPrompt(input.prompt, input.pathname, tz);
  if (intent.actionType === "add_daily_schedule_item") {
    if (!canAccessAiAction(subject, "propose_task_or_schedule")) {
      return {
        answer:
          "Tu rol no cuenta con permisos para proponer ítems en el Cronograma diario.",
        createdProposals,
        usedLlm: false,
        provider: config.provider,
        model: config.model,
      };
    }

    const proposal = await insertProposal({
      organizationId: input.organizationId,
      userId: input.userId,
      actionType: "add_daily_schedule_item",
      title: intent.title,
      reasoning: `Propongo sumar esta actividad al cronograma diario de hoy (${intent.scheduledDate}) con etiqueta IA. Requiere tu aprobación.`,
      pathname: input.pathname,
      payload: {
        kind: "add_daily_schedule_item",
        title: intent.title,
        scheduled_date: intent.scheduledDate,
        scheduled_time: intent.scheduledTime,
        source: "ai",
        context_pathname: input.pathname,
      },
    });
    createdProposals.push(proposal);
    return {
      answer: proposal.reasoning ?? "Propuesta de cronograma creada.",
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  if (!canAccessAiAction(subject, "propose_calendar_event")) {
    return {
      answer:
        "Tu rol no cuenta con permiso de escritura en Calendario para proponer visitas o eventos.",
      createdProposals,
      usedLlm: false,
      provider: config.provider,
      model: config.model,
    };
  }

  const startAtIso = intent.startAt.toISOString();
  const endAtIso = intent.endAt.toISOString();
  const { data: conflictRows } = await supabase
    .from("calendar_events")
    .select("id, title, start_at, end_at")
    .eq("organization_id", input.organizationId)
    .in("status", ["scheduled", "confirmed"])
    .lt("start_at", endAtIso)
    .gt("end_at", startAtIso);
  const conflicts = mapCalendarRowsToConflicts(conflictRows ?? []);

  const reasoning = buildCalendarProposalReasoning({
    startAtIso,
    endAtIso,
    conflicts,
    pathname: input.pathname,
    timezone: tz,
  });

  const proposal = await insertProposal({
    organizationId: input.organizationId,
    userId: input.userId,
    actionType: "create_calendar_event",
    title: intent.title,
    reasoning,
    pathname: input.pathname,
    payload: {
      kind: "create_calendar_event",
      title: intent.title,
      description: intent.description,
      event_type: intent.eventType,
      start_at: startAtIso,
      end_at: endAtIso,
      reminder_24h_enabled: true,
      context_pathname: input.pathname,
      conflicts: conflicts.map((c) => ({
        id: c.id,
        title: c.title,
        start_at: c.start_at,
        end_at: c.end_at,
      })),
    },
  });

  createdProposals.push(proposal);
  return {
    answer: `${reasoning}\n\n(Modo local activo porque LLM_API_KEY aún no está configurada.)`,
    createdProposals,
    usedLlm: false,
    provider: config.provider,
    model: config.model,
  };
}

export async function runGestAiCopilotTurn(
  input: CopilotTurnInput
): Promise<CopilotTurnResult> {
  const config = getLlmConfigStatus();
  const resolved = resolveLanguageModel();

  if (!resolved) {
    return runDeterministicRlsFallback(input, config);
  }

  const tz = input.timezone || DEFAULT_TIMEZONE;
  const createdProposals: AiActionProposalRow[] = [];
  const tools = buildGestAiTools({
    organizationId: input.organizationId,
    userId: input.userId,
    permissionSubject: input.permissionSubject,
    pathname: input.pathname,
    timezone: tz,
    createdProposals,
  });

  const now = new Date();
  const localNow = getOrgDateParts(tz, now);
  const systemPrompt = [
    `Eres Gest AI, copiloto interno y mano derecha del broker de "${input.organizationName}".`,
    `Usuario actual: ${input.userName}. Pantalla activa: ${getRouteContextLabel(input.pathname)} (${input.pathname}).`,
    `Zona horaria de la organización: ${tz}. Fecha y hora local actual: ${localNow.isoDate} ${localNow.hhmm} (UTC ISO: ${now.toISOString()}).`,
    `Idioma: español claro, cercano y profesional.`,
    `REGLAS CRÍTICAS:`,
    `1. Nunca inventes datos ni cifras: usa siempre tus herramientas (queryCrmData, summarizeLeadContext) para consultar PostgreSQL real.`,
    `2. Nunca prometas que ya guardaste una visita, tarea, propiedad o contacto directamente: toda escritura pasa por una propuesta aprobable (` +
      `proposeCalendarEvent, proposeTaskOrSchedule, proposeCrmRecord, proposeHumanTakeover) que el usuario confirma con un clic.`,
    `3. Respeta estrictamente los permisos RBAC del usuario: si una herramienta devuelve allowed: false, explica con transparencia que su rol no tiene acceso a ese módulo sin especular datos restringidos.`,
    `4. Responde de forma concisa y accionable.`,
  ].join("\n");

  try {
    const result = await generateText({
      model: resolved.model,
      system: systemPrompt,
      prompt: input.prompt,
      tools,
      stopWhen: stepCountIs(5),
    });

    return {
      answer:
        result.text.trim() ||
        (createdProposals.length > 0
          ? "Listo, generé la propuesta correspondiente para tu confirmación."
          : "Consulta procesada."),
      createdProposals,
      usedLlm: true,
      provider: resolved.provider,
      model: resolved.modelId,
    };
  } catch (error) {
    const fallback = await runDeterministicRlsFallback(input, config);
    const reason =
      error instanceof Error ? error.message : "Error al contactar el proveedor LLM";
    return {
      ...fallback,
      answer: `${fallback.answer}\n\n[Fallback automático tras error del proveedor LLM: ${reason.slice(0, 180)}]`,
    };
  }
}
