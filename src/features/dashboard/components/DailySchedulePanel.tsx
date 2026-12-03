"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarClock,
  Check,
  Loader2,
  Plus,
  Sparkles,
  User,
} from "lucide-react";
import type { DailyScheduleItemRow } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { formatTimeShort } from "@/shared/lib/format";
import {
  completeDailyScheduleItemAction,
  createDailyScheduleItemAction,
} from "../actions";
import { sortDailyScheduleItems } from "../domain";

interface DailySchedulePanelProps {
  initialItems: DailyScheduleItemRow[];
  todayLabel: string;
}

type ScheduleOptimisticAction =
  | { type: "add"; item: DailyScheduleItemRow }
  | { type: "remove"; itemId: string };

export function DailySchedulePanel({
  initialItems,
  todayLabel,
}: DailySchedulePanelProps) {
  const router = useRouter();
  const [items, applyScheduleUpdate] = useOptimistic(
    sortDailyScheduleItems(initialItems),
    (
      current: DailyScheduleItemRow[],
      action: ScheduleOptimisticAction
    ): DailyScheduleItemRow[] => {
      if (action.type === "remove") {
        return current.filter((row) => row.id !== action.itemId);
      }
      const deduped = current.filter((row) => row.id !== action.item.id);
      return sortDailyScheduleItems([...deduped, action.item]);
    }
  );

  const [title, setTitle] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isAdding, startAddTransition] = useTransition();
  const [, startCompleteTransition] = useTransition();
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>(
    {}
  );

  function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    setError(null);

    startAddTransition(async () => {
      const result = await createDailyScheduleItemAction({
        title: cleanTitle,
        scheduledTime: scheduledTime || undefined,
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No pudimos agregar la actividad del día.");
        return;
      }

      applyScheduleUpdate({ type: "add", item: result.data });
      setTitle("");
      setScheduledTime("");
      router.refresh();
    });
  }

  function handleCheck(item: DailyScheduleItemRow) {
    setError(null);
    setCompletingIds((prev) => ({ ...prev, [item.id]: true }));

    startCompleteTransition(async () => {
      // Desaparece reactivamente del cronograma diario al tildarlo
      applyScheduleUpdate({ type: "remove", itemId: item.id });

      const result = await completeDailyScheduleItemAction(item.id);
      setCompletingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });

      if (!result.ok) {
        setError(result.error ?? "No se pudo completar la actividad.");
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
            <CalendarClock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
              Cronograma diario
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {todayLabel}
            </p>
          </div>
        </div>

        <span className="rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-2.5 py-1 font-mono text-xs font-medium text-zinc-600 tabular-nums dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300">
          {items.length}
        </span>
      </div>

      {/* Quick add broker daily item */}
      <form onSubmit={handleAdd} className="mt-5 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isAdding}
            placeholder="Añadir al cronograma de hoy..."
            className="h-10 flex-1 rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
          />

          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="Hora programada"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              disabled={isAdding}
              className="h-10 rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-700 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
            />

            <button
              type="submit"
              disabled={isAdding || title.trim().length < 2}
              aria-label="Añadir al cronograma diario"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAdding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {error ? (
          <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </form>

      {/* Reactive chronological timeline */}
      <div className="mt-5 flex-1">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-[#F7F9F8]/60 px-4 py-10 text-center dark:border-white/[0.08] dark:bg-[#090A0A]/50">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Cronograma despejado por hoy
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Suma una actividad manual arriba o aprueba una sugerencia desde
              Gest AI.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const isAi = item.source === "ai";
              const isBusy = Boolean(completingIds[item.id]);

              return (
                <li
                  key={item.id}
                  className="group flex items-center gap-3 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 px-3.5 py-3 transition-all hover:border-zinc-300/90 hover:bg-white dark:border-white/[0.06] dark:bg-[#090A0A]/70 dark:hover:border-white/[0.11] dark:hover:bg-[#151818]"
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={false}
                    disabled={isBusy}
                    onClick={() => handleCheck(item)}
                    aria-label={`Completar "${item.title}" y retirar del cronograma`}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-zinc-300 text-transparent transition-colors hover:border-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-600 dark:border-white/[0.2] dark:hover:border-emerald-400 dark:hover:bg-emerald-400/15 dark:hover:text-emerald-400"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>

                  <span className="w-14 shrink-0 font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    {formatTimeShort(item.scheduled_time)}
                  </span>

                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </p>

                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      isAi
                        ? "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300"
                        : "border-zinc-200/80 bg-white text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-400"
                    )}
                  >
                    {isAi ? (
                      <>
                        <Sparkles className="h-2.5 w-2.5" />
                        IA
                      </>
                    ) : (
                      <>
                        <User className="h-2.5 w-2.5" />
                        Broker
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="mt-4 text-[11px] text-zinc-400 dark:text-zinc-500">
        Al tildar un ítem se marca completado en Supabase, se audita y se retira
        automáticamente de la vista de hoy.
      </p>
    </section>
  );
}
