"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Building2,
  Clock,
  FileText,
  Hand,
  Image as ImageIcon,
  Inbox,
  Loader2,
  MessageSquare,
  Mic,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { sanitizeExternalHttpUrl } from "@/shared/lib/safe-links";
import { normalizeSearchText } from "@/shared/lib/search";
import {
  Button,
  EmptyState,
  InlineAlert,
  Modal,
  PageHeader,
  SurfaceCard,
  useToast,
} from "@/shared/ui";
import {
  assignConversationAgentAction,
  createConversationAction,
  getChatMessageMediaUrlAction,
  markConversationReadAction,
  refreshChatInboxAction,
  sendChatMessageAction,
  toggleConversationAiModeAction,
  updateConversationUrgencyAction,
} from "../actions";
import {
  CHANNEL_META,
  CHAT_URGENCY_META,
  DELIVERY_STATUS_LABELS,
  sortConversationsFifo,
  type ChatChannel,
  type ChatConversationItem,
  type ChatUrgency,
  type ChatWorkspaceData,
} from "../domain";
import { ChannelConnectionsModal } from "./ChannelConnectionsModal";

const CHAT_LIVE_POLL_MS = 10_000;

interface ChatClientViewProps {
  data: ChatWorkspaceData;
  canUseAi: boolean;
  initialConversationId?: string;
  initialContactId?: string;
  startNewChat?: boolean;
}

export function ChatClientView({
  data,
  canUseAi,
  initialConversationId,
  initialContactId,
  startNewChat = false,
}: ChatClientViewProps) {
  const router = useRouter();
  const toast = useToast();

  const [liveSnapshot, setLiveSnapshot] = useState<{
    baseRef: ChatConversationItem[];
    conversations: ChatConversationItem[];
  } | null>(null);

  const conversations = useMemo(
    () =>
      sortConversationsFifo(
        liveSnapshot && liveSnapshot.baseRef === data.conversations
          ? liveSnapshot.conversations
          : data.conversations
      ),
    [liveSnapshot, data.conversations]
  );

  const updateConversations = useCallback(
    (
      updater: (prev: ChatConversationItem[]) => ChatConversationItem[]
    ) => {
      setLiveSnapshot((prev) => {
        const current =
          prev && prev.baseRef === data.conversations
            ? prev.conversations
            : data.conversations;
        return {
          baseRef: data.conversations,
          conversations: sortConversationsFifo(updater(current)),
        };
      });
    },
    [data.conversations]
  );

  const matchedContactConversation = useMemo(() => {
    if (!initialContactId) return null;
    return (
      conversations.find((c) => c.contact.id === initialContactId) ?? null
    );
  }, [conversations, initialContactId]);

  const initialSelection = useMemo(() => {
    if (
      initialConversationId &&
      conversations.some((c) => c.id === initialConversationId)
    ) {
      return initialConversationId;
    }
    if (matchedContactConversation) {
      return matchedContactConversation.id;
    }
    return conversations[0]?.id ?? null;
  }, [conversations, initialConversationId, matchedContactConversation]);

  const [selectedId, setSelectedId] = useState<string | null>(initialSelection);
  const [mobilePane, setMobilePane] = useState<"list" | "thread">(
    initialConversationId || matchedContactConversation ? "thread" : "list"
  );
  const [openingMediaId, setOpeningMediaId] = useState<string | null>(null);
  const pollingRef = useRef(false);
  const syncSeqRef = useRef(0);
  const selectedIdRef = useRef<string | null>(selectedId);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Filtros limpios: Canal/Portal + Urgencia IA + Sin asignar + Buscador
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [urgencyFilter, setUrgencyFilter] = useState<ChatUrgency | "all">("all");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [search, setSearch] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Modales
  const [channelsModalOpen, setChannelsModalOpen] = useState(false);
  const [newChatModalOpen, setNewChatModalOpen] = useState(
    Boolean(
      data.canWrite &&
        startNewChat &&
        initialContactId &&
        !matchedContactConversation
    )
  );

  // Estado formulario nueva conversación
  const [newContactId, setNewContactId] = useState(initialContactId ?? "");
  const [newChannel, setNewChannel] = useState<ChatChannel>("whatsapp");
  const [newPropertyId, setNewPropertyId] = useState("");
  const [newInitialMsg, setNewInitialMsg] = useState("");

  const [isSending, startSendTransition] = useTransition();
  const [isMutating, startMutateTransition] = useTransition();

  const syncInboxSnapshot = useCallback(
    async (targetConvId?: string | null) => {
      const isManualSwitch = targetConvId !== undefined;
      if (!isManualSwitch && pollingRef.current) return;
      if (
        !isManualSwitch &&
        typeof document !== "undefined" &&
        document.visibilityState !== "visible"
      ) {
        return;
      }
      if (!isManualSwitch) {
        pollingRef.current = true;
      }
      const seq = ++syncSeqRef.current;
      try {
        const activeId = isManualSwitch ? targetConvId : selectedIdRef.current;
        const res = await refreshChatInboxAction({
          activeConversationId: activeId,
        });
        if (seq !== syncSeqRef.current) return;
        if (res.ok && res.data) {
          const { conversations: freshList, activeMessages } = res.data;
          updateConversations((prev) => {
            const prevMessagesById = new Map(
              prev.map((c) => [c.id, c.messages])
            );
            return freshList.map((conv) => ({
              ...conv,
              messages:
                activeId && conv.id === activeId && activeMessages
                  ? activeMessages
                  : prevMessagesById.get(conv.id) ?? conv.messages,
            }));
          });
        }
      } catch {
        // Polling de fondo silencioso
      } finally {
        if (!isManualSwitch) {
          pollingRef.current = false;
        }
      }
    },
    [updateConversations]
  );

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void syncInboxSnapshot();
    }, CHAT_LIVE_POLL_MS);

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void syncInboxSnapshot();
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [syncInboxSnapshot]);

  const urgencyCounts = useMemo(() => {
    const counts: Record<ChatUrgency, number> = {
      urgent: 0,
      high: 0,
      normal: 0,
    };
    for (const c of conversations) {
      counts[c.aiUrgency] += 1;
    }
    return counts;
  }, [conversations]);

  const awaitingCount = useMemo(
    () => conversations.filter((c) => c.awaitingReplySince !== null).length,
    [conversations]
  );

  const unassignedCount = useMemo(
    () => conversations.filter((c) => !c.assignedTo).length,
    [conversations]
  );

  const filteredConversations = useMemo(() => {
    const q = normalizeSearchText(search);
    return conversations.filter((conv) => {
      if (channelFilter !== "all" && conv.channel !== channelFilter) {
        return false;
      }
      if (urgencyFilter !== "all" && conv.aiUrgency !== urgencyFilter) {
        return false;
      }
      if (onlyUnassigned && conv.assignedTo !== null) {
        return false;
      }
      if (q) {
        const hay = normalizeSearchText(
          [
            conv.contact.fullName,
            conv.contact.phone,
            conv.propertyTitle,
            conv.lastMessagePreview,
            CHAT_URGENCY_META[conv.aiUrgency].label,
            CHANNEL_META[conv.channel].label,
          ]
            .filter(Boolean)
            .join(" ")
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [conversations, channelFilter, urgencyFilter, onlyUnassigned, search]);

  const activeConversation: ChatConversationItem | null = useMemo(() => {
    if (!selectedId) return filteredConversations[0] ?? null;
    return (
      conversations.find((c) => c.id === selectedId) ??
      filteredConversations[0] ??
      null
    );
  }, [conversations, filteredConversations, selectedId]);

  const hasActiveFilters =
    channelFilter !== "all" ||
    urgencyFilter !== "all" ||
    onlyUnassigned ||
    search.trim().length > 0;

  function clearFilters() {
    setChannelFilter("all");
    setUrgencyFilter("all");
    setOnlyUnassigned(false);
    setSearch("");
  }

  function handleSelectConversation(conv: ChatConversationItem) {
    setSelectedId(conv.id);
    setMobilePane("thread");
    if (data.canWrite && conv.unreadCount > 0) {
      updateConversations((prev) =>
        prev.map((item) =>
          item.id === conv.id ? { ...item, unreadCount: 0 } : item
        )
      );
      void markConversationReadAction(conv.id);
    }
    void syncInboxSnapshot(conv.id);
  }

  async function handleOpenMessageMedia(messageId: string) {
    if (openingMediaId) return;
    setError(null);
    setOpeningMediaId(messageId);
    try {
      const res = await getChatMessageMediaUrlAction(messageId);
      const safeUrl = sanitizeExternalHttpUrl(res.data?.url);
      if (!res.ok || !safeUrl) {
        toast.error(
          "No se pudo abrir el adjunto",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }
      window.open(safeUrl, "_blank", "noopener,noreferrer");
    } catch {
      toast.error("No se pudo abrir el adjunto privado.");
    } finally {
      setOpeningMediaId(null);
    }
  }

  function handleSendMessage(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeConversation || !draftBody.trim() || isSending) return;
    const convId = activeConversation.id;
    const text = draftBody.trim();
    setError(null);

    startSendTransition(async () => {
      syncSeqRef.current += 1;
      const res = await sendChatMessageAction({
        conversationId: convId,
        body: text,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo enviar el mensaje.");
        return;
      }

      syncSeqRef.current += 1;
      setDraftBody("");
      if (res.data) {
        const createdMessage = res.data;
        updateConversations((prev) =>
          prev.map((item) =>
            item.id === convId
              ? {
                  ...item,
                  unreadCount: 0,
                  awaitingReplySince: null,
                  lastMessagePreview: createdMessage.body.slice(0, 180),
                  lastMessageAt: createdMessage.createdAt,
                  messages: [...item.messages, createdMessage],
                }
              : item
          )
        );
      }
      if (res.notice) {
        toast.info("Mensaje guardado", res.notice);
      }
      router.refresh();
    });
  }

  function handleToggleAiMode() {
    if (!activeConversation || isMutating) return;
    const convId = activeConversation.id;
    const nextMode =
      activeConversation.aiMode === "ai_active"
        ? "human_takeover"
        : "ai_active";

    setError(null);
    startMutateTransition(async () => {
      const res = await toggleConversationAiModeAction({
        conversationId: convId,
        aiMode: nextMode,
      });
      if (!res.ok) {
        toast.error("No se pudo cambiar el modo", res.error);
        return;
      }
      updateConversations((prev) =>
        prev.map((item) =>
          item.id === convId ? { ...item, aiMode: nextMode } : item
        )
      );
      toast.success(
        nextMode === "human_takeover"
          ? "Control humano activado"
          : "Gest AI reactivado",
        nextMode === "human_takeover"
          ? "Ahora respondes manualmente este hilo."
          : "Gest AI volverá a asistir esta conversación."
      );
      router.refresh();
    });
  }

  function handleUrgencyChange(nextUrgency: ChatUrgency) {
    if (!activeConversation || isMutating) return;
    const convId = activeConversation.id;
    startMutateTransition(async () => {
      const res = await updateConversationUrgencyAction({
        conversationId: convId,
        urgency: nextUrgency,
      });
      if (!res.ok) {
        toast.error("No se pudo actualizar la urgencia", res.error);
        return;
      }
      updateConversations((prev) =>
        prev.map((item) =>
          item.id === convId
            ? {
                ...item,
                aiUrgency: nextUrgency,
                aiUrgencyReason: "Ajustado manualmente desde Inbox",
              }
            : item
        )
      );
      toast.success("Urgencia actualizada", CHAT_URGENCY_META[nextUrgency].label);
      router.refresh();
    });
  }

  function handleAssignAgent(agentId: string) {
    if (!activeConversation || isMutating) return;
    const convId = activeConversation.id;
    const nextAssigned = agentId || null;
    const nextAgentName =
      data.agents.find((a) => a.id === agentId)?.label ?? null;

    startMutateTransition(async () => {
      const res = await assignConversationAgentAction({
        conversationId: convId,
        assignedTo: nextAssigned,
      });
      if (!res.ok) {
        toast.error("No se pudo asignar el agente", res.error);
        return;
      }
      updateConversations((prev) =>
        prev.map((item) =>
          item.id === convId
            ? {
                ...item,
                assignedTo: nextAssigned,
                assignedAgentName: nextAgentName,
              }
            : item
        )
      );
      toast.success(
        "Responsable actualizado",
        nextAgentName ?? "Sin asignar (cola general)"
      );
      router.refresh();
    });
  }

  function handleCreateConversation(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isMutating || !newContactId) return;
    setError(null);

    startMutateTransition(async () => {
      const res = await createConversationAction({
        contactId: newContactId,
        channel: newChannel,
        propertyId: newPropertyId || undefined,
        initialMessage: newInitialMsg || undefined,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo abrir la conversación.");
        return;
      }
      setNewChatModalOpen(false);
      setNewInitialMsg("");
      setSelectedId(res.data.conversationId);
      setMobilePane("thread");
      toast.success("Conversación lista");
      router.refresh();
      void syncInboxSnapshot(res.data.conversationId);
    });
  }

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      <PageHeader
        kicker={`Inbox unificado · Orden FIFO (${awaitingCount} esperando respuesta)`}
        title="Chat"
        subtitle="WhatsApp, Instagram, Messenger y Portales en una sola cola ordenada por llegada y priorizada por urgencia IA."
        actions={
          <>
            {canUseAi ? (
              <Button
                variant="ai"
                onClick={() =>
                  openGestAiCopilot(
                    activeConversation
                      ? `Resume el hilo con ${activeConversation.contact.fullName} y sugiéreme la mejor respuesta.`
                      : "Resume los chats urgentes y pendientes de respuesta del Inbox."
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Consultar a Gest AI
              </Button>
            ) : null}

            {data.canManageChannels ? (
              <Button
                variant="secondary"
                onClick={() => setChannelsModalOpen(true)}
              >
                <Plug className="h-3.5 w-3.5" />
                Canales ({data.channelConnections.length})
              </Button>
            ) : null}

            {data.canWrite ? (
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setNewChatModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Nueva conversación
              </Button>
            ) : null}
          </>
        }
      />

      {/* Aviso ejecutivo limpio cuando falta conectar canales externos */}
      {!data.zernioConfigured ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-4 py-2.5 text-xs text-amber-800 dark:border-amber-400/20 dark:text-amber-200">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            El historial y las respuestas se guardan en Gest. Conecta tus canales
            oficiales para activar el envío saliente en vivo.
          </span>
          {data.canManageChannels ? (
            <button
              type="button"
              onClick={() => setChannelsModalOpen(true)}
              className="font-semibold underline underline-offset-2"
            >
              Configurar canales
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Conmutador móvil (2 vistas limpias: Conversaciones | Chat) */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)] lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane("list")}
          className={cn(
            "rounded-xl py-2 text-xs font-semibold transition-colors",
            mobilePane === "list"
              ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
              : "text-[var(--text-secondary)]"
          )}
        >
          Conversaciones ({filteredConversations.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane("thread")}
          className={cn(
            "rounded-xl py-2 text-xs font-semibold transition-colors",
            mobilePane === "thread"
              ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
              : "text-[var(--text-secondary)]"
          )}
        >
          Chat activo
        </button>
      </div>

      {/* LAYOUT CLÁSICO Y LIMPIO EN 2 COLUMNAS */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* COLUMNA IZQUIERDA (4 cols): Cola FIFO unificada + Canal/Portal + Urgencia IA */}
        <SurfaceCard
          padding="none"
          className={cn(
            "flex h-[calc(100vh-230px)] min-h-[520px] flex-col overflow-hidden lg:col-span-4",
            mobilePane === "thread" ? "hidden lg:flex" : "flex"
          )}
        >
          {/* Buscador + Filtros Canal & Urgencia IA */}
          <div className="space-y-2.5 border-b border-[var(--border-subtle)] p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar contacto, propiedad o mensaje..."
                className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-muted)]"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>

            {/* Filtro por Canal / Portal */}
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "whatsapp", label: "WhatsApp" },
                  { id: "instagram", label: "Instagram" },
                  { id: "messenger", label: "Messenger" },
                  { id: "portal", label: "Portales" },
                ] as const
              ).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChannelFilter(ch.id)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    channelFilter === ch.id
                      ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                      : "bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            {/* Filtro por Urgencia IA + Sin asignar */}
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all", label: "Urgencia: Todas" },
                  {
                    id: "urgent",
                    label: `Urgente (${urgencyCounts.urgent})`,
                  },
                  { id: "high", label: `Alta (${urgencyCounts.high})` },
                  { id: "normal", label: `Normal (${urgencyCounts.normal})` },
                ] as const
              ).map((u) => {
                const active = urgencyFilter === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setUrgencyFilter(u.id)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors",
                      active
                        ? u.id === "urgent"
                          ? "border-red-500 bg-red-500 text-white"
                          : u.id === "high"
                            ? "border-amber-500 bg-amber-500 text-zinc-950"
                            : "border-emerald-500/40 bg-emerald-500/14 text-emerald-700 dark:text-emerald-300"
                        : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {u.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setOnlyUnassigned((v) => !v)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors",
                  onlyUnassigned
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]"
                )}
              >
                Sin asignar ({unassignedCount})
              </button>

              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  Limpiar
                </button>
              ) : null}
            </div>
          </div>

          {/* Lista de hilos FIFO */}
          <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
            {filteredConversations.length === 0 ? (
              <div className="p-6 text-center">
                <Inbox className="mx-auto h-6 w-6 text-[var(--text-muted)]" />
                <p className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                  Sin conversaciones con estos filtros
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-2 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ver todas las conversaciones
                  </button>
                ) : null}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = activeConversation?.id === conv.id;
                const chMeta = CHANNEL_META[conv.channel];
                const urgMeta = CHAT_URGENCY_META[conv.aiUrgency];
                const isWaiting = conv.awaitingReplySince !== null;

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectConversation(conv)}
                    className={cn(
                      "flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition-colors",
                      isSelected
                        ? "bg-emerald-500/[0.10] dark:bg-emerald-400/[0.10]"
                        : "hover:bg-[var(--bg-hover)]/60"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "h-2 w-2 shrink-0 rounded-full",
                            urgMeta.dotClass
                          )}
                          title={`Urgencia IA: ${urgMeta.label}`}
                        />
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {conv.contact.fullName}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {conv.unreadCount > 0 ? (
                          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 font-mono text-[10px] font-bold tabular-nums text-white dark:bg-emerald-400 dark:text-[#090A0A]">
                            {conv.unreadCount}
                          </span>
                        ) : null}
                        {conv.lastMessageAt ? (
                          <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {formatDateTimeInTimezone(
                              conv.awaitingReplySince ?? conv.lastMessageAt,
                              data.organizationTimezone
                            )}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Badges: Canal + Urgencia IA + Esperando FIFO */}
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={cn(
                          "rounded-full border px-1.5 py-0.2 text-[10px] font-semibold",
                          chMeta.badgeClass
                        )}
                      >
                        {chMeta.label}
                      </span>

                      {conv.aiUrgency !== "normal" ? (
                        <span
                          className={cn(
                            "rounded-full border px-1.5 py-0.2 text-[10px] font-semibold",
                            urgMeta.badgeClass
                          )}
                        >
                          IA: {urgMeta.label}
                        </span>
                      ) : null}

                      {isWaiting ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/12 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                          <Clock className="h-2.5 w-2.5" />
                          Esperando
                        </span>
                      ) : null}

                      <span className="ml-auto text-[10px] text-[var(--text-muted)]">
                        {conv.aiMode === "ai_active" ? "IA activa" : "Humano"}
                      </span>
                    </div>

                    {conv.propertyTitle ? (
                      <p className="flex items-center gap-1 truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{conv.propertyTitle}</span>
                      </p>
                    ) : null}

                    <p className="line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                      {conv.lastMessagePreview || "Sin mensajes aún"}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </SurfaceCard>

        {/* COLUMNA DERECHA (8 cols): Hilo limpio + Píldora propiedad clicable + Toggle IA/Humano + Compositor */}
        <SurfaceCard
          padding="none"
          className={cn(
            "flex h-[calc(100vh-230px)] min-h-[520px] flex-col overflow-hidden lg:col-span-8",
            mobilePane === "list" ? "hidden lg:flex" : "flex"
          )}
        >
          {!activeConversation ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState
                icon={<MessageSquare className="h-5 w-5" />}
                title="Selecciona una conversación"
                description="Elige cualquier hilo de la cola FIFO para leer el historial completo y responder."
              />
            </div>
          ) : (
            <>
              {/* Cabecera limpia del hilo */}
              <div className="space-y-2.5 border-b border-[var(--border-subtle)] px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {activeConversation.contact.fullName}
                      </h2>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          CHANNEL_META[activeConversation.channel].badgeClass
                        )}
                      >
                        {CHANNEL_META[activeConversation.channel].label}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          CHAT_URGENCY_META[activeConversation.aiUrgency]
                            .badgeClass
                        )}
                        title={
                          activeConversation.aiUrgencyReason ??
                          "Categorizado por Gest AI"
                        }
                      >
                        Urgencia:{" "}
                        {CHAT_URGENCY_META[activeConversation.aiUrgency].label}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {activeConversation.contact.phone ||
                        activeConversation.contact.email ||
                        activeConversation.externalThreadId}
                      {activeConversation.aiUrgencyReason
                        ? ` · ${activeConversation.aiUrgencyReason}`
                        : ""}
                    </p>
                  </div>

                  {/* Controles compactos: Responsable + Urgencia + Toggle IA/Responder yo */}
                  <div className="flex flex-wrap items-center gap-2">
                    {data.canWrite ? (
                      <>
                        <select
                          aria-label="Cambiar urgencia de la conversación"
                          value={activeConversation.aiUrgency}
                          disabled={isMutating}
                          onChange={(e) =>
                            handleUrgencyChange(e.target.value as ChatUrgency)
                          }
                          className="h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                        >
                          <option value="urgent">Urgente</option>
                          <option value="high">Alta</option>
                          <option value="normal">Normal</option>
                        </select>

                        <select
                          aria-label="Asignar responsable"
                          value={activeConversation.assignedTo ?? ""}
                          disabled={isMutating}
                          onChange={(e) => handleAssignAgent(e.target.value)}
                          className="h-8 max-w-[165px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                        >
                          <option value="">Sin asignar</option>
                          {data.agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={handleToggleAiMode}
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all active:scale-[0.97] disabled:opacity-50",
                            activeConversation.aiMode === "ai_active"
                              ? "border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-400/30 dark:text-emerald-300"
                              : "bg-amber-500 text-zinc-950 hover:bg-amber-400"
                          )}
                        >
                          {activeConversation.aiMode === "ai_active" ? (
                            <>
                              <Hand className="h-3.5 w-3.5" />
                              Responder yo
                            </>
                          ) : (
                            <>
                              <Bot className="h-3.5 w-3.5" />
                              Reactivar IA
                            </>
                          )}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Píldora de propiedad consultada con salto directo a /properties */}
                {activeConversation.propertyId &&
                activeConversation.propertyTitle ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-emerald-800 dark:text-emerald-200">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="truncate">
                        Propiedad consultada:{" "}
                        <strong>
                          {activeConversation.propertyCode
                            ? `[${activeConversation.propertyCode}] `
                            : ""}
                          {activeConversation.propertyTitle}
                        </strong>
                      </span>
                    </span>
                    <Link
                      href={`/properties?propertyId=${activeConversation.propertyId}`}
                      prefetch
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
                    >
                      Ver propiedad
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>
                ) : null}
              </div>

              {/* Historial de mensajes */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {error ? (
                  <InlineAlert
                    variant="error"
                    message={error}
                    onDismiss={() => setError(null)}
                  />
                ) : null}

                {activeConversation.messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Aún no hay mensajes en esta conversación.
                  </div>
                ) : (
                  activeConversation.messages.map((msg) => {
                    const isInbound = msg.direction === "inbound";
                    const isAi = msg.senderType === "ai_agent";

                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          "flex flex-col gap-1",
                          isInbound ? "items-start" : "items-end"
                        )}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                          {isAi ? (
                            <Bot className="h-3 w-3 text-emerald-500" />
                          ) : isInbound ? (
                            <User className="h-3 w-3" />
                          ) : null}
                          <span className="font-medium">
                            {msg.senderDisplayName}
                          </span>
                          <span className="font-mono tabular-nums">
                            ·{" "}
                            {formatDateTimeInTimezone(
                              msg.createdAt,
                              data.organizationTimezone
                            )}
                          </span>
                        </div>

                        <div
                          className={cn(
                            "max-w-[82%] break-words rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed",
                            isInbound
                              ? "rounded-tl-sm bg-[var(--bg-inset)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-subtle)]"
                              : isAi
                                ? "rounded-tr-sm border border-emerald-500/30 bg-emerald-500/12 text-[var(--text-primary)]"
                                : "rounded-tr-sm bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                          )}
                        >
                          {msg.hasMedia ? (
                            <button
                              type="button"
                              disabled={openingMediaId !== null}
                              onClick={() => void handleOpenMessageMedia(msg.id)}
                              className={cn(
                                "mb-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50",
                                !isInbound && !isAi
                                  ? "border-white/30 bg-white/15 text-white hover:bg-white/25 dark:border-black/20 dark:bg-black/15 dark:text-[#090A0A]"
                                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                              )}
                            >
                              {openingMediaId === msg.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : msg.contentType === "image" ? (
                                <ImageIcon className="h-3 w-3" />
                              ) : msg.contentType === "audio" ? (
                                <Mic className="h-3 w-3" />
                              ) : (
                                <FileText className="h-3 w-3" />
                              )}
                              {msg.mediaFileName ||
                                (msg.contentType === "image"
                                  ? "Ver imagen adjunta"
                                  : msg.contentType === "audio"
                                    ? "Escuchar audio"
                                    : "Abrir documento")}
                            </button>
                          ) : null}

                          {msg.body ? <div>{msg.body}</div> : null}
                        </div>

                        {!isInbound ? (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {DELIVERY_STATUS_LABELS[msg.deliveryStatus]}
                          </span>
                        ) : null}
                      </div>
                    );
                  })
                )}
                <div ref={feedEndRef} />
              </div>

              {/* Compositor clásico limpio */}
              {data.canWrite ? (
                <form
                  onSubmit={handleSendMessage}
                  className="border-t border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3"
                >
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={1}
                      value={draftBody}
                      disabled={isSending}
                      onChange={(e) => setDraftBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (draftBody.trim() && !isSending) {
                            e.currentTarget.form?.requestSubmit();
                          }
                        }
                      }}
                      placeholder={`Responder a ${activeConversation.contact.fullName} por ${CHANNEL_META[activeConversation.channel].label}...`}
                      className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      isPending={isSending}
                      disabled={!draftBody.trim()}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Enviar
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="border-t border-[var(--border-subtle)] px-4 py-2.5 text-center text-[11px] text-[var(--text-muted)]">
                  Tu rol tiene permiso de solo lectura en el Inbox.
                </div>
              )}
            </>
          )}
        </SurfaceCard>
      </div>

      {/* Modal: Nueva conversación */}
      <Modal
        open={newChatModalOpen}
        onClose={() => {
          setError(null);
          setNewChatModalOpen(false);
        }}
        title="Iniciar conversación"
        subtitle="Abre o retoma un hilo oficial con un contacto de tu agenda."
        maxWidth="md"
        preventClose={isMutating}
      >
        <form onSubmit={handleCreateConversation} className="space-y-3.5">
          {error ? (
            <InlineAlert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          ) : null}

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Contacto *
            </label>
            <select
              required
              value={newContactId}
              onChange={(e) => setNewContactId(e.target.value)}
              className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
            >
              <option value="">Seleccionar contacto...</option>
              {data.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} {c.secondary ? `(${c.secondary})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Canal oficial
              </label>
              <select
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value as ChatChannel)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="messenger">Messenger</option>
                <option value="portal">Portal (Zonaprop / otro)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Propiedad vinculada
              </label>
              <select
                value={newPropertyId}
                onChange={(e) => setNewPropertyId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="">Opcional</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Primer mensaje (opcional)
            </label>
            <textarea
              rows={3}
              value={newInitialMsg}
              onChange={(e) => setNewInitialMsg(e.target.value)}
              placeholder="Hola, te escribimos desde la inmobiliaria..."
              className="w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] p-3 text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="secondary"
              disabled={isMutating}
              onClick={() => setNewChatModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              isPending={isMutating}
              pendingLabel="Abriendo..."
            >
              Abrir chat
            </Button>
          </div>
        </form>
      </Modal>

      {channelsModalOpen ? (
        <ChannelConnectionsModal
          onClose={() => setChannelsModalOpen(false)}
          connections={data.channelConnections}
          zernioConfigured={data.zernioConfigured}
          zernioWebhookConfigured={data.zernioWebhookConfigured}
        />
      ) : null}
    </div>
  );
}
