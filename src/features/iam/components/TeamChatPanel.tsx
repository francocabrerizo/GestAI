"use client";

import {
  useCallback,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { Hash, Loader2, MessageSquare, Send, User } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { InlineAlert } from "@/shared/ui";
import { refreshTeamMessagesAction, sendTeamMessageAction } from "../actions";
import type { TeamMemberItem, TeamMessageItem } from "../domain";

const TEAM_CHAT_POLL_MS = 10_000;

let optimisticMsgSeq = 0;
function nextOptimisticMsgId(): string {
  optimisticMsgSeq += 1;
  return `optimistic-team-msg-${optimisticMsgSeq}`;
}

interface TeamChatPanelProps {
  currentUserId: string;
  currentUserName: string;
  organizationTimezone: string;
  members: TeamMemberItem[];
  initialMessages: TeamMessageItem[];
  channelScope: "general" | "direct";
  directRecipientUserId: string | null;
  onSelectGeneral: () => void;
  onSelectDirect: (recipientUserId: string) => void;
}

export function TeamChatPanel({
  currentUserId,
  currentUserName,
  organizationTimezone,
  members,
  initialMessages,
  channelScope,
  directRecipientUserId,
  onSelectGeneral,
  onSelectDirect,
}: TeamChatPanelProps) {
  const [polledState, setPolledState] = useState<{
    baseRef: TeamMessageItem[];
    messages: TeamMessageItem[];
  } | null>(null);
  const serverMessages =
    polledState && polledState.baseRef === initialMessages
      ? polledState.messages
      : initialMessages;
  const [messages, addOptimisticMessage] = useOptimistic(
    serverMessages,
    (current: TeamMessageItem[], next: TeamMessageItem): TeamMessageItem[] => {
      if (current.some((m) => m.id === next.id)) return current;
      return [...current, next];
    }
  );

  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSending, startSendTransition] = useTransition();
  const feedRef = useRef<HTMLDivElement>(null);
  const pollingRef = useRef(false);
  const pollSeqRef = useRef(0);

  const pollLatestMessages = useCallback(async () => {
    if (pollingRef.current) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    pollingRef.current = true;
    const seq = ++pollSeqRef.current;
    try {
      const res = await refreshTeamMessagesAction();
      if (seq !== pollSeqRef.current) return;
      if (res.ok && res.data) {
        const freshMessages = res.data;
        setPolledState({
          baseRef: initialMessages,
          messages: freshMessages,
        });
      }
    } catch {
      // Silencioso en polling de fondo para no interrumpir la escritura
    } finally {
      pollingRef.current = false;
    }
  }, [initialMessages]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void pollLatestMessages();
    }, TEAM_CHAT_POLL_MS);

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void pollLatestMessages();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [pollLatestMessages]);

  const teammates = members.filter(
    (m) => m.userId !== currentUserId && m.isActive
  );
  const activeRecipient =
    teammates.find((m) => m.userId === directRecipientUserId) ??
    teammates[0] ??
    null;

  const visibleMessages = messages.filter((msg) => {
    if (channelScope === "general") {
      return msg.channelScope === "general";
    }
    if (!activeRecipient) return false;
    return (
      msg.channelScope === "direct" &&
      ((msg.senderUserId === currentUserId &&
        msg.recipientUserId === activeRecipient.userId) ||
        (msg.senderUserId === activeRecipient.userId &&
          msg.recipientUserId === currentUserId))
    );
  });

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [visibleMessages.length, channelScope, activeRecipient?.userId]);

  function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = body.trim();
    if (!clean || isSending) return;
    if (channelScope === "direct" && !activeRecipient) {
      setError("Agrega al menos otro miembro activo para mensajes directos.");
      return;
    }

    setError(null);
    setBody("");

    const recipientId =
      channelScope === "direct" ? (activeRecipient?.userId ?? null) : null;

    startSendTransition(async () => {
      // Invalidar cualquier respuesta de polling en vuelo para que no sobrescriba el mensaje enviado
      pollSeqRef.current += 1;
      addOptimisticMessage({
        id: nextOptimisticMsgId(),
        channelScope,
        senderUserId: currentUserId,
        senderName: currentUserName,
        recipientUserId: recipientId,
        recipientName: activeRecipient?.fullName ?? null,
        body: clean,
        createdAt: new Date().toISOString(),
      });

      const result = await sendTeamMessageAction({
        channelScope,
        recipientUserId: recipientId,
        body: clean,
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No se pudo enviar el mensaje.");
        return;
      }

      pollSeqRef.current += 1;
      const saved = result.data;
      setPolledState((prev) => {
        const current =
          prev && prev.baseRef === initialMessages
            ? prev.messages
            : initialMessages;
        return {
          baseRef: initialMessages,
          messages: current.some((m) => m.id === saved.id)
            ? current
            : [...current, saved],
        };
      });
    });
  }

  return (
    <section className="flex h-[580px] flex-col rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]">
      {/* Header */}
      <div className="border-b border-zinc-200/70 px-5 py-4 dark:border-white/[0.06]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                Chat interno de equipo
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Mensajería interna de tu inmobiliaria
              </p>
            </div>
          </div>
        </div>

        {/* Scope switcher */}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectGeneral}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
              channelScope === "general"
                ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                : "text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.05]"
            )}
          >
            <Hash className="h-3 w-3" />
            General
          </button>

          <button
            type="button"
            disabled={teammates.length === 0}
            onClick={() => {
              if (activeRecipient) onSelectDirect(activeRecipient.userId);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors disabled:opacity-45",
              channelScope === "direct"
                ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                : "text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.05]"
            )}
          >
            <User className="h-3 w-3" />
            Directo
          </button>
        </div>

        {channelScope === "direct" ? (
          <div className="mt-2.5">
            {teammates.length === 0 ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Crea otro miembro en tu equipo para habilitar mensajes directos
                1 a 1.
              </p>
            ) : (
              <select
                aria-label="Seleccionar compañero"
                value={activeRecipient?.userId ?? ""}
                onChange={(e) => onSelectDirect(e.target.value)}
                className="h-8 w-full rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs text-zinc-800 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
              >
                {teammates.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    Chat con {member.fullName} ({member.roleName})
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : null}
      </div>

      {/* Messages feed */}
      <div
        ref={feedRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {visibleMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300/70 p-6 text-center dark:border-white/[0.08]">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {channelScope === "general"
                ? "Canal general sin mensajes aún"
                : `Sin mensajes con ${activeRecipient?.fullName ?? "este miembro"}`}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              Escribe el primer mensaje operativo para coordinar con tu equipo.
            </p>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isMine = msg.senderUserId === currentUserId;
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-1",
                  isMine ? "items-end" : "items-start"
                )}
              >
                <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                  <span className="font-medium text-zinc-600 dark:text-zinc-300">
                    {isMine ? "Tú" : msg.senderName}
                  </span>
                  <span>·</span>
                  <span className="font-mono">
                    {formatDateTimeInTimezone(
                      msg.createdAt,
                      organizationTimezone
                    )}
                  </span>
                </div>
                <div
                  className={cn(
                    "max-w-[85%] break-words rounded-2xl px-3.5 py-2 text-xs leading-relaxed",
                    isMine
                      ? "bg-emerald-500/15 text-zinc-950 dark:bg-emerald-400/15 dark:text-zinc-100"
                      : "border border-zinc-200/70 bg-[#F7F9F8] text-zinc-800 dark:border-white/[0.06] dark:bg-[#090A0A] dark:text-zinc-200"
                  )}
                >
                  {msg.body}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="border-t border-zinc-200/70 p-3.5 dark:border-white/[0.06]"
      >
        {error ? (
          <div className="mb-2">
            <InlineAlert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={isSending || (channelScope === "direct" && !activeRecipient)}
            placeholder={
              channelScope === "general"
                ? "Mensaje al canal general..."
                : `Mensaje privado para ${activeRecipient?.fullName ?? "..."}`
            }
            className="h-10 flex-1 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-4 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          <button
            type="submit"
            disabled={
              isSending ||
              body.trim().length === 0 ||
              (channelScope === "direct" && !activeRecipient)
            }
            aria-label="Enviar mensaje al equipo"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
