"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Compass,
  Hand,
  Loader2,
  Send,
  Sparkles,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";
import type { AiActionProposalRow } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney, formatTimeShort } from "@/shared/lib/format";
import { useToast } from "@/shared/ui";
import {
  approveAiProposalAction,
  createAiProposalAction,
  rejectAiProposalAction,
} from "../actions";
import {
  extractProposalPayload,
  getRouteContextLabel,
  PROPOSAL_ACTION_LABELS,
} from "../domain";

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  draftPrompt: string;
  onDraftPromptChange: (value: string) => void;
  initialProposals: AiActionProposalRow[];
  organizationName: string;
  organizationTimezone: string;
  canUseAi: boolean;
}

let noticeSeq = 0;
function nextNoticeId(): string {
  noticeSeq += 1;
  return `ai-notice-${noticeSeq}`;
}

interface ChatNotice {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
}

type ProposalOptimisticAction =
  | { type: "prepend"; proposal: AiActionProposalRow }
  | { type: "replace"; proposal: AiActionProposalRow };

const QUICK_PROMPTS = [
  {
    label: "Resumen real del CRM",
    prompt: "Dame un resumen real de mis propiedades, embudo sin asignar y contratos vigentes",
  },
  {
    label: "Agendar visita mañana 11:00",
    prompt: "Agendar visita Depto Palermo mañana a las 11:00",
  },
  {
    label: "Sumar tarea al cronograma",
    prompt: "Sumar al cronograma de hoy seguimiento de firma a las 17:00",
  },
  {
    label: "Crear tarea urgente",
    prompt: "Crear tarea urgente: revisar vencimientos de contratos del mes",
  },
];

export function AiCopilotDrawer({
  open,
  onClose,
  draftPrompt,
  onDraftPromptChange,
  initialProposals,
  organizationName,
  organizationTimezone,
  canUseAi,
}: AiCopilotDrawerProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const toast = useToast();

  const [proposals, applyProposalUpdate] = useOptimistic(
    initialProposals,
    (
      current: AiActionProposalRow[],
      action: ProposalOptimisticAction
    ): AiActionProposalRow[] => {
      if (action.type === "prepend") {
        const deduped = current.filter((p) => p.id !== action.proposal.id);
        return [action.proposal, ...deduped];
      }
      return current.map((p) =>
        p.id === action.proposal.id ? action.proposal : p
      );
    }
  );

  const [notices, setNotices] = useState<ChatNotice[]>([]);
  const [isSubmitting, startSubmitTransition] = useTransition();
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [, startReviewTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow || "";
    };
  }, [open, onClose]);

  const routeLabel = getRouteContextLabel(pathname);
  const pendingProposals = proposals.filter((p) => p.status === "pending");
  const historyProposals = proposals
    .filter((p) => p.status !== "pending")
    .slice(0, 8);

  function submitPrompt(rawPrompt: string) {
    const clean = rawPrompt.trim();
    if (!clean || !canUseAi || isSubmitting) return;

    setNotices((prev) => [
      ...prev,
      { id: nextNoticeId(), role: "user", text: clean },
    ]);
    onDraftPromptChange("");

    startSubmitTransition(async () => {
      const result = await createAiProposalAction({
        prompt: clean,
        pathname,
      });

      if (!result.ok) {
        setNotices((prev) => [
          ...prev,
          {
            id: nextNoticeId(),
            role: "error",
            text: result.error ?? "No se pudo procesar tu solicitud.",
          },
        ]);
        return;
      }

      for (const created of result.proposals ?? []) {
        applyProposalUpdate({ type: "prepend", proposal: created });
      }

      setNotices((prev) => [
        ...prev,
        {
          id: nextNoticeId(),
          role: "assistant",
          text:
            result.message ??
            "Consulta procesada sobre datos reales de tu organización.",
        },
      ]);

      if ((result.proposals?.length ?? 0) > 0) {
        router.refresh();
      }
    });
  }

  function handleApprove(proposalId: string) {
    if (reviewingId !== null) return;
    setReviewingId(proposalId);
    startReviewTransition(async () => {
      try {
        const result = await approveAiProposalAction(proposalId);
        if (!result.ok || !result.proposal) {
          const msg = result.error ?? "No se pudo ejecutar la propuesta.";
          toast.error(msg);
          setNotices((prev) => [
            ...prev,
            {
              id: nextNoticeId(),
              role: "error",
              text: msg,
            },
          ]);
          return;
        }

        const okMsg =
          result.message ?? "Acción aprobada y ejecutada correctamente.";
        toast.success(okMsg);
        applyProposalUpdate({ type: "replace", proposal: result.proposal });
        setNotices((prev) => [
          ...prev,
          {
            id: nextNoticeId(),
            role: "assistant",
            text: okMsg,
          },
        ]);
        router.refresh();
      } finally {
        setReviewingId(null);
      }
    });
  }

  function handleReject(proposalId: string) {
    if (reviewingId !== null) return;
    setReviewingId(proposalId);
    startReviewTransition(async () => {
      try {
        const result = await rejectAiProposalAction(proposalId);
        if (!result.ok || !result.proposal) {
          const msg = result.error ?? "No se pudo rechazar la propuesta.";
          toast.error(msg);
          setNotices((prev) => [
            ...prev,
            {
              id: nextNoticeId(),
              role: "error",
              text: msg,
            },
          ]);
          return;
        }

        const okMsg = result.message ?? "Propuesta rechazada.";
        toast.info(okMsg);
        applyProposalUpdate({ type: "replace", proposal: result.proposal });
        setNotices((prev) => [
          ...prev,
          {
            id: nextNoticeId(),
            role: "assistant",
            text: okMsg,
          },
        ]);
        router.refresh();
      } finally {
        setReviewingId(null);
      }
    });
  }

  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        className={cn(
          "fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0"
        )}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Asistente Gest AI"
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l transition-transform duration-200 ease-[var(--ease-smooth)]",
          "border-[var(--border-subtle)] bg-[var(--bg-canvas)]",
          open ? "translate-x-0" : "translate-x-full"
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/14 ring-1 ring-emerald-500/30 dark:bg-emerald-400/12 dark:ring-emerald-400/25">
              <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Gest AI
                </h2>
                <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                  Copiloto
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {organizationName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar Gest AI"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active route context strip */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/65 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <Compass className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Contexto activo:</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {routeLabel}
            </span>
          </div>
          <code className="rounded-full bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
            {pathname}
          </code>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Quick actions */}
          <div className="space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Acciones rápidas con datos reales
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={isSubmitting || !canUseAi}
                  onClick={() => submitPrompt(item.prompt)}
                  className="rounded-full border border-zinc-200/80 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-emerald-500/40 hover:text-emerald-700 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300 dark:hover:border-emerald-400/40 dark:hover:text-emerald-300"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live session messages */}
          {notices.length > 0 ? (
            <div className="space-y-2.5">
              {notices.map((notice) => (
                <div
                  key={notice.id}
                  className={cn(
                    "whitespace-pre-line break-words rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed",
                    notice.role === "user" &&
                      "ml-8 bg-emerald-500/15 text-zinc-900 dark:bg-emerald-400/15 dark:text-zinc-100",
                    notice.role === "assistant" &&
                      "mr-4 border border-zinc-200/70 bg-white text-zinc-700 dark:border-white/[0.06] dark:bg-[#111313] dark:text-zinc-300",
                    notice.role === "error" &&
                      "border border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300"
                  )}
                >
                  {notice.text}
                </div>
              ))}
            </div>
          ) : null}

          {/* Pending proposals (Human-in-the-loop) */}
          <div className="space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Propuestas pendientes de confirmación ({pendingProposals.length})
            </p>

            {pendingProposals.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-white/60 p-4 text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-[#111313]/50 dark:text-zinc-400">
                No tienes propuestas pendientes. Toda escritura en Calendario,
                Tareas, Propiedades, Contactos o Human Takeover aparecerá aquí
                para tu aprobación.
              </div>
            ) : (
              pendingProposals.map((proposal) => {
                const payload = extractProposalPayload(proposal);
                const busy = reviewingId === proposal.id;
                const actionLabel =
                  PROPOSAL_ACTION_LABELS[proposal.action_type] ??
                  proposal.action_type;

                return (
                  <div
                    key={proposal.id}
                    className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                          {payload?.kind === "create_calendar_event" ? (
                            <Calendar className="h-3 w-3" />
                          ) : payload?.kind === "create_task" ? (
                            <CheckSquare className="h-3 w-3" />
                          ) : payload?.kind === "create_property" ? (
                            <Building2 className="h-3 w-3" />
                          ) : payload?.kind === "create_contact" ? (
                            <UserPlus className="h-3 w-3" />
                          ) : payload?.kind === "enable_human_takeover" ? (
                            <Hand className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {actionLabel}
                        </span>

                        {payload?.kind === "create_calendar_event" &&
                        payload.reminder_24h_enabled ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                            <Bell className="h-3 w-3 text-emerald-500" />
                            Aviso 24h
                          </span>
                        ) : null}
                      </div>

                      <h3 className="break-words text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {proposal.title}
                      </h3>
                    </div>

                    {/* Structured Preview by Action Type */}
                    {payload?.kind === "create_calendar_event" ? (
                      <div className="space-y-2 rounded-xl bg-[#F7F9F8] p-3 text-xs dark:bg-[#090A0A]">
                        <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
                          <span>Horario propuesto</span>
                          <span className="font-mono text-[11px] font-medium text-zinc-950 dark:text-zinc-100">
                            {formatDateTimeInTimezone(
                              payload.start_at,
                              organizationTimezone
                            )}
                          </span>
                        </div>
                        {payload.conflicts.length === 0 ? (
                          <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Sin choques detectados en calendario.</span>
                          </div>
                        ) : (
                          <div className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-300">
                            <div className="flex items-center gap-1.5 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {payload.conflicts.length} choque(s):
                              </span>
                            </div>
                            <ul className="space-y-0.5 pl-5">
                              {payload.conflicts.map((conflict) => (
                                <li key={conflict.id} className="list-disc">
                                  {conflict.title} ·{" "}
                                  {formatDateTimeInTimezone(
                                    conflict.start_at,
                                    organizationTimezone
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ) : payload?.kind === "add_daily_schedule_item" ? (
                      <div className="flex items-center justify-between rounded-xl bg-[#F7F9F8] p-3 text-xs text-zinc-600 dark:bg-[#090A0A] dark:text-zinc-300">
                        <span>Cronograma ({payload.scheduled_date})</span>
                        <span className="font-mono text-[11px] font-medium text-zinc-950 dark:text-zinc-100">
                          {formatTimeShort(payload.scheduled_time)}
                        </span>
                      </div>
                    ) : payload?.kind === "create_property" ? (
                      <div className="rounded-xl bg-[#F7F9F8] p-3 text-xs text-zinc-600 dark:bg-[#090A0A] dark:text-zinc-300">
                        <span>
                          {payload.operation_type === "rent"
                            ? "Alquiler"
                            : "Venta"}
                          {payload.price !== null
                            ? ` · ${formatMoney(payload.price, payload.currency)}`
                            : ""}
                          {payload.neighborhood
                            ? ` · ${payload.neighborhood}`
                            : ""}
                        </span>
                      </div>
                    ) : payload?.kind === "create_contact" ? (
                      <div className="rounded-xl bg-[#F7F9F8] p-3 text-xs text-zinc-600 dark:bg-[#090A0A] dark:text-zinc-300">
                        <span>
                          Roles: {payload.contact_roles.join(", ")}
                          {payload.phone ? ` · ${payload.phone}` : ""}
                        </span>
                      </div>
                    ) : null}

                    {proposal.reasoning ? (
                      <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                        {proposal.reasoning}
                      </p>
                    ) : null}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={reviewingId !== null}
                        onClick={() => handleApprove(proposal.id)}
                        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        {busy ? "Ejecutando..." : "Aprobar y Ejecutar"}
                      </button>

                      <button
                        type="button"
                        disabled={reviewingId !== null}
                        onClick={() => handleReject(proposal.id)}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-60 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Rechazar
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Persisted proposal history */}
          {historyProposals.length > 0 ? (
            <div className="space-y-2.5 pt-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Historial reciente
              </p>
              <div className="space-y-2">
                {historyProposals.map((proposal) => {
                  const isExecuted = proposal.status === "executed";
                  const isRejected = proposal.status === "rejected";
                  return (
                    <div
                      key={proposal.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-white/80 px-3.5 py-2.5 dark:border-white/[0.06] dark:bg-[#111313]/80"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {proposal.title}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {PROPOSAL_ACTION_LABELS[proposal.action_type] ??
                            proposal.action_type}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-medium",
                          isExecuted &&
                            "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
                          isRejected &&
                            "bg-zinc-200/80 text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-400",
                          !isExecuted &&
                            !isRejected &&
                            "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        )}
                      >
                        {isExecuted
                          ? "Ejecutada"
                          : isRejected
                            ? "Rechazada"
                            : proposal.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Prompt composer */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitPrompt(draftPrompt);
          }}
          className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          {!canUseAi ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Tu rol actual no tiene permiso para operar con Gest AI.
            </p>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftPrompt}
                onChange={(e) => onDraftPromptChange(e.target.value)}
                disabled={isSubmitting}
                placeholder="Consulta tus datos o pide agendar / crear..."
                className="h-10 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none dark:focus:border-emerald-400/50"
              />
              <button
                type="submit"
                disabled={isSubmitting || draftPrompt.trim().length < 3}
                aria-label="Enviar a Gest AI"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
          )}
        </form>
      </aside>
    </>
  );
}
