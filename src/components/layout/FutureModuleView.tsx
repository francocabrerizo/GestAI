import Link from "next/link";
import { ArrowLeft, Layers, Lock } from "lucide-react";
import { hasPermission, type PermissionKey } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";

interface FutureModuleViewProps {
  title: string;
  description: string;
  permission: PermissionKey;
  sliceHint?: string;
}

export async function FutureModuleView({
  title,
  description,
  permission,
  sliceHint = "Módulo listo para próximo slice",
}: FutureModuleViewProps) {
  const auth = await getAuthContext();
  const allowed = hasPermission(auth, permission);

  if (!allowed) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs dark:bg-white/[0.06]">
            {permission}
          </code>{" "}
          para ingresar a {title}.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-9 items-center gap-2 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver al Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
            <Layers className="h-3.5 w-3.5" />
            {sliceHint}
          </span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {description}
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex h-9 items-center gap-2 rounded-full border border-zinc-200/80 bg-white px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Ir al Dashboard
        </Link>
      </div>

      <div className="rounded-3xl border border-dashed border-zinc-300/80 bg-white p-10 text-center dark:border-white/[0.08] dark:bg-[#111313]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400">
          <Layers className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Módulo listo para próximo slice
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
          La frontera modular, los permisos RBAC (
          <code className="font-mono text-xs">{permission}</code>) y el contexto
          multi-tenant de <span className="font-medium">{auth.organization.name}</span>{" "}
          ya están activos. Puedes abrir <span className="font-medium text-emerald-600 dark:text-emerald-400">Gest AI</span>{" "}
          arriba a la derecha desde esta misma pantalla.
        </p>
      </div>
    </div>
  );
}
