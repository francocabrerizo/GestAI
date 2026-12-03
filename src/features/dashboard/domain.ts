import {
  normalizeTaskPriority,
  type Currency,
  type DailyScheduleItemRow,
  type TaskPriority,
  type TaskRow,
} from "@/shared/db/types";

export interface DashboardMetrics {
  rentedPropertiesCount: number;
  paidPropertiesCount: number;
  collectedAmount: number;
  expectedMonthlyAmount: number;
  collectionProgressPercent: number;
  currency: Currency;
  secondaryCurrency?: Currency;
  secondaryCollectedAmount?: number;
  secondaryExpectedAmount?: number;
  periodMonthLabel: string;
}

export const TASK_PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  {
    label: string;
    dotClass: string;
    badgeClass: string;
  }
> = {
  urgent: {
    label: "Urgente",
    dotClass: "bg-red-500 dark:bg-red-400",
    badgeClass:
      "border-red-500/20 bg-red-500/10 text-red-700 dark:border-red-400/20 dark:bg-red-400/10 dark:text-red-300",
  },
  high: {
    label: "Alto",
    dotClass: "bg-amber-500 dark:bg-amber-400",
    badgeClass:
      "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300",
  },
  medium: {
    label: "Medio",
    dotClass: "bg-emerald-500 dark:bg-emerald-400",
    badgeClass:
      "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300",
  },
  low: {
    label: "Bajo",
    dotClass: "bg-zinc-400 dark:bg-zinc-500",
    badgeClass:
      "border-zinc-300/70 bg-zinc-100 text-zinc-600 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-zinc-400",
  },
};

export function sortTasksByPriority(tasks: readonly TaskRow[]): TaskRow[] {
  return [...tasks].sort((a, b) => {
    const rankDiff =
      TASK_PRIORITY_RANK[normalizeTaskPriority(a.priority)] -
      TASK_PRIORITY_RANK[normalizeTaskPriority(b.priority)];
    if (rankDiff !== 0) return rankDiff;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

export function sortDailyScheduleItems(
  items: readonly DailyScheduleItemRow[]
): DailyScheduleItemRow[] {
  return [...items].sort((a, b) => {
    if (a.scheduled_time && b.scheduled_time) {
      const timeCmp = a.scheduled_time.localeCompare(b.scheduled_time);
      if (timeCmp !== 0) return timeCmp;
    } else if (a.scheduled_time && !b.scheduled_time) {
      return -1;
    } else if (!a.scheduled_time && b.scheduled_time) {
      return 1;
    }

    if (a.sort_order !== b.sort_order) {
      return a.sort_order - b.sort_order;
    }

    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
}

export function computeCollectionProgress(
  collectedAmount: number,
  expectedMonthlyAmount: number
): number {
  if (expectedMonthlyAmount <= 0) return 0;
  return Math.min(
    100,
    Math.round((collectedAmount / expectedMonthlyAmount) * 100)
  );
}
