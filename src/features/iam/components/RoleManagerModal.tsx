"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/shared/auth/permissions";
import { cn } from "@/shared/lib/cn";
import {
  Button,
  ConfirmDialog,
  InlineAlert,
  Modal,
  useToast,
} from "@/shared/ui";
import {
  createRoleAction,
  deleteRoleAction,
  updateRoleAction,
} from "../actions";
import {
  ROLE_PRESETS,
  type RoleTemplatePreset,
  type RoleWithPermissions,
} from "../domain";

interface RoleManagerModalProps {
  open: boolean;
  onClose: () => void;
  roles: RoleWithPermissions[];
  actorIsOwner: boolean;
}

export function RoleManagerModal({
  open,
  onClose,
  roles,
  actorIsOwner,
}: RoleManagerModalProps) {
  const router = useRouter();
  const toast = useToast();
  const [selectedRoleId, setSelectedRoleId] = useState<string | "new">("new");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<PermissionKey[]>([
    "dashboard:read",
  ]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [reassignTargetRoleId, setReassignTargetRoleId] = useState("");
  const [isPending, startTransition] = useTransition();

  const activeRole =
    selectedRoleId === "new"
      ? null
      : roles.find((r) => r.id === selectedRoleId) ?? null;
  const isLockedOwner = Boolean(activeRole?.isSystemOwner);

  const reassignmentCandidates = useMemo(() => {
    if (!activeRole) return [];
    return roles.filter(
      (r) =>
        r.id !== activeRole.id &&
        (actorIsOwner || !r.isSystemOwner)
    );
  }, [roles, activeRole, actorIsOwner]);

  function handleClose() {
    setError(null);
    setSuccess(null);
    setConfirmDeleteOpen(false);
    setReassignTargetRoleId("");
    onClose();
  }

  function selectRole(role: RoleWithPermissions | "new") {
    setError(null);
    setSuccess(null);
    setConfirmDeleteOpen(false);
    setReassignTargetRoleId("");
    if (role === "new") {
      setSelectedRoleId("new");
      setName("");
      setDescription("");
      setPermissions(["dashboard:read"]);
      return;
    }
    setSelectedRoleId(role.id);
    setName(role.name);
    setDescription(role.description ?? "");
    setPermissions([...role.permissions]);
  }

  function applyPreset(preset: RoleTemplatePreset) {
    setError(null);
    setSuccess(null);
    setSelectedRoleId("new");
    setName(preset.name);
    setDescription(preset.description);
    setPermissions([...preset.permissions]);
  }

  function togglePermission(key: PermissionKey) {
    if (isLockedOwner) return;
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLockedOwner || isPending) return;

    setError(null);
    setSuccess(null);

    startTransition(async () => {
      if (selectedRoleId === "new") {
        const result = await createRoleAction({
          name,
          description: description || undefined,
          permissions,
        });
        if (!result.ok || !result.data) {
          setError(result.error ?? "No se pudo crear el rol.");
          return;
        }
        const msg = `Rol "${result.data.name}" creado correctamente.`;
        setSuccess(msg);
        toast.success("Rol creado", result.data.name);
        selectRole(result.data);
        router.refresh();
        return;
      }

      const result = await updateRoleAction({
        roleId: selectedRoleId,
        name,
        description: description || undefined,
        permissions,
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No se pudo actualizar el rol.");
        return;
      }
      setSuccess(`Permisos de "${result.data.name}" actualizados.`);
      toast.success("Rol actualizado", result.data.name);
      router.refresh();
    });
  }

  function openDeleteFlow() {
    if (!activeRole || activeRole.isSystemOwner || isPending) return;
    setError(null);
    if (activeRole.memberCount > 0) {
      const defaultTarget =
        reassignmentCandidates.find((r) => !r.isSystemOwner)?.id ??
        reassignmentCandidates[0]?.id ??
        "";
      setReassignTargetRoleId(defaultTarget);
    } else {
      setReassignTargetRoleId("");
    }
    setConfirmDeleteOpen(true);
  }

  function confirmDelete() {
    if (!activeRole || activeRole.isSystemOwner || isPending) return;
    if (activeRole.memberCount > 0 && !reassignTargetRoleId) {
      setError("Selecciona el rol destino para reasignar los miembros.");
      return;
    }

    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await deleteRoleAction({
        roleId: activeRole.id,
        reassignToRoleId:
          activeRole.memberCount > 0 ? reassignTargetRoleId : undefined,
      });
      if (!result.ok) {
        setError(result.error ?? "No se pudo eliminar el rol.");
        return;
      }
      const deletedName = activeRole.name;
      const reassignedCount = result.data?.reassignedCount ?? 0;
      setConfirmDeleteOpen(false);
      setReassignTargetRoleId("");
      selectRole("new");
      const detail =
        reassignedCount > 0
          ? `Se reasignaron ${reassignedCount} miembro(s) y se eliminó "${deletedName}".`
          : `Rol "${deletedName}" eliminado.`;
      setSuccess(detail);
      toast.success("Rol eliminado", detail);
      router.refresh();
    });
  }

  const requiresReassignment = Boolean(activeRole && activeRole.memberCount > 0);

  return (
    <>
      <Modal
        open={open}
        onClose={handleClose}
        title="Roles y permisos dinámicos"
        subtitle="Configura perfiles a medida para recepción, ventas, administración o mantenimiento."
        maxWidth="3xl"
        preventClose={isPending || confirmDeleteOpen}
      >
        <div className="grid gap-5 md:grid-cols-12">
          {/* Lista de roles */}
          <aside className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-4 md:col-span-4 dark:border-white/[0.06] dark:bg-[#090A0A]">
            <button
              type="button"
              onClick={() => selectRole("new")}
              className={cn(
                "mb-3 flex w-full items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors",
                selectedRoleId === "new"
                  ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                  : "border border-zinc-200/80 bg-white text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
              )}
            >
              <Plus className="h-3.5 w-3.5" />
              Crear nuevo rol
            </button>

            <div className="space-y-1.5">
              {roles.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => selectRole(role)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left transition-colors",
                    selectedRoleId === role.id
                      ? "bg-white text-zinc-950 ring-1 ring-emerald-500/40 dark:bg-[#111313] dark:text-zinc-100 dark:ring-emerald-400/35"
                      : "text-zinc-600 hover:bg-white/70 dark:text-zinc-400 dark:hover:bg-[#111313]/60"
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{role.name}</p>
                    <p className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                      {role.isSystemOwner
                        ? "Propietario · Protegido"
                        : `${role.permissions.length} permisos · ${role.memberCount} miembro(s)`}
                    </p>
                  </div>
                  {role.isSystemOwner ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : null}
                </button>
              ))}
            </div>
          </aside>

          {/* Editor de rol + matriz de permisos */}
          <form onSubmit={handleSave} className="space-y-4 md:col-span-8">
            {error && !confirmDeleteOpen ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            {success ? (
              <InlineAlert
                variant="success"
                message={success}
                onDismiss={() => setSuccess(null)}
              />
            ) : null}

            {selectedRoleId === "new" ? (
              <div className="space-y-2 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 dark:border-emerald-400/20">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Plantillas recomendadas (1 clic)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isPending}
                      onClick={() => applyPreset(preset)}
                      className="rounded-full border border-emerald-500/25 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-white/[0.1] dark:bg-[#131615] dark:text-zinc-200 dark:hover:border-emerald-400/50 dark:hover:text-emerald-300"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {isLockedOwner ? (
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300">
                El rol <strong>Propietario</strong> posee control completo sobre la
                organización y está protegido a nivel de servidor y base de datos.
              </div>
            ) : null}

            {activeRole && !isLockedOwner && activeRole.memberCount > 0 ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-400/25 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Este rol está asignado actualmente a{" "}
                  <strong className="font-mono tabular-nums">
                    {activeRole.memberCount}
                  </strong>{" "}
                  miembro(s) (activos o inactivos). Si deseas eliminarlo, podrás
                  reasignarlos a otro rol en un solo paso.
                </span>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nombre del rol
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={isLockedOwner || isPending}
                  required
                  placeholder="Ej. Recepción"
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Descripción breve
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isLockedOwner || isPending}
                  placeholder="Alcance operativo del perfil"
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Matriz de permisos granulares ({permissions.length} seleccionados)
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                {PERMISSION_GROUPS.map((group) => (
                  <div
                    key={group.id}
                    className="space-y-2 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]/70"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      {group.label}
                    </p>
                    <div className="space-y-1.5">
                      {group.permissions.map((perm) => {
                        const checked = permissions.includes(perm);
                        return (
                          <label
                            key={perm}
                            className={cn(
                              "flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300",
                              isLockedOwner && "cursor-default opacity-80"
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isLockedOwner || isPending}
                              onChange={() => togglePermission(perm)}
                              className="h-4 w-4 rounded border-zinc-300 accent-emerald-500 dark:border-white/[0.2]"
                            />
                            <span className="flex-1">
                              {PERMISSION_LABELS[perm]}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {!isLockedOwner ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-4 dark:border-white/[0.06]">
                {activeRole ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={openDeleteFlow}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-500/25 px-4 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-45 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar rol
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={
                    isPending || name.trim().length < 2 || permissions.length === 0
                  }
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  {isPending
                    ? "Guardando..."
                    : selectedRoleId === "new"
                      ? "Crear rol"
                      : "Guardar cambios"}
                </button>
              </div>
            ) : null}
          </form>
        </div>
      </Modal>

      {requiresReassignment && activeRole ? (
        <Modal
          open={confirmDeleteOpen}
          onClose={() => {
            setError(null);
            setConfirmDeleteOpen(false);
          }}
          title={`Reasignar y eliminar "${activeRole.name}"`}
          subtitle={`Este rol tiene ${activeRole.memberCount} miembro(s) asignado(s). Elige a qué rol pasarlos antes de eliminarlo.`}
          maxWidth="md"
          preventClose={isPending}
        >
          <div className="space-y-4">
            {error ? (
              <InlineAlert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="reassign-role-select"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Mover {activeRole.memberCount} miembro(s) al rol:
              </label>
              <select
                id="reassign-role-select"
                value={reassignTargetRoleId}
                onChange={(e) => setReassignTargetRoleId(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                {reassignmentCandidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                    {candidate.isSystemOwner ? " (Propietario)" : ""}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[var(--text-muted)]">
                Incluye miembros activos e inactivos vinculados a este rol. Esta
                acción no se puede deshacer.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setConfirmDeleteOpen(false);
                }}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                size="sm"
                isPending={isPending}
                pendingLabel="Reasignando y eliminando..."
                disabled={!reassignTargetRoleId}
                onClick={confirmDelete}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Reasignar y eliminar rol
              </Button>
            </div>
          </div>
        </Modal>
      ) : (
        <ConfirmDialog
          open={confirmDeleteOpen && Boolean(activeRole)}
          title="Eliminar rol personalizado"
          description={
            activeRole
              ? `¿Seguro que deseas eliminar el rol "${activeRole.name}"? Esta acción no se puede deshacer.`
              : ""
          }
          confirmLabel="Eliminar rol"
          variant="danger"
          isPending={isPending}
          error={error}
          onClose={() => {
            setError(null);
            setConfirmDeleteOpen(false);
          }}
          onConfirm={confirmDelete}
        />
      )}
    </>
  );
}
