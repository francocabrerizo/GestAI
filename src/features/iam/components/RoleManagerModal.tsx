"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/shared/auth/permissions";
import { cn } from "@/shared/lib/cn";
import { ConfirmDialog, InlineAlert, Modal } from "@/shared/ui";
import {
  createRoleAction,
  deleteRoleAction,
  updateRoleAction,
} from "../actions";
import type { RoleWithPermissions } from "../domain";

interface RoleManagerModalProps {
  open: boolean;
  onClose: () => void;
  roles: RoleWithPermissions[];
}

export function RoleManagerModal({
  open,
  onClose,
  roles,
}: RoleManagerModalProps) {
  const router = useRouter();
  const [selectedRoleId, setSelectedRoleId] = useState<string | "new">("new");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<PermissionKey[]>([
    "dashboard:read",
  ]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const activeRole =
    selectedRoleId === "new"
      ? null
      : roles.find((r) => r.id === selectedRoleId) ?? null;
  const isLockedOwner = Boolean(activeRole?.isSystemOwner);

  function handleClose() {
    setError(null);
    setSuccess(null);
    setConfirmDeleteOpen(false);
    onClose();
  }

  function selectRole(role: RoleWithPermissions | "new") {
    setError(null);
    setSuccess(null);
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
        setSuccess(`Rol "${result.data.name}" creado correctamente.`);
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
      router.refresh();
    });
  }

  function confirmDelete() {
    if (!activeRole || activeRole.isSystemOwner || isPending) return;
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await deleteRoleAction(activeRole.id);
      if (!result.ok) {
        setError(result.error ?? "No se pudo eliminar el rol.");
        return;
      }
      const deletedName = activeRole.name;
      setConfirmDeleteOpen(false);
      selectRole("new");
      setSuccess(`Rol "${deletedName}" eliminado.`);
      router.refresh();
    });
  }

  return (
    <>
      <Modal
        open={open}
        onClose={handleClose}
        title="Roles y permisos dinámicos"
        subtitle="Configura perfiles a medida para ventas, administración o mantenimiento."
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
                  ? "bg-emerald-500 text-zinc-950"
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
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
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

            {isLockedOwner ? (
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300">
                El rol <strong>Propietario</strong> posee control completo sobre la
                organización y está protegido a nivel de servidor y base de datos.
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
                  placeholder="Ej. Atención al Público"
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
                    disabled={isPending || activeRole.memberCount > 0}
                    onClick={() => {
                      setError(null);
                      setConfirmDeleteOpen(true);
                    }}
                    title={
                      activeRole.memberCount > 0
                        ? "Reasigna los miembros de este rol antes de eliminarlo"
                        : "Eliminar rol"
                    }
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
                  disabled={isPending || name.trim().length < 2 || permissions.length === 0}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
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
    </>
  );
}
