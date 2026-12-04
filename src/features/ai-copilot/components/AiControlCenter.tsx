import { Lock } from "lucide-react";
import { getLlmConfigStatus } from "@/shared/ai/provider";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { listAiActionProposals, listRecentAuditLogs } from "../repository";
import { AiControlCenterClient } from "./AiControlCenterClient";

export async function AiControlCenter() {
  const auth = await getAuthContext();

  if (!hasPermission(auth, PERMISSIONS.AI_USE)) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold">Acceso restringido</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Tu rol ({auth.role.name}) no tiene permiso para operar el centro Gest
          AI.
        </p>
      </div>
    );
  }

  const [proposals, logs] = await Promise.all([
    listAiActionProposals(auth.organization.id, 30),
    hasPermission(auth, PERMISSIONS.LOGS_READ)
      ? listRecentAuditLogs(auth.organization.id, 30)
      : Promise.resolve([]),
  ]);

  const llmStatus = getLlmConfigStatus();

  return (
    <AiControlCenterClient
      proposals={proposals}
      logs={logs}
      llmStatus={llmStatus}
      organizationTimezone={auth.organization.timezone}
    />
  );
}
