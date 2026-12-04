import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import {
  hasAnyPermission,
  hasPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import {
  listContactAgents,
  listOrganizationContacts,
  listRecentContactMessages,
} from "../repository";
import { ContactsClientView } from "./ContactsClientView";

export async function ContactsWorkspace() {
  const auth = await getAuthContext();

  if (
    !hasAnyPermission(auth, [
      PERMISSIONS.CONTACTS_READ,
      PERMISSIONS.CONTACTS_WRITE,
    ])
  ) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-zinc-200/70 bg-white p-8 text-center dark:border-white/[0.06] dark:bg-[#111313]">
        <Lock className="mx-auto h-6 w-6 text-zinc-400" />
        <h1 className="mt-3 text-base font-semibold text-zinc-950 dark:text-zinc-100">
          Acceso restringido
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Tu rol ({auth.role.name}) no posee el permiso{" "}
          <code className="font-mono text-xs">contacts:read</code>.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex h-9 items-center gap-2 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver al Dashboard
        </Link>
      </div>
    );
  }

  const [contacts, recentMessages, agents] = await Promise.all([
    listOrganizationContacts(auth.organization.id),
    listRecentContactMessages(auth.organization.id, 12),
    listContactAgents(auth.organization.id),
  ]);

  return (
    <ContactsClientView
      contacts={contacts}
      recentMessages={recentMessages}
      agents={agents}
      canWrite={hasPermission(auth, PERMISSIONS.CONTACTS_WRITE)}
      canUseAi={hasPermission(auth, PERMISSIONS.AI_USE)}
      defaultCurrency={auth.organization.defaultCurrency}
      organizationName={auth.organization.name}
      organizationTimezone={auth.organization.timezone}
    />
  );
}
