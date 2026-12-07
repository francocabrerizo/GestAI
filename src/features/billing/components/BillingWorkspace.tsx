import { Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { getBillingWorkspaceData } from "../repository";
import { BillingClientView } from "./BillingClientView";

export async function BillingWorkspace() {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [
      PERMISSIONS.BILLING_READ,
      PERMISSIONS.BILLING_WRITE,
    ])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido a Facturación
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">billing:read</code> ni{" "}
          <code className="font-mono text-xs">billing:write</code>.
        </p>
      </div>
    );
  }

  const data = await getBillingWorkspaceData({
    organizationId: auth.organization.id,
    defaultCurrency: auth.organization.defaultCurrency,
    canWrite: hasPermission(auth, PERMISSIONS.BILLING_WRITE),
    timezone: auth.organization.timezone,
  });

  return (
    <BillingClientView
      data={data}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
    />
  );
}
