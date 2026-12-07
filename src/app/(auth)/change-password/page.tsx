import { Suspense } from "react";
import { AuthShell } from "@/features/iam/components/AuthShell";
import { ChangePasswordForm } from "@/features/iam/components/ChangePasswordForm";
import { getAuthContext } from "@/shared/auth/session";

async function ChangePasswordContent() {
  const ctx = await getAuthContext({ allowPendingPasswordChange: true });
  const isMandatory = ctx.user.mustChangePassword;

  return (
    <AuthShell
      title={isMandatory ? "Actualiza tu contraseña" : "Cambiar contraseña"}
      subtitle={
        isMandatory
          ? "Por seguridad, reemplaza tu contraseña temporal antes de ingresar al espacio de trabajo."
          : "Actualiza tu clave personal de acceso a Gest en cualquier momento."
      }
      footer={
        isMandatory
          ? "Una vez guardada, ingresarás directamente al CRM de tu inmobiliaria."
          : "Tu sesión actual permanecerá activa con la nueva contraseña."
      }
    >
      <ChangePasswordForm
        userEmail={ctx.user.email}
        organizationName={ctx.organization.name}
        isMandatory={isMandatory}
      />
    </AuthShell>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthShell
          title="Seguridad de acceso"
          subtitle="Preparando tu formulario de cambio de contraseña..."
          footer="Gest · Acceso protegido"
        >
          <div className="space-y-4">
            <div className="h-14 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
            <div className="h-11 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
            <div className="h-11 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06]" />
          </div>
        </AuthShell>
      }
    >
      <ChangePasswordContent />
    </Suspense>
  );
}
