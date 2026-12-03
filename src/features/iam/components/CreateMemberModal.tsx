"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  UserPlus,
  X,
} from "lucide-react";
import type { MemberType } from "@/shared/db/types";
import { createTeamMemberAction } from "../actions";
import { MEMBER_TYPE_LABELS, type RoleWithPermissions } from "../domain";

interface CreateMemberModalProps {
  open: boolean;
  onClose: () => void;
  roles: RoleWithPermissions[];
  actorIsOwner: boolean;
}

export function CreateMemberModal({
  open,
  onClose,
  roles,
  actorIsOwner,
}: CreateMemberModalProps) {
  const router = useRouter();
  const assignableRoles = roles.filter(
    (role) => !role.isSystemOwner || actorIsOwner
  );
  const defaultRoleId =
    assignableRoles.find((r) => !r.isSystemOwner)?.id ??
    assignableRoles[0]?.id ??
    "";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [roleId, setRoleId] = useState(defaultRoleId);
  const [memberType, setMemberType] = useState<MemberType>("sales");
  const [specialty, setSpecialty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (!open) return null;

  const effectiveRoleId =
    assignableRoles.some((r) => r.id === roleId) ? roleId : defaultRoleId;

  function resetAndClose() {
    setFullName("");
    setEmail("");
    setPhone("");
    setSpecialty("");
    setError(null);
    setCreatedCredentials(null);
    setCopied(false);
    onClose();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectiveRoleId) {
      setError("Crea al menos un rol antes de dar de alta un miembro.");
      return;
    }

    setError(null);

    startTransition(async () => {
      const result = await createTeamMemberAction({
        fullName,
        email,
        phone: phone || undefined,
        roleId: effectiveRoleId,
        memberType,
        specialty: specialty || undefined,
      });

      if (!result.ok || !result.data) {
        setError(result.error ?? "No se pudo crear el miembro.");
        return;
      }

      setCreatedCredentials(result.data.oneTimeCredentials);
      router.refresh();
    });
  }

  async function copyCredentials() {
    if (!createdCredentials) return;
    const text = `Acceso a GestAI\nEmail: ${createdCredentials.email}\nContraseña temporal: ${createdCredentials.temporaryPassword}\n(Deberás cambiarla al iniciar sesión por primera vez)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("No pudimos acceder al portapapeles; copia la clave manualmente.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={resetAndClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Agregar miembro al equipo"
        className="relative z-10 w-full max-w-lg rounded-3xl border border-zinc-200/80 bg-white p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]"
      >
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
              {createdCredentials ? (
                <KeyRound className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                {createdCredentials
                  ? "Credenciales temporales (uso único)"
                  : "Nuevo miembro del equipo"}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {createdCredentials
                  ? "Entrégalas ahora. Esta clave no vuelve a mostrarse."
                  : "Genera acceso inmediato sin depender de SMTP."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Cerrar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.06]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdCredentials ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
              Por seguridad, esta contraseña temporal se muestra{" "}
              <strong>una sola vez</strong> y no se guarda en base de datos ni
              en auditoría. Al ingresar, GestAI obligará al usuario a definir su
              contraseña personal.
            </div>

            <div className="space-y-2.5 rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] p-4 font-mono text-xs dark:border-white/[0.08] dark:bg-[#090A0A]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Email:</span>
                <span className="select-all font-semibold text-zinc-950 dark:text-zinc-100">
                  {createdCredentials.email}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Clave temporal:</span>
                <span className="select-all rounded-lg bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300">
                  {createdCredentials.temporaryPassword}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={copyCredentials}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-200 dark:hover:bg-white/[0.06]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar credenciales
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={resetAndClose}
                className="inline-flex h-10 items-center rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                Listo
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error ? (
              <div className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isPending}
                  placeholder="Ej. Lucas Fernández"
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isPending}
                  placeholder="lucas@inmobiliaria.com"
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Rol RBAC asignado
                </label>
                <select
                  value={effectiveRoleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  disabled={isPending}
                  required
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                >
                  {assignableRoles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                      {role.isSystemOwner ? " (Propietario)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Área / Tipo operativo
                </label>
                <select
                  value={memberType}
                  onChange={(e) => setMemberType(e.target.value as MemberType)}
                  disabled={isPending}
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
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
                  Teléfono (opcional)
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={isPending}
                  placeholder="+54 9 11 ..."
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Especialidad (opcional)
                </label>
                <input
                  type="text"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  disabled={isPending}
                  placeholder="Ej. Plomería, Ventas Palermo"
                  className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={resetAndClose}
                className="inline-flex h-10 items-center rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Generando acceso...
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5" />
                    Crear miembro
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
