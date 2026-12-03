import { Bell, Calendar, Layers, Lock } from "lucide-react";
import { listUpcomingCalendarEvents } from "@/features/ai-copilot/repository";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { formatDateTimeEs } from "@/shared/lib/format";

const EVENT_TYPE_LABELS: Record<string, string> = {
  showing: "Visita",
  deadline: "Vencimiento",
  meeting: "Reunión",
  other: "Otro",
};

export async function CalendarOverview() {
  const auth = await getAuthContext();

  if (!hasPermission(auth, PERMISSIONS.CALENDAR_READ)) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold">Acceso restringido</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Tu rol no cuenta con permiso de lectura de calendario.
        </p>
      </div>
    );
  }

  const events = await listUpcomingCalendarEvents(auth.organization.id, 30);

  return (
    <div className="space-y-6">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
          <Layers className="h-3.5 w-3.5" />
          Vista mensual completa en próximo slice · Persistencia real activa
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Calendario
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Eventos reales persistidos en{" "}
          <code className="font-mono text-xs">calendar_events</code>. Los eventos
          aprobados desde el chatbox de Gest AI aparecen aquí inmediatamente.
        </p>
      </div>

      <div className="rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
            Eventos agendados ({events.length})
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Organización: {auth.organization.name}
          </span>
        </div>

        {events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300/80 p-8 text-center text-sm text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
            <Calendar className="mx-auto mb-3 h-6 w-6 text-emerald-500 dark:text-emerald-400" />
            Todavía no hay eventos en tu calendario. Abre{" "}
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              Gest AI
            </span>{" "}
            arriba a la derecha y prueba agendar una visita con confirmación
            humana.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
            {events.map((event) => (
              <div
                key={event.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                      {EVENT_TYPE_LABELS[event.event_type] ?? event.event_type}
                    </span>
                    <span className="text-sm font-medium text-zinc-950 dark:text-zinc-100">
                      {event.title}
                    </span>
                  </div>
                  {event.description ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {event.description}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-3 text-xs">
                  {event.reminder_24h_enabled ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 px-2.5 py-1 text-[11px] text-zinc-600 dark:border-white/[0.08] dark:text-zinc-300">
                      <Bell className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                      Aviso 24h
                    </span>
                  ) : null}
                  <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
                    {formatDateTimeEs(event.start_at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
