"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bot,
  Building2,
  Calendar,
  FileText,
  Hand,
  Image as ImageIcon,
  Inbox,
  Loader2,
  MessageSquare,
  Mic,
  Plug,
  Plus,
  Search,
  Send,
  Sparkles,
  Tag,
  User,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { InlineAlert, Modal } from "@/shared/ui";
import {
  assignConversationAgentAction,
  createConversationAction,
  getChatMessageMediaUrlAction,
  markConversationReadAction,
  refreshChatInboxAction,
  scheduleVisitFromChatAction,
  sendChatMessageAction,
  toggleConversationAiModeAction,
} from "../actions";

const CHAT_LIVE_POLL_MS = 10_000;
import {
  CHANNEL_META,
  DELIVERY_STATUS_LABELS,
  QUICK_REPLIES,
  type ChatChannel,
  type ChatConversationItem,
  type ChatWorkspaceData,
} from "../domain";
import { ChannelConnectionsModal } from "./ChannelConnectionsModal";

interface ChatClientViewProps {
  data: ChatWorkspaceData;
  canUseAi: boolean;
  initialConversationId?: string;
  initialContactId?: string;
}

export function ChatClientView({
  data,
  canUseAi,
  initialConversationId,
  initialContactId,
}: ChatClientViewProps) {
  const router = useRouter();

  const [liveSnapshot, setLiveSnapshot] = useState<{
    baseRef: ChatConversationItem[];
    conversations: ChatConversationItem[];
  } | null>(null);

  const conversations = useMemo(
    () =>
      liveSnapshot && liveSnapshot.baseRef === data.conversations
        ? liveSnapshot.conversations
        : data.conversations,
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
          conversations: updater(current),
        };
      });
    },
    [data.conversations]
  );

  const initialSelection = useMemo(() => {
    if (
      initialConversationId &&
      conversations.some((c) => c.id === initialConversationId)
    ) {
      return initialConversationId;
    }
    if (initialContactId) {
      const byContact = conversations.find(
        (c) => c.contact.id === initialContactId
      );
      if (byContact) return byContact.id;
    }
    return conversations[0]?.id ?? null;
  }, [conversations, initialConversationId, initialContactId]);

  const [selectedId, setSelectedId] = useState<string | null>(initialSelection);
  const [openingMediaId, setOpeningMediaId] = useState<string | null>(null);
  const pollingRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [search, setSearch] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [channelsModalOpen, setChannelsModalOpen] = useState(false);
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [visitModalOpen, setVisitModalOpen] = useState(false);

  // New conversation form state
  const [newContactId, setNewContactId] = useState(initialContactId ?? "");
  const [newChannel, setNewChannel] = useState<ChatChannel>("whatsapp");
  const [newPropertyId, setNewPropertyId] = useState("");
  const [newInitialMsg, setNewInitialMsg] = useState("");

  // Schedule visit form state
  const [visitTitle, setVisitTitle] = useState("");
  const [visitDate, setVisitDate] = useState(() => data.todayIso);
  const [visitStart, setVisitStart] = useState("11:00");
  const [visitEnd, setVisitEnd] = useState("12:00");
  const [visitReminder24h, setVisitReminder24h] = useState(true);

  const [isSending, startSendTransition] = useTransition();
  const [isMutating, startMutateTransition] = useTransition();

  const syncInboxSnapshot = useCallback(async (targetConvId?: string | null) => {
    if (pollingRef.current) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    pollingRef.current = true;
    try {
      const activeId = targetConvId ?? selectedIdRef.current;
      const res = await refreshChatInboxAction({
        activeConversationId: activeId,
      });
      if (res.ok && res.data) {
        const { conversations: freshList, activeMessages } = res.data;
        updateConversations((prev) => {
          const prevMessagesById = new Map(prev.map((c) => [c.id, c.messages]));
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
      pollingRef.current = false;
    }
  }, [updateConversations]);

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

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (channelFilter !== "all" && conv.channel !== channelFilter) {
        return false;
      }
      if (onlyUnassigned && conv.assignedTo !== null) {
        return false;
      }
      if (q) {
        const hay = [
          conv.contact.fullName,
          conv.contact.phone,
          conv.propertyTitle,
          conv.lastMessagePreview,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [conversations, channelFilter, onlyUnassigned, search]);

  const activeConversation: ChatConversationItem | null = useMemo(() => {
    if (!selectedId) return filteredConversations[0] ?? null;
    return (
      conversations.find((c) => c.id === selectedId) ??
      filteredConversations[0] ??
      null
    );
  }, [conversations, filteredConversations, selectedId]);

  const unassignedCount = useMemo(
    () => conversations.filter((c) => !c.assignedTo).length,
    [conversations]
  );

  function handleSelectConversation(conv: ChatConversationItem) {
    setSelectedId(conv.id);
    if (conv.unreadCount > 0) {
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
      if (!res.ok || !res.data?.url) {
        setError(res.error ?? "No se pudo abrir el adjunto.");
        return;
      }
      window.open(res.data.url, "_blank", "noopener,noreferrer");
    } catch {
      setError("No se pudo abrir el adjunto privado.");
    } finally {
      setOpeningMediaId(null);
    }
  }

  function handleSendMessage(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeConversation || isSending) return;
    const clean = draftBody.trim();
    if (!clean) return;

    setError(null);
    setNotice(null);

    startSendTransition(async () => {
      const res = await sendChatMessageAction({
        conversationId: activeConversation.id,
        body: clean,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo enviar el mensaje.");
        return;
      }

      setDraftBody("");
      if (res.notice) setNotice(res.notice);
      router.refresh();
    });
  }

  function handleToggleAiMode() {
    if (!activeConversation || isMutating) return;
    const nextMode =
      activeConversation.aiMode === "ai_active"
        ? "human_takeover"
        : "ai_active";

    setError(null);
    startMutateTransition(async () => {
      const res = await toggleConversationAiModeAction({
        conversationId: activeConversation.id,
        aiMode: nextMode,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo cambiar el modo de respuesta.");
        return;
      }
      router.refresh();
    });
  }

  function handleAssignAgent(agentId: string) {
    if (!activeConversation || isMutating) return;
    setError(null);
    startMutateTransition(async () => {
      const res = await assignConversationAgentAction({
        conversationId: activeConversation.id,
        assignedTo: agentId || null,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo asignar la conversación.");
        return;
      }
      router.refresh();
    });
  }

  function handleCreateConversation(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newContactId || isMutating) return;
    setError(null);
    setNotice(null);

    startMutateTransition(async () => {
      const res = await createConversationAction({
        contactId: newContactId,
        channel: newChannel,
        propertyId: newPropertyId || undefined,
        initialMessage: newInitialMsg.trim() || undefined,
      });

      if (!res.ok || !res.data) {
        setError(res.error ?? "No se pudo iniciar la conversación.");
        return;
      }

      setSelectedId(res.data.conversationId);
      setNewChatModalOpen(false);
      setNewInitialMsg("");
      if (res.notice) setNotice(res.notice);
      router.refresh();
    });
  }

  function openVisitModal() {
    if (!activeConversation) return;
    setVisitTitle(
      activeConversation.propertyTitle
        ? `Visita ${activeConversation.propertyTitle} — ${activeConversation.contact.fullName}`
        : `Visita con ${activeConversation.contact.fullName}`
    );
    setVisitModalOpen(true);
  }

  function handleScheduleVisit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeConversation || isMutating) return;
    setError(null);
    setNotice(null);

    startMutateTransition(async () => {
      const res = await scheduleVisitFromChatAction({
        conversationId: activeConversation.id,
        title: visitTitle,
        date: visitDate,
        startTime: visitStart,
        endTime: visitEnd,
        propertyId: activeConversation.propertyId ?? undefined,
        reminder24hEnabled: visitReminder24h,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo agendar la visita.");
        return;
      }

      setVisitModalOpen(false);
      setNotice(
        res.data?.dealAdvanced
          ? "Visita agendada con aviso 24h y oportunidad movida automáticamente a 'Visita pendiente'."
          : "Visita agendada en Calendario con recordatorio 24h."
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Chat — Inbox Multicanal
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            WhatsApp, Instagram y Messenger vía Zernio API con pausa humana
            (Human Takeover) y contexto inmobiliario en vivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.canManageChannels ? (
            <button
              type="button"
              onClick={() => setChannelsModalOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white px-4 text-xs font-medium text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
            >
              <Plug className="h-3.5 w-3.5 text-emerald-500" />
              Canales ({data.channelConnections.length})
            </button>
          ) : null}

          {data.canWrite ? (
            <button
              type="button"
              onClick={() => setNewChatModalOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nueva conversación
            </button>
          ) : null}
        </div>
      </header>

      {/* Honest banner when Zernio API key is not configured yet */}
      {!data.zernioConfigured ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="font-semibold">
                Conexión de canales pendiente:
              </span>{" "}
              Todas las conversaciones y mensajes se guardan con normalidad,
              pero el envío saliente hacia WhatsApp, Instagram y Messenger
              quedará en estado <em>En cola</em> hasta activar la integración de
              Zernio en el servidor.
            </div>
          </div>
          {data.canManageChannels ? (
            <button
              type="button"
              onClick={() => setChannelsModalOpen(true)}
              className="rounded-full border border-amber-600/30 bg-white/70 px-3 py-1 font-semibold text-amber-900 hover:bg-white dark:bg-black/30 dark:text-amber-200"
            >
              Configurar canales
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {notice ? (
        <InlineAlert
          variant="success"
          message={notice}
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      {/* Official 3-Column Inbox Layout per BRIEF.md */}
      <div className="grid min-h-[620px] gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Omnichannel Thread List */}
        <section className="flex flex-col rounded-3xl border border-zinc-200/70 bg-white p-3.5 lg:col-span-3 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar conversación..."
              className="h-9 w-full rounded-full border border-zinc-200/80 bg-[#F7F9F8] pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          {/* Channel Filter Chips */}
          <div className="mt-2.5 flex flex-wrap gap-1">
            {[
              { id: "all", label: "Todos" },
              { id: "whatsapp", label: "WhatsApp" },
              { id: "instagram", label: "IG" },
              { id: "messenger", label: "Messenger" },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setChannelFilter(chip.id)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                  channelFilter === chip.id
                    ? "bg-emerald-500 text-zinc-950"
                    : "border border-zinc-200/80 text-zinc-600 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
              >
                {chip.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setOnlyUnassigned((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                onlyUnassigned
                  ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                  : "border border-zinc-200/80 text-zinc-600 dark:border-white/[0.08] dark:text-zinc-400"
              )}
            >
              <Inbox className="h-3 w-3" />
              Sin asignar ({unassignedCount})
            </button>
          </div>

          {/* Threads */}
          <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
            {filteredConversations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300/80 px-3 py-10 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
                <MessageSquare className="mx-auto mb-2 h-5 w-5 text-zinc-400" />
                No hay conversaciones todavía. Inicia una con{" "}
                <strong>Nueva conversación</strong> o conecta un canal Zernio.
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = activeConversation?.id === conv.id;
                const chMeta = CHANNEL_META[conv.channel];

                return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleSelectConversation(conv)}
                    className={cn(
                      "w-full rounded-2xl border p-3 text-left transition-colors",
                      isSelected
                        ? "border-emerald-500/50 bg-emerald-500/[0.08] dark:border-emerald-400/45 dark:bg-emerald-400/[0.09]"
                        : "border-zinc-200/70 bg-[#F7F9F8]/60 hover:bg-white dark:border-white/[0.05] dark:bg-[#090A0A]/60 dark:hover:bg-[#151818]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {conv.contact.fullName}
                      </span>
                      {conv.unreadCount > 0 ? (
                        <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-950">
                          {conv.unreadCount}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1 line-clamp-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {conv.lastMessagePreview || "Sin mensajes aún"}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <span
                        className={cn(
                          "rounded-full border px-1.5 py-0.5 text-[9px] font-semibold",
                          chMeta.badgeClass
                        )}
                      >
                        {chMeta.label}
                      </span>

                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold",
                          conv.aiMode === "ai_active"
                            ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                        )}
                      >
                        {conv.aiMode === "ai_active" ? (
                          <>
                            <Bot className="h-2.5 w-2.5" />
                            IA activa
                          </>
                        ) : (
                          <>
                            <Hand className="h-2.5 w-2.5" />
                            Humano
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* CENTER COLUMN: Active Conversation Thread */}
        <section className="flex flex-col rounded-3xl border border-zinc-200/70 bg-white lg:col-span-6 dark:border-white/[0.06] dark:bg-[#111313]">
          {!activeConversation ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <MessageSquare className="h-8 w-8 text-emerald-500 dark:text-emerald-400" />
              <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Selecciona o inicia una conversación
              </p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                Aquí verás el historial multicanal completo, la publicación
                consultada y el interruptor de Human Takeover.
              </p>
            </div>
          ) : (
            <>
              {/* Conversation Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/70 px-5 py-3.5 dark:border-white/[0.06]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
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
                  </div>

                  {/* Property Context Pill per BRIEF.md ("Publicación: ...") */}
                  {activeConversation.propertyTitle ? (
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-300">
                      <Building2 className="h-3 w-3" />
                      Publicación:{" "}
                      {activeConversation.propertyCode
                        ? `[${activeConversation.propertyCode}] `
                        : ""}
                      {activeConversation.propertyTitle}
                    </div>
                  ) : null}
                </div>

                {/* Human Takeover Toggle */}
                {data.canWrite ? (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={handleToggleAiMode}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors disabled:opacity-50",
                      activeConversation.aiMode === "ai_active"
                        ? "border border-amber-500/35 bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                        : "border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                    )}
                  >
                    {activeConversation.aiMode === "ai_active" ? (
                      <>
                        <Hand className="h-3.5 w-3.5" />
                        Tomar control (Human Takeover)
                      </>
                    ) : (
                      <>
                        <Bot className="h-3.5 w-3.5" />
                        Reactivar Gest AI
                      </>
                    )}
                  </button>
                ) : (
                  <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 px-3 text-[11px] font-medium text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
                    {activeConversation.aiMode === "ai_active"
                      ? "Modo: IA activa"
                      : "Modo: Human Takeover"}
                  </span>
                )}
              </div>

              {/* Messages Feed */}
              <div className="flex-1 space-y-3 overflow-y-auto p-5">
                {activeConversation.messages.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300/80 py-10 text-center text-xs text-zinc-500 dark:border-white/[0.08]">
                    Conversación iniciada. Escribe el primer mensaje debajo o
                    usa una respuesta rápida.
                  </div>
                ) : (
                  activeConversation.messages.map((msg) => {
                    const isOutbound = msg.direction === "outbound";
                    const isAi = msg.senderType === "ai_agent";

                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          "flex flex-col",
                          isOutbound ? "items-end" : "items-start"
                        )}
                      >
                        <div className="mb-1 flex items-center gap-1.5 px-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold">
                            {isAi
                              ? "IA · Gest AI"
                              : msg.senderType === "user"
                                ? msg.senderDisplayName
                                : activeConversation.contact.fullName}
                          </span>
                          <span>·</span>
                          <span className="font-mono">
                            {formatDateTimeInTimezone(
                              msg.createdAt,
                              data.organizationTimezone
                            )}
                          </span>
                        </div>

                        <div
                          className={cn(
                            "max-w-[85%] break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[82%]",
                            isOutbound
                              ? isAi
                                ? "border border-emerald-500/30 bg-emerald-500/15 text-zinc-950 dark:text-zinc-100"
                                : "bg-emerald-500 text-zinc-950"
                              : "border border-zinc-200/80 bg-[#F7F9F8] text-zinc-900 dark:border-white/[0.07] dark:bg-[#090A0A] dark:text-zinc-100"
                          )}
                        >
                          {msg.hasMedia ? (
                            <button
                              type="button"
                              disabled={openingMediaId !== null}
                              onClick={() => handleOpenMessageMedia(msg.id)}
                              className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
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

                        {isOutbound ? (
                          <span className="mt-1 px-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                            {DELIVERY_STATUS_LABELS[msg.deliveryStatus]}
                          </span>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Composer */}
              {data.canWrite ? (
                <form
                  onSubmit={handleSendMessage}
                  className="border-t border-zinc-200/70 p-3.5 dark:border-white/[0.06]"
                >
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      disabled={isSending}
                      placeholder="Escribe una respuesta al cliente..."
                      className="flex-1 resize-none rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                    />
                    <button
                      type="submit"
                      disabled={isSending || !draftBody.trim()}
                      aria-label="Enviar mensaje"
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {isSending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Enviar
                    </button>
                  </div>
                </form>
              ) : (
                <div className="border-t border-zinc-200/70 px-4 py-3 text-center text-xs text-zinc-500 dark:border-white/[0.06] dark:text-zinc-400">
                  Vista en solo lectura: necesitas el permiso{" "}
                  <code className="font-mono">chat:write</code> para responder o
                  tomar control de conversaciones.
                </div>
              )}
            </>
          )}
        </section>

        {/* RIGHT COLUMN: Contact Context, AI Suggestion, Quick Replies & Schedule Visit */}
        <aside className="flex flex-col space-y-4 rounded-3xl border border-zinc-200/70 bg-white p-4 lg:col-span-3 dark:border-white/[0.06] dark:bg-[#111313]">
          {!activeConversation ? (
            <div className="flex flex-1 items-center justify-center text-center text-xs text-zinc-400">
              Ficha resumida del contacto
            </div>
          ) : (
            <>
              {/* Contact Summary */}
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                    <User className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                      {activeConversation.contact.fullName}
                    </h3>
                    <p className="truncate text-[11px] text-zinc-500">
                      Origen: {activeConversation.contact.sourceChannel}
                    </p>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]/70">
                  {activeConversation.contact.phone ? (
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500">Teléfono</span>
                      <span className="font-mono text-zinc-900 dark:text-zinc-100">
                        {activeConversation.contact.phone}
                      </span>
                    </div>
                  ) : null}
                  {activeConversation.contact.budgetMin !== null ||
                  activeConversation.contact.budgetMax !== null ? (
                    <div className="flex justify-between gap-2">
                      <span className="text-zinc-500">Presupuesto</span>
                      <span className="font-mono font-medium text-emerald-700 dark:text-emerald-300">
                        {activeConversation.contact.budgetMin !== null
                          ? formatMoney(
                              activeConversation.contact.budgetMin,
                              activeConversation.contact.currency
                            )
                          : "—"}
                        {" – "}
                        {activeConversation.contact.budgetMax !== null
                          ? formatMoney(
                              activeConversation.contact.budgetMax,
                              activeConversation.contact.currency
                            )
                          : "—"}
                      </span>
                    </div>
                  ) : null}

                  <div className="pt-1">
                    <label className="mb-1 block text-[11px] text-zinc-500">
                      Agente asignado
                    </label>
                    <select
                      value={activeConversation.assignedTo ?? ""}
                      disabled={isMutating || !data.canWrite}
                      onChange={(e) => handleAssignAgent(e.target.value)}
                      className="h-8 w-full rounded-xl border border-zinc-200/80 bg-white px-2 text-xs text-zinc-800 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                    >
                      <option value="">Sin asignar (cola)</option>
                      {data.agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activeConversation.contact.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {activeConversation.contact.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
                        >
                          <Tag className="h-2.5 w-2.5 text-emerald-500" />
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Agendar visita CTA */}
              {data.canWrite && data.canWriteCalendar ? (
                <button
                  type="button"
                  onClick={openVisitModal}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                >
                  <Calendar className="h-4 w-4" />
                  Agendar visita
                </button>
              ) : null}

              {/* Sugerencia IA */}
              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-xs dark:border-emerald-400/20">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Sugerencia Gest AI
                  </span>
                  {canUseAi ? (
                    <button
                      type="button"
                      onClick={() =>
                        openGestAiCopilot(
                          `Resume la conversación con ${activeConversation.contact.fullName} y sugiéreme una respuesta profesional para avanzar hacia una visita.`
                        )
                      }
                      className="text-[11px] font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-300"
                    >
                      Pedir a IA
                    </button>
                  ) : null}
                </div>

                {activeConversation.aiSuggestedReply ? (
                  <div className="mt-2 space-y-2">
                    <p className="text-zinc-700 dark:text-zinc-300">
                      {activeConversation.aiSuggestedReply}
                    </p>
                    {data.canWrite ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftBody(
                            activeConversation.aiSuggestedReply ?? ""
                          )
                        }
                        className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-500/30 dark:text-emerald-200"
                      >
                        Usar sugerencia
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                    Usa &quot;Pedir a IA&quot; para analizar el hilo y redactar
                    una respuesta contextual.
                  </p>
                )}
              </div>

              {/* Quick Replies */}
              {data.canWrite ? (
                <div>
                  <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    Respuestas rápidas
                  </h4>
                  <div className="mt-2 space-y-1.5">
                    {QUICK_REPLIES.map((qr) => (
                      <button
                        key={qr.id}
                        type="button"
                        onClick={() => setDraftBody(qr.text)}
                        className="w-full rounded-xl border border-zinc-200/70 bg-[#F7F9F8] px-2.5 py-2 text-left text-[11px] text-zinc-700 transition-colors hover:border-emerald-500/40 hover:bg-white dark:border-white/[0.06] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:bg-[#151818]"
                      >
                        <span className="block font-semibold text-zinc-900 dark:text-zinc-100">
                          {qr.label}
                        </span>
                        <span className="line-clamp-1 text-zinc-500">
                          {qr.text}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </aside>
      </div>

      {/* Modal: Nueva conversación */}
      <Modal
        open={newChatModalOpen}
        onClose={() => {
          setNewChatModalOpen(false);
          setError(null);
        }}
        title="Iniciar conversación"
        subtitle="Vincula el hilo a un contacto y opcionalmente a la propiedad consultada."
        maxWidth="lg"
        preventClose={isMutating}
      >
        <form onSubmit={handleCreateConversation} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Contacto *
                </label>
                <select
                  required
                  value={newContactId}
                  onChange={(e) => setNewContactId(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                >
                  <option value="">Selecciona un contacto...</option>
                  {data.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                      {c.secondary ? ` (${c.secondary})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Canal
                  </label>
                  <select
                    value={newChannel}
                    onChange={(e) => setNewChannel(e.target.value as ChatChannel)}
                    className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                  >
                    <option value="whatsapp">WhatsApp (Zernio)</option>
                    <option value="instagram">Instagram (Zernio)</option>
                    <option value="messenger">Messenger (Zernio)</option>
                    <option value="portal">Portal</option>
                    <option value="telegram">Telegram</option>
                    <option value="sms">SMS</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Propiedad consultada
                  </label>
                  <select
                    value={newPropertyId}
                    onChange={(e) => setNewPropertyId(e.target.value)}
                    className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                  >
                    <option value="">Consulta general</option>
                    {data.properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Primer mensaje (opcional)
                </label>
                <textarea
                  rows={3}
                  value={newInitialMsg}
                  onChange={(e) => setNewInitialMsg(e.target.value)}
                  placeholder="Hola! Te escribimos desde la inmobiliaria..."
                  className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewChatModalOpen(false)}
                  className="h-9 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 dark:border-white/[0.08] dark:text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isMutating || !newContactId}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isMutating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  {isMutating ? "Abriendo..." : "Abrir conversación"}
                </button>
              </div>
            </form>
      </Modal>

      {/* Modal: Agendar visita desde el Inbox */}
      <Modal
        open={visitModalOpen && Boolean(activeConversation)}
        onClose={() => {
          setVisitModalOpen(false);
          setError(null);
        }}
        title="Agendar visita"
        subtitle="Se sincronizará con Calendario, Cronograma de hoy y embudo."
        maxWidth="md"
        preventClose={isMutating}
      >
        <form onSubmit={handleScheduleVisit} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Título de la visita *
                </label>
                <input
                  type="text"
                  required
                  value={visitTitle}
                  onChange={(e) => setVisitTitle(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-2 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Inicio
                  </label>
                  <input
                    type="time"
                    required
                    value={visitStart}
                    onChange={(e) => setVisitStart(e.target.value)}
                    className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-2 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Fin
                  </label>
                  <input
                    type="time"
                    required
                    value={visitEnd}
                    onChange={(e) => setVisitEnd(e.target.value)}
                    className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-2 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={visitReminder24h}
                  onChange={(e) => setVisitReminder24h(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                Programar aviso automático 24 horas antes
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVisitModalOpen(false)}
                  className="h-9 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 dark:border-white/[0.08] dark:text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isMutating}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isMutating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  {isMutating ? "Agendando..." : "Confirmar visita"}
                </button>
              </div>
            </form>
      </Modal>

      {/* Modal: Channel Connections */}
      {channelsModalOpen ? (
        <ChannelConnectionsModal
          connections={data.channelConnections}
          zernioConfigured={data.zernioConfigured}
          zernioWebhookConfigured={data.zernioWebhookConfigured}
          onClose={() => setChannelsModalOpen(false)}
        />
      ) : null}
    </div>
  );
}
