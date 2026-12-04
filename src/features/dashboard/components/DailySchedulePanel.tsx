"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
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
import { InlineAlert, SurfaceCard, useToast } from "@/shared/ui";
import {
  completeDailyScheduleItemAction,
  createDailyScheduleItemAction,
} from "../actions";
import { sortDailyScheduleItems } from "../domain";
import type { DashboardReferenceCatalog } from "../repository";

interface DailySchedulePanelProps {
  initialItems: DailyScheduleItemRow[];
  todayLabel: string;
  todayIso: string;
  organizationId: string;
  currentUserId: string;
  catalog: DashboardReferenceCatalog;
}

type ScheduleOptimisticAction =
  | { type: "add"; item: DailyScheduleItemRow }
  | { type: "remove"; itemId: string };

let optimisticScheduleSeq = 0;

function getRelatedEntityLink(
  entityType: string | null
): { href: string; label: string } | null {
  switch (entityType) {
    case "calendar_event":
      return { href: "/calendar", label: "Calendario" };
    case "property":
      return { href: "/properties", label: "Propiedad" };
    case "contact":
      return { href: "/contacts", label: "Contacto" };
    case "deal":
      return { href: "/pipeline", label: "Embudo" };
    default:
      return null;
  }
}

export function DailySchedulePanel({
  initialItems,
  todayLabel,
  todayIso,
  organizationId,
  currentUserId,
  catalog,
}: DailySchedulePanelProps) {
  const router = useRouter();
  const toast = useToast();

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
  const [relatedChoice, setRelatedChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isAdding, startAddTransition] = useTransition();
  const [, startCompleteTransition] = useTransition();
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>(
    {}
  );

  function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2 || isAdding) return;

    const draftTime = scheduledTime;
    const draftChoice = relatedChoice;

    let relatedEntityType:
      | "property"
      | "contact"
      | "deal"
      | "calendar_event"
      | undefined;
    let relatedEntityId: string | undefined;

    if (draftChoice.includes(":")) {
      const [type, id] = draftChoice.split(":");
      if (
        type === "property" ||
        type === "contact" ||
        type === "deal" ||
        type === "calendar_event"
      ) {
        relatedEntityType = type;
        relatedEntityId = id;
      }
    }

    optimisticScheduleSeq += 1;
    const optimisticRow: DailyScheduleItemRow = {
      id: `optimistic-sched-${optimisticScheduleSeq}`,
      organization_id: organizationId,
      title: cleanTitle,
      scheduled_date: todayIso,
      scheduled_time: draftTime ? `${draftTime}:00` : null,
      source: "broker",
      status: "pending",
      sort_order: 0,
      assigned_to: currentUserId,
      related_entity_type: relatedEntityType ?? null,
      related_entity_id: relatedEntityId ?? null,
      completed_at: null,
      created_at: new Date().toISOString(),
    };

    // 0ms instant form clear + optimistic insertion
    setError(null);
    setTitle("");
    setScheduledTime("");
    setRelatedChoice("");

    startAddTransition(async () => {
      applyScheduleUpdate({ type: "add", item: optimisticRow });

      const result = await createDailyScheduleItemAction({
        title: cleanTitle,
        scheduledTime: draftTime || undefined,
        relatedEntityType,
        relatedEntityId,
      });

      if (!result.ok || !result.data) {
        // Automatic rollback via useOptimistic + restore input
        const msg = result.error ?? "No pudimos agregar la actividad del día.";
        setTitle(cleanTitle);
        setScheduledTime(draftTime);
        setRelatedChoice(draftChoice);
        setError(msg);
        toast.error("No se pudo agregar al cronograma", msg);
        return;
      }

      toast.success("Agregado al cronograma", cleanTitle);
      router.refresh();
    });
  }

  function handleCheck(item: DailyScheduleItemRow) {
    if (completingIds[item.id] || item.id.startsWith("optimistic-")) return;
    setError(null);
    setCompletingIds((prev) => ({ ...prev, [item.id]: true }));

    // Brief tactile check animation (140ms) -> 0ms optimistic removal + server sync
    window.setTimeout(() => {
      startCompleteTransition(async () => {
        applyScheduleUpdate({ type: "remove", itemId: item.id });

        const result = await completeDailyScheduleItemAction(item.id);
        setCompletingIds((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });

        if (!result.ok) {
          const msg = result.error ?? "No se pudo completar la actividad.";
          setError(msg);
          toast.error("No se pudo completar", msg);
          return;
        }

        toast.success("Actividad completada", item.title);
        router.refresh();
      });
    }, 140);
  }

  return (
    <SurfaceCard className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Cronograma diario
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {todayLabel}
            </p>
          </div>
        </div>

        <span className="rounded-full bg-[var(--bg-inset)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums ring-1 ring-inset ring-[var(--border-subtle)]">
          {items.length}
        </span>
      </div>

      {/* Quick add broker daily item */}
      <form onSubmit={handleAdd} className="mt-5 space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Añadir al cronograma de hoy..."
            className="h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/55 focus:outline-none dark:focus:border-emerald-400/50"
          />

          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="Hora programada"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 font-mono text-xs text-[var(--text-primary)] focus:border-emerald-500/55 focus:outline-none"
            />

            <button
              type="submit"
              disabled={isAdding || title.trim().length < 2}
              aria-label="Añadir al cronograma diario"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
            >
              {isAdding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {catalog.properties.length > 0 || catalog.deals.length > 0 ? (
          <select
            aria-label="Vincular registro opcional"
            value={relatedChoice}
            onChange={(e) => setRelatedChoice(e.target.value)}
            className="h-8 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[11px] text-[var(--text-secondary)] focus:border-emerald-500/55 focus:outline-none"
          >
            <option value="">Sin vínculo de registro (opcional)</option>
            {catalog.deals.slice(0, 15).map((d) => (
              <option key={`deal:${d.id}`} value={`deal:${d.id}`}>
                Embudo: {d.label}
              </option>
            ))}
            {catalog.properties.slice(0, 15).map((p) => (
              <option key={`property:${p.id}`} value={`property:${p.id}`}>
                Propiedad: {p.label}
              </option>
            ))}
            {catalog.contacts.slice(0, 15).map((c) => (
              <option key={`contact:${c.id}`} value={`contact:${c.id}`}>
                Contacto: {c.label}
              </option>
            ))}
          </select>
        ) : null}

        {error ? (
          <InlineAlert
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}
      </form>

      {/* Reactive chronological timeline */}
      <div className="mt-5 flex-1">
        {items.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-inset)] px-4 py-10 text-center ring-1 ring-inset ring-[var(--border-subtle)]">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Cronograma despejado por hoy
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Suma una actividad arriba o aprueba una sugerencia desde Gest AI.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const isAi = item.source === "ai";
              const isOptimistic = item.id.startsWith("optimistic-");
              const isChecking = Boolean(completingIds[item.id]);
              const entityLink = getRelatedEntityLink(item.related_entity_type);

              return (
                <li
                  key={item.id}
                  className={cn(
                    "group flex items-center gap-3 rounded-2xl bg-[var(--bg-inset)] px-3.5 py-3 ring-1 ring-inset ring-[var(--border-subtle)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:ring-[var(--border-strong)]",
                    isChecking && "translate-x-1 scale-[0.985] opacity-35",
                    isOptimistic && "animate-gest-fade-up opacity-80"
                  )}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isChecking}
                    disabled={isChecking || isOptimistic}
                    onClick={() => handleCheck(item)}
                    aria-label={`Completar "${item.title}" y retirar del cronograma`}
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all duration-150 active:scale-90",
                      isChecking
                        ? "animate-gest-check border-emerald-500 bg-emerald-500 text-[#090A0A] dark:border-emerald-400 dark:bg-emerald-400"
                        : "border-zinc-400/50 text-transparent hover:border-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-600 dark:border-white/[0.22] dark:hover:border-emerald-400 dark:hover:bg-emerald-400/15 dark:hover:text-emerald-400"
                    )}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>

                  <span className="w-12 shrink-0 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    {formatTimeShort(item.scheduled_time)}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "truncate text-sm font-medium text-[var(--text-primary)]",
                        isChecking && "line-through opacity-70"
                      )}
                    >
                      {item.title}
                    </p>
                    {entityLink ? (
                      <Link
                        href={entityLink.href}
                        prefetch
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                      >
                        <Calendar className="h-2.5 w-2.5" />
                        Ver en {entityLink.label}
                      </Link>
                    ) : null}
                  </div>

                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      isAi
                        ? "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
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

      <p className="mt-4 text-[11px] text-[var(--text-muted)]">
        Al tildar una actividad se marca completada, se audita y se retira de la
        pizarra de hoy.
      </p>
    </SurfaceCard>
  );
}
