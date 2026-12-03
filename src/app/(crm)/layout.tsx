import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { listAiActionProposals } from "@/features/ai-copilot/repository";
import { hasPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";

function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-[#F7F9F8] dark:bg-[#090A0A]">
      <div className="hidden w-64 shrink-0 border-r border-zinc-200/70 bg-white lg:block dark:border-white/[0.06] dark:bg-[#111313]" />
      <div className="flex flex-1 flex-col">
        <div className="h-14 border-b border-zinc-200/70 bg-white/60 dark:border-white/[0.06] dark:bg-[#111313]/60" />
        <div className="mx-auto w-full max-w-[1360px] flex-1 space-y-6 p-6 lg:p-8">
          <div className="h-8 w-56 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
          <div className="grid gap-4 md:grid-cols-3">
            <div className="h-32 animate-pulse rounded-3xl bg-white dark:bg-[#111313]" />
            <div className="h-32 animate-pulse rounded-3xl bg-white dark:bg-[#111313]" />
            <div className="h-32 animate-pulse rounded-3xl bg-white dark:bg-[#111313]" />
          </div>
        </div>
      </div>
    </div>
  );
}

async function AuthenticatedCrmShell({ children }: { children: ReactNode }) {
  const auth = await getAuthContext();
  const initialProposals = hasPermission(auth, PERMISSIONS.AI_USE)
    ? await listAiActionProposals(auth.organization.id, 20)
    : [];

  return (
    <AppShell auth={auth} initialProposals={initialProposals}>
      {children}
    </AppShell>
  );
}

export default function CrmLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AuthenticatedCrmShell>{children}</AuthenticatedCrmShell>
    </Suspense>
  );
}
