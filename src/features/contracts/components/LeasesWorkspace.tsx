import { Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { getLeasesWorkspaceData } from "../repository";
import { LeasesClientView } from "./LeasesClientView";

export async function LeasesWorkspace({
  initialContractId,
  initialPropertyId,
}: {
  initialContractId?: string;
  initialPropertyId?: string;
} = {}) {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [PERMISSIONS.LEASES_READ, PERMISSIONS.LEASES_WRITE])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido a Alquileres
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">leases:read</code>.
        </p>
      </div>
    );
  }

  const data = await getLeasesWorkspaceData({
    organizationId: auth.organization.id,
    organizationName: auth.organization.name,
    timezone: auth.organization.timezone,
    defaultCurrency: auth.organization.defaultCurrency,
    canWriteLeases: hasPermission(auth, PERMISSIONS.LEASES_WRITE),
    canWriteBilling: hasPermission(auth, PERMISSIONS.BILLING_WRITE),
  });

  return (
    <LeasesClientView
      data={data}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
      initialContractId={initialContractId}
      initialPropertyId={initialPropertyId}
    />
  );
}
