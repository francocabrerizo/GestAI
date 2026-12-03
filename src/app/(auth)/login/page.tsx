import { Suspense } from "react";
import Link from "next/link";
import { AuthShell } from "@/features/iam/components/AuthShell";
import { LoginForm } from "@/features/iam/components/LoginForm";

interface LoginPageProps {
  searchParams: Promise<{
    next?: string;
    registered?: string;
    reason?: string;
  }>;
}

async function LoginFormContainer({
  searchParams,
}: {
  searchParams: LoginPageProps["searchParams"];
}) {
  const params = await searchParams;

  return (
    <LoginForm
      nextPath={params.next}
      registered={params.registered === "1"}
      reason={params.reason}
    />
  );
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <AuthShell
      title="Bienvenido de nuevo"
      subtitle="Accede al centro operativo de tu inmobiliaria."
      footer={
        <>
          ¿Todavía no tienes espacio en GestAI?{" "}
          <Link
            href="/register"
            className="font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Crear inmobiliaria
          </Link>
        </>
      }
    >
      <Suspense fallback={<LoginForm />}>
        <LoginFormContainer searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
