import { Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { getCalendarWorkspaceData } from "../repository";
import { CalendarClientView } from "./CalendarClientView";

interface CalendarOverviewProps {
  initialDealId?: string;
  initialContactId?: string;
  initialPropertyId?: string;
}

export async function CalendarOverview({
  initialDealId,
  initialContactId,
  initialPropertyId,
}: CalendarOverviewProps) {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [
      PERMISSIONS.CALENDAR_READ,
      PERMISSIONS.CALENDAR_WRITE,
    ])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold">Acceso restringido</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Tu rol ({auth.role.name}) no cuenta con permiso de lectura de
          calendario.
        </p>
      </div>
    );
  }

  const data = await getCalendarWorkspaceData({
    organizationId: auth.organization.id,
    organizationName: auth.organization.name,
    timezone: auth.organization.timezone,
    currentUserId: auth.user.id,
    canWrite: hasPermission(auth, PERMISSIONS.CALENDAR_WRITE),
  });

  return (
    <CalendarClientView
      data={data}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
      initialDealId={initialDealId}
      initialContactId={initialContactId}
      initialPropertyId={initialPropertyId}
    />
  );
}
