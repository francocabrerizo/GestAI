import type { Currency } from "@/shared/db/types";
import { normalizeSearchText } from "@/shared/lib/search";

export type ChatChannel =
  | "whatsapp"
  | "instagram"
  | "messenger"
  | "portal"
  | "telegram"
  | "sms";

export type ChatAiMode = "ai_active" | "human_takeover";
export type ChatUrgency = "urgent" | "high" | "normal";
export type ChatDeliveryStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export interface ChannelMeta {
  key: ChatChannel;
  label: string;
  badgeClass: string;
}

export const CHANNEL_META: Record<ChatChannel, ChannelMeta> = {
  whatsapp: {
    key: "whatsapp",
    label: "WhatsApp",
    badgeClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300",
  },
  instagram: {
    key: "instagram",
    label: "Instagram",
    badgeClass:
      "border-pink-500/25 bg-pink-500/12 text-pink-700 dark:border-pink-400/25 dark:bg-pink-400/12 dark:text-pink-300",
  },
  messenger: {
    key: "messenger",
    label: "Messenger",
    badgeClass:
      "border-sky-500/25 bg-sky-500/12 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/12 dark:text-sky-300",
  },
  portal: {
    key: "portal",
    label: "Portal",
    badgeClass:
      "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
  },
  telegram: {
    key: "telegram",
    label: "Telegram",
    badgeClass:
      "border-cyan-500/25 bg-cyan-500/12 text-cyan-700 dark:border-cyan-400/25 dark:bg-cyan-400/12 dark:text-cyan-300",
  },
  sms: {
    key: "sms",
    label: "SMS",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-zinc-300",
  },
};

export const CHAT_URGENCY_META: Record<
  ChatUrgency,
  { label: string; badgeClass: string; dotClass: string; rank: number }
> = {
  urgent: {
    label: "Urgente",
    badgeClass:
      "border-red-500/30 bg-red-500/12 text-red-700 dark:border-red-400/30 dark:bg-red-500/14 dark:text-red-300",
    dotClass: "bg-red-500 dark:bg-red-400",
    rank: 3,
  },
  high: {
    label: "Alta",
    badgeClass:
      "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/14 dark:text-amber-300",
    dotClass: "bg-amber-500 dark:bg-amber-400",
    rank: 2,
  },
  normal: {
    label: "Normal",
    badgeClass:
      "border-zinc-300/80 bg-zinc-200/60 text-zinc-700 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-zinc-300",
    dotClass: "bg-zinc-400 dark:bg-zinc-500",
    rank: 1,
  },
};

export const DELIVERY_STATUS_LABELS: Record<ChatDeliveryStatus, string> = {
  queued: "Guardado en CRM (envío Zernio pendiente)",
  sent: "Enviado",
  delivered: "Entregado",
  read: "Leído",
  failed: "Error de envío",
};

export function normalizeChatChannel(
  value: string | null | undefined
): ChatChannel {
  if (
    value === "whatsapp" ||
    value === "instagram" ||
    value === "messenger" ||
    value === "portal" ||
    value === "telegram" ||
    value === "sms"
  ) {
    return value;
  }
  return "whatsapp";
}

export function normalizeChatAiMode(
  value: string | null | undefined
): ChatAiMode {
  return value === "human_takeover" ? "human_takeover" : "ai_active";
}

export function normalizeChatUrgency(
  value: string | null | undefined
): ChatUrgency {
  if (value === "urgent" || value === "high" || value === "normal") {
    return value;
  }
  return "normal";
}

export function normalizeDeliveryStatus(
  value: string | null | undefined
): ChatDeliveryStatus {
  if (
    value === "queued" ||
    value === "sent" ||
    value === "delivered" ||
    value === "read" ||
    value === "failed"
  ) {
    return value;
  }
  return "sent";
}

export type ChatContentType =
  | "text"
  | "image"
  | "document"
  | "audio"
  | "template";

export function normalizeChatContentType(
  value: string | null | undefined
): ChatContentType {
  if (
    value === "text" ||
    value === "image" ||
    value === "document" ||
    value === "audio" ||
    value === "template"
  ) {
    return value;
  }
  return "text";
}

const URGENT_KEYWORDS = [
  "urgente",
  "emergencia",
  "inundacion",
  "perdida de gas",
  "olor a gas",
  "sin agua",
  "sin luz",
  "cortocircuito",
  "rompio",
  "emergente",
  "ahora mismo",
  "hoy mismo",
  "desalojo",
  "reclamo grave",
  "transferi mal",
];

const HIGH_KEYWORDS = [
  "reservar",
  "reserva",
  "sena",
  "senar",
  "quiero visitar",
  "visita hoy",
  "visita manana",
  "oferta",
  "propuesta",
  "efectivo",
  "contado",
  "comprobante",
  "transferencia",
  "garantia",
  "firmar",
  "contrato",
  "cuando podemos ver",
  "me interesa mucho",
];

/**
 * Clasificador determinista de urgencia IA para conversaciones entrantes
 * (complementa al LLM cuando no hay LLM_API_KEY o como primera señal inmediata en webhook).
 */
export function classifyChatUrgencyFromMessage(text: string): {
  urgency: ChatUrgency;
  reason: string | null;
} {
  const normalized = normalizeSearchText(text);
  if (!normalized) {
    return { urgency: "normal", reason: null };
  }

  for (const kw of URGENT_KEYWORDS) {
    if (normalized.includes(kw)) {
      return {
        urgency: "urgent",
        reason: `Detectado término urgente ("${kw}")`,
      };
    }
  }

  for (const kw of HIGH_KEYWORDS) {
    if (normalized.includes(kw)) {
      return {
        urgency: "high",
        reason: `Intención comercial o gestión prioritaria ("${kw}")`,
      };
    }
  }

  return { urgency: "normal", reason: null };
}

/**
 * Mantiene el nivel más alto cuando ingresa un nuevo mensaje en un hilo abierto.
 */
export function mergeEscalatedUrgency(
  current: ChatUrgency,
  incoming: ChatUrgency
): ChatUrgency {
  return CHAT_URGENCY_META[incoming].rank >= CHAT_URGENCY_META[current].rank
    ? incoming
    : current;
}

/**
 * Calcula desde cuándo espera respuesta una conversación:
 * si el último mensaje es entrante del contacto, devuelve la fecha del primer mensaje
 * de esa ráfaga entrante sin responder (verdadero orden FIFO).
 */
export function computeAwaitingReplySince(params: {
  status: string;
  unreadCount: number;
  lastMessageAt: string | null;
  messages: ReadonlyArray<{ direction: "inbound" | "outbound"; createdAt: string }>;
}): string | null {
  if (params.status !== "open") return null;

  if (params.messages.length > 0) {
    const last = params.messages[params.messages.length - 1];
    if (last.direction === "inbound") {
      let oldestUnanswered = last.createdAt;
      for (let i = params.messages.length - 2; i >= 0; i -= 1) {
        if (params.messages[i].direction === "inbound") {
          oldestUnanswered = params.messages[i].createdAt;
        } else {
          break;
        }
      }
      return oldestUnanswered;
    }
    return null;
  }

  if (params.unreadCount > 0 && params.lastMessageAt) {
    return params.lastMessageAt;
  }

  return null;
}

/**
 * Ordenamiento FIFO estricto para Inbox:
 * 1. Arriba: hilos abiertos esperando respuesta (el que llegó primero y espera hace más tiempo va #1).
 * 2. Debajo: hilos ya respondidos, ordenados por última actividad más reciente (DESC).
 */
export function sortConversationsFifo<
  T extends {
    id: string;
    awaitingReplySince: string | null;
    lastMessageAt: string | null;
  },
>(conversations: readonly T[]): T[] {
  return [...conversations].sort((a, b) => {
    const aWaiting = a.awaitingReplySince !== null;
    const bWaiting = b.awaitingReplySince !== null;

    if (aWaiting && !bWaiting) return -1;
    if (!aWaiting && bWaiting) return 1;

    if (aWaiting && bWaiting) {
      const aMs = Date.parse(a.awaitingReplySince!) || 0;
      const bMs = Date.parse(b.awaitingReplySince!) || 0;
      if (aMs !== bMs) return aMs - bMs; // FIFO: más antiguo esperando primero
      return a.id.localeCompare(b.id);
    }

    const aLast = a.lastMessageAt ? Date.parse(a.lastMessageAt) || 0 : 0;
    const bLast = b.lastMessageAt ? Date.parse(b.lastMessageAt) || 0 : 0;
    if (aLast !== bLast) return bLast - aLast; // Ya respondidos: más reciente primero
    return a.id.localeCompare(b.id);
  });
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  direction: "inbound" | "outbound";
  senderType: "contact" | "user" | "ai_agent" | "system";
  senderDisplayName: string;
  contentType: ChatContentType;
  hasMedia: boolean;
  mediaFileName: string | null;
  body: string;
  deliveryStatus: ChatDeliveryStatus;
  createdAt: string;
}

export interface ChatConversationItem {
  id: string;
  channel: ChatChannel;
  provider: "zernio" | "generic";
  externalThreadId: string;
  aiMode: ChatAiMode;
  aiUrgency: ChatUrgency;
  aiUrgencyReason: string | null;
  awaitingReplySince: string | null;
  status: string;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  aiSuggestedReply: string | null;
  assignedTo: string | null;
  assignedAgentName: string | null;
  propertyId: string | null;
  propertyTitle: string | null;
  propertyCode: string | null;
  dealId: string | null;
  contact: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    sourceChannel: string;
    budgetMin: number | null;
    budgetMax: number | null;
    currency: Currency;
    tags: string[];
    roles: string[];
    notes: string | null;
  };
  messages: ChatMessageItem[];
}

export interface ChannelConnectionView {
  id: string;
  provider: "zernio" | "generic";
  channel: ChatChannel;
  externalAccountId: string;
  displayName: string | null;
  status: "active" | "paused" | "disconnected";
  createdAt: string;
}

export interface ChatSelectOption {
  id: string;
  label: string;
  secondary?: string | null;
}

export interface ChatWorkspaceData {
  conversations: ChatConversationItem[];
  channelConnections: ChannelConnectionView[];
  contacts: ChatSelectOption[];
  properties: ChatSelectOption[];
  agents: ChatSelectOption[];
  zernioConfigured: boolean;
  zernioWebhookConfigured: boolean;
  canWrite: boolean;
  canManageChannels: boolean;
  canWriteCalendar: boolean;
  organizationTimezone: string;
  todayIso: string;
}
