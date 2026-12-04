"use client";

import { useActionState, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { registerBrokerAction } from "../actions";
import type { AuthFormState } from "../schema";

const initialState: AuthFormState = {};

export function RegisterForm() {
  const [state, formAction, isPending] = useActionState(
    registerBrokerAction,
    initialState
  );
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{state.error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="fullName"
          className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          Nombre completo
        </label>
        <input
          id="fullName"
          name="fullName"
          type="text"
          autoComplete="name"
          required
          disabled={isPending}
          placeholder="Ej. Martina López"
          className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50 dark:focus:ring-emerald-400/15"
        />
        {state.fieldErrors?.fullName?.[0] ? (
          <p className="text-xs text-red-600 dark:text-red-400">
            {state.fieldErrors.fullName[0]}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="email"
          className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          Correo electrónico profesional
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          disabled={isPending}
          placeholder="martina@estudioinmobiliario.com"
          className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50 dark:focus:ring-emerald-400/15"
        />
        {state.fieldErrors?.email?.[0] ? (
          <p className="text-xs text-red-600 dark:text-red-400">
            {state.fieldErrors.email[0]}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="password"
          className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          Contraseña
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            disabled={isPending}
            minLength={8}
            placeholder="Mínimo 8 caracteres"
            className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] pl-3.5 pr-11 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50 dark:focus:ring-emerald-400/15"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={
              showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
            }
            className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
        {state.fieldErrors?.password?.[0] ? (
          <p className="text-xs text-red-600 dark:text-red-400">
            {state.fieldErrors.password[0]}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor="organizationName"
            className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            <Building2 className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
            Nombre de inmobiliaria
          </label>
          <input
            id="organizationName"
            name="organizationName"
            type="text"
            required
            disabled={isPending}
            placeholder="Ej. Libertador Propiedades"
            className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400/50 dark:focus:ring-emerald-400/15"
          />
          {state.fieldErrors?.organizationName?.[0] ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.organizationName[0]}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="region"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            País
          </label>
          <select
            id="region"
            name="region"
            defaultValue="AR"
            required
            disabled={isPending}
            className="h-11 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100 dark:focus:border-emerald-400/50 dark:focus:ring-emerald-400/15"
          >
            <option value="AR">Argentina (AR)</option>
            <option value="US">Estados Unidos (US)</option>
          </select>
          {state.fieldErrors?.region?.[0] ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.region[0]}
            </p>
          ) : null}
        </div>
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 text-sm font-medium text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Creando inmobiliaria...
          </>
        ) : (
          <>
            Crear cuenta y espacio
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </form>
  );
}
