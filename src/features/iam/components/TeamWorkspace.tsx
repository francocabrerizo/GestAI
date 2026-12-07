import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  listActiveTeammatesDirectory,
  listOrganizationMembersDetailed,
  listOrganizationRolesWithPermissions,
  listOrganizationTeamMessages,
} from "../repository";
import { TeamClientView } from "./TeamClientView";

export async function TeamWorkspace({
  initialDirectUserId,
}: {
  initialDirectUserId?: string;
} = {}) {
  const auth = await getAuthContext();
  const canManageTeam = hasPermission(auth, PERMISSIONS.TEAM_MANAGE);

  const [roles, members, messages] = canManageTeam
    ? await Promise.all([
        listOrganizationRolesWithPermissions(auth.organization.id),
        listOrganizationMembersDetailed(auth.organization.id),
        listOrganizationTeamMessages(auth.organization.id, 100),
      ])
    : await Promise.all([
        Promise.resolve([]),
        listActiveTeammatesDirectory(auth.organization.id),
        listOrganizationTeamMessages(auth.organization.id, 100),
      ]);

  return (
    <TeamClientView
      organizationName={auth.organization.name}
      organizationTimezone={auth.organization.timezone}
      currentUserId={auth.user.id}
      currentUserName={auth.user.fullName}
      actorIsOwner={auth.role.isSystemOwner}
      canManageTeam={canManageTeam}
      roles={roles}
      members={members}
      messages={messages}
      initialDirectUserId={initialDirectUserId}
    />
  );
}
