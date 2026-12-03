"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  Check,
  CheckSquare,
  Kanban,
  Link2,
  Loader2,
  Plus,
  User,
} from "lucide-react";
import {
  normalizeTaskPriority,
  type TaskPriority,
  type TaskRow,
} from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { completeTaskAction, createTaskAction } from "../actions";
import { sortTasksByPriority, TASK_PRIORITY_META } from "../domain";
import type { DashboardReferenceCatalog } from "../repository";

interface PendingTasksPanelProps {
  initialTasks: TaskRow[];
  catalog: DashboardReferenceCatalog;
}

type TaskOptimisticAction =
  | { type: "add"; task: TaskRow }
  | { type: "remove"; taskId: string };

export function PendingTasksPanel({
  initialTasks,
  catalog,
}: PendingTasksPanelProps) {
  const router = useRouter();
  const [tasks, applyTasksUpdate] = useOptimistic(
    sortTasksByPriority(initialTasks),
    (current: TaskRow[], action: TaskOptimisticAction): TaskRow[] => {
      if (action.type === "remove") {
        return current.filter((item) => item.id !== action.taskId);
      }
      const deduped = current.filter((item) => item.id !== action.task.id);
      return sortTasksByPriority([action.task, ...deduped]);
    }
  );

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [assignedTo, setAssignedTo] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [dealId, setDealId] = useState("");
  const [showExtras, setShowExtras] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, startCreateTransition] = useTransition();
  const [, startCompleteTransition] = useTransition();
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>(
    {}
  );

  const labelMaps = useMemo(() => {
    return {
      properties: new Map(catalog.properties.map((p) => [p.id, p.label])),
      contacts: new Map(catalog.contacts.map((c) => [c.id, c.label])),
      deals: new Map(catalog.deals.map((d) => [d.id, d.label])),
      members: new Map(catalog.members.map((m) => [m.id, m.label])),
    };
  }, [catalog]);

  function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    setError(null);

    startCreateTransition(async () => {
      const result = await createTaskAction({
        title: cleanTitle,
        description: description.trim() || undefined,
        priority,
        assignedTo: assignedTo || undefined,
        propertyId: propertyId || undefined,
        contactId: contactId || undefined,
        dealId: dealId || undefined,
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No pudimos guardar la tarea.");
        return;
      }

      applyTasksUpdate({ type: "add", task: result.data });
      setTitle("");
      setDescription("");
      setPriority("medium");
      setAssignedTo("");
      setPropertyId("");
      setContactId("");
      setDealId("");
      setShowExtras(false);
      router.refresh();
    });
  }

  function handleComplete(task: TaskRow) {
    setError(null);
    setCompletingIds((prev) => ({ ...prev, [task.id]: true }));

    startCompleteTransition(async () => {
      applyTasksUpdate({ type: "remove", taskId: task.id });

      const result = await completeTaskAction(task.id);
      setCompletingIds((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });

      if (!result.ok) {
        setError(result.error ?? "No pudimos completar la tarea.");
        return;
      }

      router.refresh();
    });
  }

  return (
    <section className="flex flex-col rounded-3xl border border-zinc-200/70 bg-white p-6 dark:border-white/[0.06] dark:bg-[#111313]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400">
            <CheckSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
              Tareas pendientes
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Ordenadas por prioridad operativa
            </p>
          </div>
        </div>

        <span className="rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-2.5 py-1 font-mono text-xs font-medium text-zinc-600 tabular-nums dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300">
          {tasks.length}
        </span>
      </div>

      {/* Quick create form */}
      <form onSubmit={handleCreate} className="mt-5 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isCreating}
            placeholder="Nueva tarea pendiente..."
            className="h-10 flex-1 rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
          />

          <div className="flex items-center gap-2">
            <select
              aria-label="Prioridad de tarea"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              disabled={isCreating}
              className="h-10 rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
            >
              <option value="urgent">Urgente</option>
              <option value="high">Alto</option>
              <option value="medium">Medio</option>
              <option value="low">Bajo</option>
            </select>

            <button
              type="submit"
              disabled={isCreating || title.trim().length < 2}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCreating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>Agregar</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowExtras((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            <Link2 className="h-3 w-3" />
            {showExtras
              ? "Ocultar nota y vínculos"
              : "+ Nota o vincular propiedad / contacto / embudo"}
          </button>
        </div>

        {showExtras ? (
          <div className="space-y-2 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3 dark:border-white/[0.06] dark:bg-[#090A0A]/60">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isCreating}
              placeholder="Nota o contexto breve..."
              className="h-9 w-full rounded-xl border border-zinc-200/80 bg-white px-3 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label="Vincular propiedad"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200/80 bg-white px-2.5 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
              >
                <option value="">Propiedad (opcional)</option>
                {catalog.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Vincular contacto"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200/80 bg-white px-2.5 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
              >
                <option value="">Contacto (opcional)</option>
                {catalog.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Vincular oportunidad"
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200/80 bg-white px-2.5 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
              >
                <option value="">Oportunidad (opcional)</option>
                {catalog.deals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Responsable de tarea"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200/80 bg-white px-2.5 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
              >
                <option value="">Asignarme a mí</option>
                {catalog.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </form>

      {/* Tasks list */}
      <div className="mt-5 flex-1">
        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-[#F7F9F8]/60 px-4 py-10 text-center dark:border-white/[0.08] dark:bg-[#090A0A]/50">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              No hay tareas pendientes
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Crea tu primera tarea operativa arriba para priorizar el día.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {tasks.map((task) => {
              const meta =
                TASK_PRIORITY_META[normalizeTaskPriority(task.priority)];
              const isBusy = Boolean(completingIds[task.id]);
              const propLabel = task.property_id
                ? labelMaps.properties.get(task.property_id)
                : null;
              const contactLabel = task.contact_id
                ? labelMaps.contacts.get(task.contact_id)
                : null;
              const dealLabel = task.deal_id
                ? labelMaps.deals.get(task.deal_id)
                : null;
              const memberLabel = task.assigned_to
                ? labelMaps.members.get(task.assigned_to)
                : null;

              return (
                <li
                  key={task.id}
                  className="group flex items-start gap-3 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 px-3.5 py-3 transition-colors hover:border-zinc-300/90 hover:bg-white dark:border-white/[0.06] dark:bg-[#090A0A]/70 dark:hover:border-white/[0.11] dark:hover:bg-[#151818]"
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleComplete(task)}
                    aria-label={`Marcar "${task.title}" como completada`}
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-300 text-transparent transition-colors hover:border-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-600 dark:border-white/[0.2] dark:hover:border-emerald-400 dark:hover:bg-emerald-400/15 dark:hover:text-emerald-400"
                  >
                    <Check className="h-3 w-3" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {task.title}
                      </p>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                          meta.badgeClass
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            meta.dotClass
                          )}
                        />
                        {meta.label}
                      </span>
                    </div>

                    {task.description ? (
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        {task.description}
                      </p>
                    ) : null}

                    {propLabel || contactLabel || dealLabel || memberLabel ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {propLabel ? (
                          <Link
                            href="/properties"
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
                          >
                            <Building2 className="h-2.5 w-2.5 text-emerald-500" />
                            <span className="max-w-[140px] truncate">
                              {propLabel}
                            </span>
                          </Link>
                        ) : null}
                        {contactLabel ? (
                          <Link
                            href="/contacts"
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
                          >
                            <User className="h-2.5 w-2.5 text-zinc-400" />
                            <span className="max-w-[120px] truncate">
                              {contactLabel}
                            </span>
                          </Link>
                        ) : null}
                        {dealLabel ? (
                          <Link
                            href="/pipeline"
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
                          >
                            <Kanban className="h-2.5 w-2.5 text-emerald-500" />
                            <span className="max-w-[140px] truncate">
                              {dealLabel}
                            </span>
                          </Link>
                        ) : null}
                        {memberLabel ? (
                          <span className="text-[10px] text-zinc-400">
                            · {memberLabel}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
