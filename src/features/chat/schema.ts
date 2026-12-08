import { z } from "zod";
import { isValidIsoCalendarDate } from "@/shared/db/tenant-guards";

export const CHAT_CHANNELS = [
  "whatsapp",
  "instagram",
  "messenger",
  "portal",
  "telegram",
  "sms",
] as const;

export const CHAT_PROVIDERS = ["zernio", "generic"] as const;

const optionalUuid = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) =>
      val === undefined ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val),
    "Identificador UUID inválido."
  );

export const createConversationSchema = z.object({
  contactId: z.string().uuid("Selecciona un contacto válido."),
  channel: z.enum(CHAT_CHANNELS).default("whatsapp"),
  propertyId: optionalUuid,
  dealId: optionalUuid,
  initialMessage: z
    .string()
    .trim()
    .max(2000, "El mensaje inicial es demasiado largo.")
    .optional()
    .or(z.literal("")),
});

export const sendChatMessageSchema = z.object({
  conversationId: z.string().uuid("Conversación inválida."),
  body: z
    .string()
    .trim()
    .min(1, "Escribe un mensaje antes de enviar.")
    .max(4000, "El mensaje no puede superar los 4000 caracteres."),
});

export const toggleAiModeSchema = z.object({
  conversationId: z.string().uuid("Conversación inválida."),
  aiMode: z.enum(["ai_active", "human_takeover"]),
});

export const updateConversationUrgencySchema = z.object({
  conversationId: z.string().uuid("Conversación inválida."),
  urgency: z.enum(["urgent", "high", "normal"]),
});

export const assignConversationSchema = z.object({
  conversationId: z.string().uuid("Conversación inválida."),
  assignedTo: z.string().uuid("Agente inválido.").nullable(),
});

export const createChannelConnectionSchema = z.object({
  provider: z.enum(CHAT_PROVIDERS).default("zernio"),
  channel: z.enum(CHAT_CHANNELS),
  externalAccountId: z
    .string()
    .trim()
    .min(2, "Indica el identificador externo de cuenta o número.")
    .max(160),
  displayName: z
    .string()
    .trim()
    .min(2, "Indica un nombre visible para identificar el canal.")
    .max(120),
});

export const updateChannelConnectionStatusSchema = z.object({
  connectionId: z.string().uuid("Conexión inválida."),
  status: z.enum(["active", "paused", "disconnected"]),
});

export const scheduleVisitFromChatSchema = z
  .object({
    conversationId: z.string().uuid("Conversación inválida."),
    title: z
      .string()
      .trim()
      .min(2, "Escribe un título para la visita.")
      .max(180),
    date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
      .refine(isValidIsoCalendarDate, "La fecha seleccionada no existe en el calendario."),
    startTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Hora de inicio inválida."),
    endTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Hora de fin inválida."),
    propertyId: optionalUuid,
    reminder24hEnabled: z.boolean().default(true),
  })
  .refine((val) => val.endTime > val.startTime, {
    message: "La hora de fin debe ser posterior a la de inicio.",
    path: ["endTime"],
  });

export type CreateConversationInput = z.input<typeof createConversationSchema>;
export type CreateChannelConnectionInput = z.input<
  typeof createChannelConnectionSchema
>;
export type ScheduleVisitFromChatInput = z.input<
  typeof scheduleVisitFromChatSchema
>;
