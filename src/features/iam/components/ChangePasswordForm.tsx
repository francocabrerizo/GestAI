"use client";

import { useActionState } from "react";
import { AlertCircle, ArrowRight, KeyRound, Loader2, LogOut } from "lucide-react";
import { FormSubmitButton } from "@/shared/ui";
import { changePasswordAction, logoutAction } from "../actions";
import type { AuthFormState } from "../schema";

interface ChangePasswordFormProps {
  userEmail: string;
  organizationName: string;
}

const initialState: AuthFormState = {};

export function ChangePasswordForm({
  userEmail,
  organizationName,
}: ChangePasswordFormProps) {
  const [state, formAction, isPending] = useActionState(
    changePasswordAction,
    initialState
  );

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

        <div className="space-y-1.5">
          <label
            htmlFor="newPassword"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Nueva contraseña personal
          </label>
          <input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            disabled={isPending}
            minLength={8}
            placeholder="Mínimo 8 caracteres"
            className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
          />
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
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            disabled={isPending}
            minLength={8}
            placeholder="Repite tu nueva contraseña"
            className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50"
          />
          {state.fieldErrors?.confirmPassword?.[0] ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.confirmPassword[0]}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Actualizando contraseña...
            </>
          ) : (
            <>
              Guardar contraseña y entrar
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <form action={logoutAction} className="pt-1">
        <FormSubmitButton
          pendingLabel="Cerrando sesión..."
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-zinc-200/80 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-60 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
        >
          <LogOut className="h-3.5 w-3.5" />
          Cerrar sesión
        </FormSubmitButton>
      </form>
    </div>
  );
}
