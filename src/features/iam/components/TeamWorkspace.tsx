import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  listOrganizationMembersDetailed,
  listOrganizationRolesWithPermissions,
  listOrganizationTeamMessages,
} from "../repository";
import { TeamClientView } from "./TeamClientView";

export async function TeamWorkspace() {
  const auth = await getAuthContext();

  if (!hasPermission(auth, PERMISSIONS.TEAM_MANAGE)) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no cuenta con el permiso{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs dark:bg-white/[0.06]">
            team:manage
          </code>{" "}
          para gestionar el equipo y los roles de {auth.organization.name}.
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

  const [roles, members, messages] = await Promise.all([
    listOrganizationRolesWithPermissions(auth.organization.id),
    listOrganizationMembersDetailed(auth.organization.id),
    listOrganizationTeamMessages(auth.organization.id, 80),
  ]);

  return (
    <TeamClientView
      organizationName={auth.organization.name}
      organizationTimezone={auth.organization.timezone}
      currentUserId={auth.user.id}
      currentUserName={auth.user.fullName}
      actorIsOwner={auth.role.isSystemOwner}
      roles={roles}
      members={members}
      messages={messages}
    />
  );
}
