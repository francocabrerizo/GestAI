import Link from "next/link";
import { AuthShell } from "@/features/iam/components/AuthShell";
import { RegisterForm } from "@/features/iam/components/RegisterForm";

export default function RegisterPage() {
  return (
    <AuthShell
      title="Configura tu inmobiliaria"
      subtitle="Crea tu cuenta de broker propietario y comienza a operar en minutos."
      footer={
        <>
          ¿Ya tienes una cuenta activa?{" "}
          <Link
            href="/login"
            className="font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Iniciar sesión
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthShell>
  );
}
