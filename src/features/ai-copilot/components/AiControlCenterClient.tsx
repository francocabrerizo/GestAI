"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Loader2,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { LlmConfigStatus } from "@/shared/ai/provider";
import type { AiActionProposalRow, AuditLogRow } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { EmptyState, InlineAlert } from "@/shared/ui";
import { approveAiProposalAction, rejectAiProposalAction } from "../actions";
import { PROPOSAL_ACTION_LABELS } from "../domain";

const PROPOSAL_STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  approved: "Aprobada",
  executed: "Ejecutada",
  rejected: "Rechazada",
  failed: "Fallida",
};

const ACTOR_TYPE_LABELS: Record<string, string> = {
  user: "Usuario",
  ai_agent: "Gest AI",
  system: "Sistema",
};

interface AiControlCenterClientProps {
  proposals: AiActionProposalRow[];
  logs: AuditLogRow[];
  llmStatus: LlmConfigStatus;
  organizationTimezone: string;
}

const ACTIVE_TOOLS = [
  {
    name: "1. Consulta CRM segura",
    desc: "Lee propiedades, contactos, embudo, contratos, caja y equipo real de tu organización.",
  },
  {
    name: "2. Resumen de Leads & Inbox",
    desc: "Analiza hilos recientes de conversaciones para redactar resúmenes y respuestas.",
  },
  {
    name: "3. Agenda y choques 24h",
    desc: "Verifica superposiciones en el calendario y propone visitas con recordatorio 24h.",
  },
  {
    name: "4. Tareas y Cronograma diario",
    desc: "Propone tareas priorizadas o actividades con etiqueta IA para hoy.",
  },
  {
    name: "5. Alta guiada (Propiedades / Contactos)",
    desc: "Prepara borradores aprobables para cargar fichas sin perder contexto.",
  },
  {
    name: "6. Human Takeover",
    desc: "Propone pausar la IA en una conversación cuando requiere atención humana directa.",
  },
];

export function AiControlCenterClient({
  proposals,
  logs,
  llmStatus,
  organizationTimezone,
}: AiControlCenterClientProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function handleDecision(proposalId: string, decision: "approve" | "reject") {
    if (busyId !== null) return;
    setError(null);
    setFeedback(null);
    setBusyId(proposalId);

    startTransition(async () => {
      try {
        const res =
          decision === "approve"
            ? await approveAiProposalAction(proposalId)
            : await rejectAiProposalAction(proposalId);
        if (!res.ok) {
          setError(res.error ?? "No se pudo procesar la propuesta.");
          return;
        }
        setFeedback(res.message ?? "Propuesta procesada.");
        router.refresh();
      } finally {
        setBusyId(null);
      }
    });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
                llmStatus.configured
                  ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                  : "bg-amber-500/12 text-amber-800 dark:bg-amber-400/12 dark:text-amber-300"
              )}
            >
              <Cpu className="h-3.5 w-3.5" />
              Proveedor agnóstico: {llmStatus.provider.toUpperCase()} (
              {llmStatus.model}) ·{" "}
              {llmStatus.configured
                ? "LLM Activo"
                : "Modo asistido local"}
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Gest AI & Auditoría
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Centro de control de propuestas aprobables, 6 herramientas de
            lectura segura y trazabilidad inmutable de acciones del equipo y la
            IA.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openGestAiCopilot()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
        >
          <Sparkles className="h-4 w-4" />
          Abrir chatbox Gest AI
        </button>
      </header>

      {!llmStatus.configured ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modelo conversacional en modo asistido local:</strong> Gest
            AI opera sobre tus datos reales y mantiene 100% activas las
            propuestas aprobables. Para habilitar el razonamiento conversacional
            completo (Gemini u OpenAI), configura la clave del proveedor LLM en
            las variables del servidor.
          </div>
        </div>
      ) : null}

      {/* 6 Tools Matrix */}
      <section className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Herramientas activas (solo lectura autónoma · escrituras con
          confirmación humana)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACTIVE_TOOLS.map((t) => (
            <div
              key={t.name}
              className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]/70"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                {t.name}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                {t.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {error ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {feedback ? (
        <InlineAlert
          variant="success"
          message={feedback}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Proposals Column */}
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Propuestas de acción ({proposals.length})
            </h2>
          </div>

          {proposals.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="h-5 w-5" />}
              title="Sin propuestas de acción"
              description="Abre el chatbox Gest AI para consultar datos o generar una propuesta aprobable."
            />
          ) : (
            <div className="space-y-3">
              {proposals.map((proposal) => {
                const isPending = proposal.status === "pending";
                const isBusy = busyId === proposal.id;
                const anyBusy = busyId !== null;
                return (
                  <div
                    key={proposal.id}
                    className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-4 dark:border-white/[0.06] dark:bg-[#090A0A]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="break-words text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {proposal.title}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          isPending
                            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                            : proposal.status === "executed"
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                              : proposal.status === "failed"
                                ? "bg-red-500/12 text-red-700 dark:text-red-300"
                                : "bg-zinc-200/80 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300"
                        )}
                      >
                        {PROPOSAL_STATUS_LABELS[proposal.status] ??
                          proposal.status}
                      </span>
                    </div>
                    {proposal.reasoning ? (
                      <p className="mt-1 break-words text-xs text-zinc-600 dark:text-zinc-400">
                        {proposal.reasoning}
                      </p>
                    ) : null}
                    <p className="mt-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {PROPOSAL_ACTION_LABELS[proposal.action_type] ??
                        proposal.action_type}{" "}
                      ·{" "}
                      {formatDateTimeInTimezone(
                        proposal.created_at,
                        organizationTimezone
                      )}
                    </p>

                    {isPending ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={anyBusy}
                          onClick={() => handleDecision(proposal.id, "approve")}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500 px-3.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          {isBusy ? "Ejecutando..." : "Aprobar y Ejecutar"}
                        </button>
                        <button
                          type="button"
                          disabled={anyBusy}
                          onClick={() => handleDecision(proposal.id, "reject")}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-zinc-200/80 px-3 text-[11px] font-medium text-zinc-600 transition-colors hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:text-zinc-100"
                        >
                          <XCircle className="h-3 w-3" />
                          Rechazar
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Audit Logs Column */}
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Registro de auditoría ({logs.length})
            </h2>
          </div>

          {logs.length === 0 ? (
            <EmptyState
              icon={<Activity className="h-5 w-5" />}
              title="Sin eventos registrados"
              description="Las aprobaciones, cambios y acciones de Gest AI aparecerán aquí en orden cronológico."
            />
          ) : (
            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {log.action}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {ACTOR_TYPE_LABELS[log.actor_type] ?? log.actor_type} ·{" "}
                      {log.entity_type}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {formatDateTimeInTimezone(
                      log.created_at,
                      organizationTimezone
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
