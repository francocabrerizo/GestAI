import { Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { getPipelineWorkspaceData } from "../repository";
import { PipelineClientView } from "./PipelineClientView";

export async function PipelineWorkspace() {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [PERMISSIONS.DEALS_READ, PERMISSIONS.DEALS_WRITE])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido a Mi embudo
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no cuenta con el permiso{" "}
          <code className="font-mono text-xs">deals:read</code>.
        </p>
      </div>
    );
  }

  const data = await getPipelineWorkspaceData({
    organizationId: auth.organization.id,
    defaultCurrency: auth.organization.defaultCurrency,
    timezone: auth.organization.timezone,
    canWrite: hasPermission(auth, PERMISSIONS.DEALS_WRITE),
  });

  return (
    <PipelineClientView
      data={data}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
    />
  );
}
