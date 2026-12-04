"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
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
import { InlineAlert, SurfaceCard, useToast } from "@/shared/ui";
import { completeTaskAction, createTaskAction } from "../actions";
import { sortTasksByPriority, TASK_PRIORITY_META } from "../domain";
import type { DashboardReferenceCatalog } from "../repository";

interface PendingTasksPanelProps {
  initialTasks: TaskRow[];
  catalog: DashboardReferenceCatalog;
  organizationId: string;
  currentUserId: string;
}

type TaskOptimisticAction =
  | { type: "add"; task: TaskRow }
  | { type: "remove"; taskId: string };

let optimisticTaskSeq = 0;

export function PendingTasksPanel({
  initialTasks,
  catalog,
  organizationId,
  currentUserId,
}: PendingTasksPanelProps) {
  const router = useRouter();
  const toast = useToast();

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
    if (cleanTitle.length < 2 || isCreating) return;

    const cleanDesc = description.trim();
    const draftPriority = priority;
    const draftAssigned = assignedTo;
    const draftProperty = propertyId;
    const draftContact = contactId;
    const draftDeal = dealId;

    optimisticTaskSeq += 1;
    const optimisticRow: TaskRow = {
      id: `optimistic-task-${optimisticTaskSeq}`,
      organization_id: organizationId,
      title: cleanTitle,
      description: cleanDesc || null,
      priority: draftPriority,
      status: "pending",
      assigned_to: draftAssigned || currentUserId,
      created_by: currentUserId,
      property_id: draftProperty || null,
      contact_id: draftContact || null,
      deal_id: draftDeal || null,
      contract_id: null,
      due_at: null,
      completed_at: null,
      created_at: new Date().toISOString(),
    };

    // 0ms instant form reset + optimistic insertion
    setError(null);
    setTitle("");
    setDescription("");
    setPriority("medium");
    setAssignedTo("");
    setPropertyId("");
    setContactId("");
    setDealId("");
    setShowExtras(false);

    startCreateTransition(async () => {
      applyTasksUpdate({ type: "add", task: optimisticRow });

      const result = await createTaskAction({
        title: cleanTitle,
        description: cleanDesc || undefined,
        priority: draftPriority,
        assignedTo: draftAssigned || undefined,
        propertyId: draftProperty || undefined,
        contactId: draftContact || undefined,
        dealId: draftDeal || undefined,
      });

      if (!result.ok || !result.data) {
        // Automatic rollback via useOptimistic + restore typed draft
        const msg = result.error ?? "No pudimos guardar la tarea.";
        setTitle(cleanTitle);
        setDescription(cleanDesc);
        setPriority(draftPriority);
        setError(msg);
        toast.error("No se pudo crear la tarea", msg);
        return;
      }

      toast.success("Tarea agregada", cleanTitle);
      router.refresh();
    });
  }

  function handleComplete(task: TaskRow) {
    if (completingIds[task.id] || task.id.startsWith("optimistic-")) return;
    setError(null);
    setCompletingIds((prev) => ({ ...prev, [task.id]: true }));

    // Brief tactile check animation (140ms) -> 0ms optimistic removal + server sync
    window.setTimeout(() => {
      startCompleteTransition(async () => {
        applyTasksUpdate({ type: "remove", taskId: task.id });

        const result = await completeTaskAction(task.id);
        setCompletingIds((prev) => {
          const next = { ...prev };
          delete next[task.id];
          return next;
        });

        if (!result.ok) {
          const msg = result.error ?? "No pudimos completar la tarea.";
          setError(msg);
          toast.error("No se pudo completar la tarea", msg);
          return;
        }

        toast.success("Tarea completada", task.title);
        router.refresh();
      });
    }, 140);
  }

  return (
    <SurfaceCard className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
            <CheckSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Tareas pendientes
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Ordenadas por prioridad operativa
            </p>
          </div>
        </div>

        <span className="rounded-full bg-[var(--bg-inset)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums ring-1 ring-inset ring-[var(--border-subtle)]">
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
            placeholder="Nueva tarea pendiente..."
            className="h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/55 focus:outline-none dark:focus:border-emerald-400/50"
          />

          <div className="flex items-center gap-2">
            <select
              aria-label="Prioridad de tarea"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500/55 focus:outline-none"
            >
              <option value="urgent">Urgente</option>
              <option value="high">Alto</option>
              <option value="medium">Medio</option>
              <option value="low">Bajo</option>
            </select>

            <button
              type="submit"
              disabled={isCreating || title.trim().length < 2}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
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
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            <Link2 className="h-3 w-3" />
            {showExtras
              ? "Ocultar nota y vínculos"
              : "+ Nota o vincular propiedad / contacto / embudo"}
          </button>
        </div>

        {showExtras ? (
          <div className="animate-gest-fade-up space-y-2 rounded-2xl bg-[var(--bg-inset)] p-3 ring-1 ring-inset ring-[var(--border-subtle)]">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Nota o contexto breve..."
              className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/55 focus:outline-none"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label="Vincular propiedad"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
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
                className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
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
                className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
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
                className="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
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
          <InlineAlert
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}
      </form>

      {/* Tasks list */}
      <div className="mt-5 flex-1">
        {tasks.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-inset)] px-4 py-10 text-center ring-1 ring-inset ring-[var(--border-subtle)]">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No hay tareas pendientes
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Crea tu primera tarea operativa arriba para priorizar el día.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {tasks.map((task) => {
              const meta =
                TASK_PRIORITY_META[normalizeTaskPriority(task.priority)];
              const isOptimistic = task.id.startsWith("optimistic-");
              const isChecking = Boolean(completingIds[task.id]);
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
                  className={cn(
                    "group flex items-start gap-3 rounded-2xl bg-[var(--bg-inset)] px-3.5 py-3 ring-1 ring-inset ring-[var(--border-subtle)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:ring-[var(--border-strong)]",
                    isChecking && "scale-[0.985] opacity-40",
                    isOptimistic && "animate-gest-fade-up opacity-80"
                  )}
                >
                  <button
                    type="button"
                    disabled={isChecking || isOptimistic}
                    onClick={() => handleComplete(task)}
                    aria-label={`Marcar "${task.title}" como completada`}
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all duration-150 active:scale-90",
                      isChecking
                        ? "animate-gest-check border-emerald-500 bg-emerald-500 text-[#090A0A] dark:border-emerald-400 dark:bg-emerald-400"
                        : "border-zinc-400/50 text-transparent hover:border-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-600 dark:border-white/[0.22] dark:hover:border-emerald-400 dark:hover:bg-emerald-400/15 dark:hover:text-emerald-400"
                    )}
                  >
                    <Check className="h-3 w-3" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p
                        className={cn(
                          "break-words text-sm font-medium text-[var(--text-primary)] transition-colors",
                          isChecking && "line-through opacity-70"
                        )}
                      >
                        {task.title}
                      </p>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                          meta.badgeClass
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            meta.dotClass
                          )}
                        />
                        {isOptimistic ? "Guardando..." : meta.label}
                      </span>
                    </div>

                    {task.description ? (
                      <p className="mt-1 break-words text-xs text-[var(--text-secondary)]">
                        {task.description}
                      </p>
                    ) : null}

                    {propLabel || contactLabel || dealLabel || memberLabel ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {propLabel ? (
                          <Link
                            href="/properties"
                            prefetch
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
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
                            prefetch
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
                          >
                            <User className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                            <span className="max-w-[120px] truncate">
                              {contactLabel}
                            </span>
                          </Link>
                        ) : null}
                        {dealLabel ? (
                          <Link
                            href="/pipeline"
                            prefetch
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
                          >
                            <Kanban className="h-2.5 w-2.5 text-emerald-500" />
                            <span className="max-w-[140px] truncate">
                              {dealLabel}
                            </span>
                          </Link>
                        ) : null}
                        {memberLabel ? (
                          <span className="text-[10px] text-[var(--text-muted)]">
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
    </SurfaceCard>
  );
}
