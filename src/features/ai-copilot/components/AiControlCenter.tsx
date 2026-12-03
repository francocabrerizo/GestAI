import { Activity, Layers, Lock, Sparkles } from "lucide-react";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { formatDateTimeEs } from "@/shared/lib/format";
import { listAiActionProposals, listRecentAuditLogs } from "../repository";

export async function AiControlCenter() {
  const auth = await getAuthContext();

  if (!hasPermission(auth, PERMISSIONS.AI_USE)) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold">Acceso restringido</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Tu rol no tiene permiso para operar el centro Gest AI.
        </p>
      </div>
    );
  }

  const [proposals, logs] = await Promise.all([
    listAiActionProposals(auth.organization.id, 20),
    hasPermission(auth, PERMISSIONS.LOGS_READ)
      ? listRecentAuditLogs(auth.organization.id, 20)
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
          <Layers className="h-3.5 w-3.5" />
          Automatizaciones avanzadas en próximo slice · Trazabilidad real activa
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Gest AI & Auditoría
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Registro real de propuestas de IA (
          <code className="font-mono text-xs">ai_action_proposals</code>) y
          eventos de auditoría (
          <code className="font-mono text-xs">audit_logs</code>).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Propuestas de acción ({proposals.length})
            </h2>
          </div>

          {proposals.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-zinc-300/80 p-6 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
              Sin propuestas aún. Abre el chatbox Gest AI en la esquina superior
              derecha para probar una solicitud de agenda.
            </p>
          ) : (
            <div className="space-y-2.5">
              {proposals.map((proposal) => (
                <div
                  key={proposal.id}
                  className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                      {proposal.title}
                    </span>
                    <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                      {proposal.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    {proposal.reasoning}
                  </p>
                  <p className="mt-2 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    {proposal.action_type} · {formatDateTimeEs(proposal.created_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
              Audit Logs ({logs.length})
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
