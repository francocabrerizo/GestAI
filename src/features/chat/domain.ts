import type { Currency } from "@/shared/db/types";

export type ChatChannel =
  | "whatsapp"
  | "instagram"
  | "messenger"
  | "portal"
  | "telegram"
  | "sms";

export type ChatAiMode = "ai_active" | "human_takeover";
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
      "border-amber-500/25 bg-amber-500/12 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/12 dark:text-amber-300",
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

export const DELIVERY_STATUS_LABELS: Record<ChatDeliveryStatus, string> = {
  queued: "Guardado en CRM (envío Zernio pendiente)",
  sent: "Enviado",
  delivered: "Entregado",
  read: "Leído",
  failed: "Error de envío",
};

export const QUICK_REPLIES: readonly { id: string; label: string; text: string }[] = [
  {
    id: "availability",
    label: "Confirmar disponibilidad",
    text: "¡Hola! La propiedad sigue disponible. ¿Te gustaría coordinar una visita esta semana?",
  },
  {
    id: "requirements",
    label: "Requisitos alquiler",
    text: "Para avanzar con el alquiler necesitamos recibos de ingresos o demostración de fondos, DNI y garantía propietaria o seguro de caución.",
  },
  {
    id: "visit_slots",
    label: "Proponer horarios",
    text: "Tengo disponibilidad mañana por la mañana (10:30) o por la tarde (17:00). ¿Cuál horario te queda mejor?",
  },
  {
    id: "followup",
    label: "Seguimiento amable",
    text: "¿Pudiste revisar la ficha que te compartimos? Quedo a disposición por cualquier consulta adicional.",
  },
];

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
