import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/features/iam/components/AuthShell";
import { ChangePasswordForm } from "@/features/iam/components/ChangePasswordForm";
import { getAuthContext } from "@/shared/auth/session";

async function ChangePasswordGate() {
  const ctx = await getAuthContext({ allowPendingPasswordChange: true });

  if (!ctx.user.mustChangePassword) {
    redirect("/");
  }

  return (
    <ChangePasswordForm
      userEmail={ctx.user.email}
      organizationName={ctx.organization.name}
    />
  );
}

export default function ChangePasswordPage() {
  return (
    <AuthShell
      title="Actualiza tu contraseña"
      subtitle="Por seguridad, reemplaza tu contraseña temporal antes de ingresar al espacio de trabajo."
      footer="Una vez guardada, ingresarás directamente al CRM de tu inmobiliaria."
    >
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-14 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
            <div className="h-11 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
            <div className="h-11 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
          </div>
        }
      >
        <ChangePasswordGate />
      </Suspense>
    </AuthShell>
  );
}
