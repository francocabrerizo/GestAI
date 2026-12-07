import { Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import { getChatWorkspaceData } from "../repository";
import { ChatClientView } from "./ChatClientView";

interface ChatWorkspaceProps {
  initialConversationId?: string;
  initialContactId?: string;
  startNewChat?: boolean;
}

export async function ChatWorkspace({
  initialConversationId,
  initialContactId,
  startNewChat = false,
}: ChatWorkspaceProps) {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [PERMISSIONS.CHAT_READ, PERMISSIONS.CHAT_WRITE])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido al Inbox
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">chat:read</code> ni{" "}
          <code className="font-mono text-xs">chat:write</code>.
        </p>
      </div>
    );
  }

  const data = await getChatWorkspaceData({
    organizationId: auth.organization.id,
    canWrite: hasPermission(auth, PERMISSIONS.CHAT_WRITE),
    canManageChannels: hasPermission(auth, PERMISSIONS.TEAM_MANAGE),
    canWriteCalendar: hasPermission(auth, PERMISSIONS.CALENDAR_WRITE),
    timezone: auth.organization.timezone,
  });

  return (
    <ChatClientView
      data={data}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
      initialConversationId={initialConversationId}
      initialContactId={initialContactId}
      startNewChat={startNewChat}
    />
  );
}
