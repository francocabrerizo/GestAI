"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  Check,
  CheckSquare,
  ClipboardList,
  Loader2,
  Settings2,
  Star,
  X,
} from "lucide-react";
import type { MemberType, TaskPriority } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeEs } from "@/shared/lib/format";
import {
  assignMemberTaskAction,
  updateTeamMemberAction,
} from "../actions";
import {
  MEMBER_TYPE_LABELS,
  type MemberDetailData,
  type RoleWithPermissions,
  type TeamMemberItem,
} from "../domain";

export type MemberModalTab = "manage" | "history" | "assign_task";

interface MemberDetailModalProps {
  member: TeamMemberItem;
  initialTab: MemberModalTab;
  roles: RoleWithPermissions[];
  actorUserId: string;
  actorIsOwner: boolean;
  detailData: MemberDetailData | null;
  loadingDetail: boolean;
  detailError: string | null;
  onClose: () => void;
  onRefreshDetail: (memberId: string) => void;
}

export function MemberDetailModal({
  member,
  initialTab,
  roles,
  actorUserId,
  actorIsOwner,
  detailData,
  loadingDetail,
  detailError,
  onClose,
  onRefreshDetail,
}: MemberDetailModalProps) {
  const router = useRouter();
  const [tab, setTab] = useState<MemberModalTab>(initialTab);

  // Estado de "Gestionar"
  const [roleId, setRoleId] = useState(member.roleId);
  const [memberType, setMemberType] = useState<MemberType>(member.memberType);
  const [specialty, setSpecialty] = useState(member.specialty ?? "");
  const [isActive, setIsActive] = useState(member.isActive);

  // Estado de "Asignar tarea"
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("high");

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canEditMember = actorIsOwner || !member.isRoleSystemOwner;
  const assignableRoles = roles.filter(
    (r) => !r.isSystemOwner || actorIsOwner || r.id === member.roleId
  );

  function handleSaveManagement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEditMember) return;
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await updateTeamMemberAction({
        memberId: member.id,
        roleId,
        memberType,
        specialty: specialty || undefined,
        isActive,
      });

      if (!result.ok) {
        setError(result.error ?? "No se pudo actualizar el miembro.");
        return;
      }

      setSuccess("Cambios guardados en Supabase.");
      onRefreshDetail(member.id);
      router.refresh();
    });
  }

  function handleAssignTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await assignMemberTaskAction({
        memberUserId: member.userId,
        title: taskTitle,
        description: taskDescription || undefined,
        priority: taskPriority,
      });

      if (!result.ok) {
        setError(result.error ?? "No se pudo asignar la tarea.");
        return;
      }

      setTaskTitle("");
      setTaskDescription("");
      setTaskPriority("high");
      setSuccess(
        `Tarea asignada a ${member.fullName}. Ya está persistida y visible en el Dashboard.`
      );
      onRefreshDetail(member.id);
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Gestión de ${member.fullName}`}
        className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200/70 px-6 py-4 dark:border-white/[0.06]">
          <div>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
              {member.fullName}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {member.email} · {member.roleName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.06]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-zinc-200/70 bg-[#F7F9F8] px-6 py-2.5 dark:border-white/[0.06] dark:bg-[#090A0A]">
          {[
            { id: "manage" as const, label: "Gestionar y calificación", icon: Settings2 },
            { id: "history" as const, label: "Historial", icon: Activity },
            { id: "assign_task" as const, label: "Asignar tarea", icon: ClipboardList },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setSuccess(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                  tab === item.id
                    ? "bg-emerald-500 text-zinc-950 font-semibold"
                    : "text-zinc-600 hover:bg-white dark:text-zinc-400 dark:hover:bg-[#111313]"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error ? (
            <div className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {success ? (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{success}</span>
            </div>
          ) : null}

          {tab === "manage" ? (
            <>
              <form onSubmit={handleSaveManagement} className="space-y-4">
                {!canEditMember ? (
                  <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                    Solo el propietario de la organización puede modificar a otro
                    propietario del sistema.
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Rol RBAC
                    </label>
                    <select
                      value={roleId}
                      onChange={(e) => setRoleId(e.target.value)}
                      disabled={!canEditMember || isPending}
                      className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                    >
                      {assignableRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Área / Tipo
                    </label>
                    <select
                      value={memberType}
                      onChange={(e) =>
                        setMemberType(e.target.value as MemberType)
                      }
                      disabled={!canEditMember || isPending}
                      className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                    >
                      {(Object.keys(MEMBER_TYPE_LABELS) as MemberType[]).map(
                        (typeKey) => (
                          <option key={typeKey} value={typeKey}>
                            {MEMBER_TYPE_LABELS[typeKey]}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Especialidad
                    </label>
                    <input
                      type="text"
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value)}
                      disabled={!canEditMember || isPending}
                      placeholder="Ej. Electricidad, Alquileres, Ventas"
                      className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                    />
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={isActive}
                        disabled={
                          !canEditMember ||
                          isPending ||
                          member.userId === actorUserId
                        }
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="h-4 w-4 rounded accent-emerald-500"
                      />
                      <span>
                        Miembro activo
                        {member.userId === actorUserId ? " (tu cuenta)" : ""}
                      </span>
                    </label>
                  </div>
                </div>

                {canEditMember ? (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isPending}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      Guardar cambios
                    </button>
                  </div>
                ) : null}
              </form>

              {/* Calificación real 1 al 10 desde service_reviews */}
              <div className="space-y-3 border-t border-zinc-200/70 pt-5 dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Star className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                    <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                      Calificación post-visita (1 al 10)
                    </h3>
                  </div>
                  <span className="rounded-full bg-emerald-500/12 px-3 py-1 font-mono text-xs font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                    {member.ratingAvg !== null
                      ? `${member.ratingAvg.toFixed(1)} / 10 (${member.ratingCount})`
                      : "Sin reseñas aún"}
                  </span>
                </div>

                {loadingDetail ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Consultando reseñas reales en Supabase...
                  </div>
                ) : detailError ? (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {detailError}
                  </p>
                ) : !detailData || detailData.reviews.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-[#F7F9F8]/60 p-4 text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-[#090A0A]/60 dark:text-zinc-400">
                    Aún no hay calificaciones registradas en{" "}
                    <code className="font-mono text-[11px]">service_reviews</code>{" "}
                    para este miembro. Se completarán automáticamente cuando los
                    clientes respondan encuestas post-visita vía WhatsApp.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detailData.reviews.map((review) => (
                      <div
                        key={review.id}
                        className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {review.score} / 10
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            {review.sourceChannel} ·{" "}
                            {formatDateTimeEs(review.respondedAt)}
                          </span>
                        </div>
                        {review.comment ? (
                          <p className="mt-1 text-zinc-700 dark:text-zinc-300">
                            {review.comment}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}

          {tab === "history" ? (
            <div className="space-y-5">
              {loadingDetail ? (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Cargando historial real desde PostgreSQL...
                </div>
              ) : detailError ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {detailError}
                </p>
              ) : (
                <>
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <CheckSquare className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Tareas asignadas ({detailData?.tasks.length ?? 0})
                      </h3>
                    </div>

                    {!detailData || detailData.tasks.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-zinc-300/80 p-4 text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
                        Sin tareas asignadas aún. Puedes crear una desde la
                        pestaña <strong>Asignar tarea</strong>.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {detailData.tasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] px-3.5 py-2.5 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                                {task.title}
                              </p>
                              <p className="font-mono text-[11px] text-zinc-400">
                                {task.priority} · {formatDateTimeEs(task.createdAt)}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                                task.status === "completed"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-zinc-200/80 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300"
                              )}
                            >
                              {task.status === "completed"
                                ? "Completada"
                                : "Pendiente"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Registro de actividad ({detailData?.auditLogs.length ?? 0})
                      </h3>
                    </div>

                    {!detailData || detailData.auditLogs.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-zinc-300/80 p-4 text-xs text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
                        Sin eventos de auditoría asociados todavía.
                      </p>
                    ) : (
                      <div className="divide-y divide-zinc-200/70 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] px-3.5 dark:divide-white/[0.06] dark:border-white/[0.06] dark:bg-[#090A0A]">
                        {detailData.auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="flex items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <span className="truncate font-mono text-zinc-800 dark:text-zinc-200">
                              {log.action}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                              {formatDateTimeEs(log.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {tab === "assign_task" ? (
            <form onSubmit={handleAssignTask} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Título de la tarea
                </label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  disabled={isPending}
                  placeholder={`Ej. Confirmar llaves con ${member.fullName}`}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Prioridad
                </label>
                <select
                  value={taskPriority}
                  onChange={(e) =>
                    setTaskPriority(e.target.value as TaskPriority)
                  }
                  disabled={isPending}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                >
                  <option value="urgent">Urgente</option>
                  <option value="high">Alto</option>
                  <option value="medium">Medio</option>
                  <option value="low">Bajo</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Detalle (opcional)
                </label>
                <textarea
                  rows={3}
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  disabled={isPending}
                  placeholder="Instrucciones o dirección relacionada..."
                  className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] p-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isPending || taskTitle.trim().length < 2}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ClipboardList className="h-3.5 w-3.5" />
                  )}
                  Asignar tarea real
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}
