import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { SurfaceCard } from "@/shared/ui";
import {
  listOrganizationProperties,
  listPropertyFormOptions,
} from "../repository";
import { PropertiesClientView } from "./PropertiesClientView";

export async function PropertiesWorkspace({
  initialPropertyId,
}: {
  initialPropertyId?: string;
} = {}) {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [
      PERMISSIONS.PROPERTIES_READ,
      PERMISSIONS.PROPERTIES_WRITE,
    ])
  ) {
    return (
      <SurfaceCard className="mx-auto max-w-xl text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-inset)] text-[var(--text-muted)] ring-1 ring-inset ring-[var(--border-subtle)]">
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
          Sin acceso a Mis propiedades
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Tu perfil ({auth.role.name}) no tiene permiso para consultar la
          cartera de propiedades. Pide acceso al administrador de tu
          inmobiliaria.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex h-9 items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 text-xs font-semibold text-[var(--text-primary)] transition-all duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver al inicio
        </Link>
      </SurfaceCard>
    );
  }

  const [properties, formOptions] = await Promise.all([
    listOrganizationProperties(auth.organization.id),
    listPropertyFormOptions(auth.organization.id),
  ]);

  return (
    <PropertiesClientView
      properties={properties}
      formOptions={formOptions}
      canWrite={hasPermission(auth, PERMISSIONS.PROPERTIES_WRITE)}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
      defaultRegion={auth.organization.defaultRegion}
      defaultCurrency={auth.organization.defaultCurrency}
      organizationName={auth.organization.name}
      organizationTimezone={auth.organization.timezone}
      initialPropertyId={initialPropertyId}
    />
  );
}
