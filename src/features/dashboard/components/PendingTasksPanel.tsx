"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckSquare,
  Loader2,
  Plus,
} from "lucide-react";
import {
  normalizeTaskPriority,
  type TaskPriority,
  type TaskRow,
} from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { completeTaskAction, createTaskAction } from "../actions";
import { sortTasksByPriority, TASK_PRIORITY_META } from "../domain";

interface PendingTasksPanelProps {
  initialTasks: TaskRow[];
}

type TaskOptimisticAction =
  | { type: "add"; task: TaskRow }
  | { type: "remove"; taskId: string };

export function PendingTasksPanel({ initialTasks }: PendingTasksPanelProps) {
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
  const [showDescription, setShowDescription] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, startCreateTransition] = useTransition();
  const [, startCompleteTransition] = useTransition();
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>(
    {}
  );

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
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No pudimos guardar la tarea.");
        return;
      }

      applyTasksUpdate({ type: "add", task: result.data });
      setTitle("");
      setDescription("");
      setPriority("medium");
      setShowDescription(false);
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
            onClick={() => setShowDescription((prev) => !prev)}
            className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            {showDescription ? "Ocultar nota" : "+ Añadir nota opcional"}
          </button>
        </div>

        {showDescription ? (
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isCreating}
            placeholder="Contexto breve, propiedad o contacto relacionado..."
            className="h-9 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200 dark:placeholder:text-zinc-500"
          />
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
              const meta = TASK_PRIORITY_META[normalizeTaskPriority(task.priority)];
              const isBusy = Boolean(completingIds[task.id]);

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
                          className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)}
                        />
                        {meta.label}
                      </span>
                    </div>

                    {task.description ? (
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        {task.description}
                      </p>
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
