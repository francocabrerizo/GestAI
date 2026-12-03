"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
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
import { formatDateTimeEs } from "@/shared/lib/format";
import { approveAiProposalAction, rejectAiProposalAction } from "../actions";
import { PROPOSAL_ACTION_LABELS } from "../domain";

interface AiControlCenterClientProps {
  proposals: AiActionProposalRow[];
  logs: AuditLogRow[];
  llmStatus: LlmConfigStatus;
}

const ACTIVE_TOOLS = [
  {
    name: "1. Consulta CRM (RLS)",
    desc: "Lee propiedades, contactos, embudo, contratos, caja y equipo real de tu organización.",
  },
  {
    name: "2. Resumen de Leads & Inbox",
    desc: "Analiza hilos recientes de conversaciones para redactar resúmenes y respuestas.",
  },
  {
    name: "3. Agenda y choques 24h",
    desc: "Verifica superposiciones en calendar_events y propone visitas con recordatorio 24h.",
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
}: AiControlCenterClientProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function handleDecision(proposalId: string, decision: "approve" | "reject") {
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
                : "Modo local (falta LLM_API_KEY)"}
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Gest AI & Auditoría
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Centro de control de propuestas aprobables (
            <code className="font-mono text-xs">ai_action_proposals</code>), 6
            herramientas bajo RLS y trazabilidad append-only (
            <code className="font-mono text-xs">audit_logs</code>).
          </p>
        </div>

        <button
          type="button"
          onClick={() => openGestAiCopilot()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Sparkles className="h-4 w-4" />
          Abrir chatbox Gest AI
        </button>
      </header>

      {!llmStatus.configured ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>LLM_API_KEY pendiente de configuración:</strong> Gest AI
            opera en modo asistido local sobre datos reales de PostgreSQL y
            mantiene 100% activas las propuestas aprobables. Para habilitar el
            razonamiento conversacional completo (Gemini por defecto u OpenAI),
            agrega <code className="font-mono">LLM_PROVIDER</code>,{" "}
            <code className="font-mono">LLM_MODEL</code> y{" "}
            <code className="font-mono">LLM_API_KEY</code> en{" "}
            <code className="font-mono">.env.local</code> o en tu VPS.
          </div>
        </div>
      ) : null}

      {/* 6 Tools Matrix */}
      <section className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Herramientas activas bajo RLS (solo lectura autónoma · escrituras con
          confirmación humana)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACTIVE_TOOLS.map((t) => (
            <div
              key={t.name}
              className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]/70"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                {t.name}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {t.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {error ? (
        <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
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
            <p className="rounded-2xl border border-dashed border-zinc-300/80 p-6 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
              Sin propuestas aún. Abre el chatbox Gest AI para consultar datos o
              generar una propuesta aprobable.
            </p>
          ) : (
            <div className="space-y-3">
              {proposals.map((proposal) => {
                const isPending = proposal.status === "pending";
                const isBusy = busyId === proposal.id;
                return (
                  <div
                    key={proposal.id}
                    className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-4 dark:border-white/[0.06] dark:bg-[#090A0A]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {proposal.title}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium",
                          isPending
                            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                            : proposal.status === "executed"
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                              : "bg-zinc-200/80 text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-400"
                        )}
                      >
                        {proposal.status}
                      </span>
                    </div>
                    {proposal.reasoning ? (
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                        {proposal.reasoning}
                      </p>
                    ) : null}
                    <p className="mt-2 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                      {PROPOSAL_ACTION_LABELS[proposal.action_type] ??
                        proposal.action_type}{" "}
                      · {formatDateTimeEs(proposal.created_at)}
                    </p>

                    {isPending ? (
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(proposal.id, "approve")}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500 px-3.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          Aprobar y Ejecutar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(proposal.id, "reject")}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-zinc-200/80 px-3 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-300"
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
              Audit Logs inmutables ({logs.length})
            </h2>
          </div>

          {logs.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-zinc-300/80 p-6 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
              Sin eventos registrados todavía.
            </p>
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
                      {log.actor_type} · {log.entity_type}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    {formatDateTimeEs(log.created_at)}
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
