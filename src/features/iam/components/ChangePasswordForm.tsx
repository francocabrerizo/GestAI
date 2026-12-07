"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
} from "lucide-react";
import { FormSubmitButton } from "@/shared/ui";
import { changePasswordAction, logoutAction } from "../actions";
import type { AuthFormState } from "../schema";

interface ChangePasswordFormProps {
  userEmail: string;
  organizationName: string;
  isMandatory: boolean;
}

const initialState: AuthFormState = {};

export function ChangePasswordForm({
  userEmail,
  organizationName,
  isMandatory,
}: ChangePasswordFormProps) {
  const [state, formAction, isPending] = useActionState(
    changePasswordAction,
    initialState
  );
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
        <KeyRound className="h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p className="truncate font-medium">{organizationName}</p>
          <p className="truncate text-[11px] opacity-85">Cuenta: {userEmail}</p>
        </div>
      </div>

      <form action={formAction} className="space-y-4">
        {state.error ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{state.error}</span>
          </div>
        ) : null}

        {state.success ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{state.success}</span>
          </div>
        ) : null}

        {!isMandatory ? (
          <div className="space-y-1.5">
            <label
              htmlFor="currentPassword"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Contraseña actual
            </label>
            <div className="relative">
              <input
                id="currentPassword"
                name="currentPassword"
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                required
                disabled={isPending}
                placeholder="Ingresa tu contraseña actual"
                className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] pl-3.5 pr-10 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowCurrent((prev) => !prev)}
                aria-label={
                  showCurrent ? "Ocultar contraseña actual" : "Mostrar contraseña actual"
                }
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {state.fieldErrors?.currentPassword?.[0] ? (
              <p className="text-xs text-red-600 dark:text-red-400">
                {state.fieldErrors.currentPassword[0]}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="newPassword"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Nueva contraseña personal
          </label>
          <div className="relative">
            <input
              id="newPassword"
              name="newPassword"
              type={showNew ? "text" : "password"}
              autoComplete="new-password"
              required
              disabled={isPending}
              minLength={8}
              placeholder="Mínimo 8 caracteres"
              className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] pl-3.5 pr-10 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowNew((prev) => !prev)}
              aria-label={showNew ? "Ocultar nueva contraseña" : "Mostrar nueva contraseña"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              {showNew ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {state.fieldErrors?.newPassword?.[0] ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.newPassword[0]}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="confirmPassword"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Confirmar nueva contraseña
          </label>
          <div className="relative">
            <input
              id="confirmPassword"
              name="confirmPassword"
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              required
              disabled={isPending}
              minLength={8}
              placeholder="Repite tu nueva contraseña"
              className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] pl-3.5 pr-10 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowConfirm((prev) => !prev)}
              aria-label={
                showConfirm ? "Ocultar confirmación" : "Mostrar confirmación"
              }
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              {showConfirm ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {state.fieldErrors?.confirmPassword?.[0] ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.confirmPassword[0]}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Actualizando contraseña...
            </>
          ) : isMandatory ? (
            <>
              Guardar contraseña y entrar
              <ArrowRight className="h-4 w-4" />
            </>
          ) : (
            <>
              Actualizar contraseña
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <div className="space-y-2 pt-1">
        {!isMandatory ? (
          <Link
            href="/"
            prefetch
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-zinc-200/80 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:text-zinc-200 dark:hover:bg-white/[0.06] dark:hover:text-zinc-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al Dashboard
          </Link>
        ) : (
          <form action={logoutAction}>
            <FormSubmitButton
              pendingLabel="Cerrando sesión..."
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-zinc-200/80 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-60 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </FormSubmitButton>
          </form>
        )}
      </div>
    </div>
  );
}
