import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";

export interface AuthProviderIdentity {
  id: string;
  email: string;
}

export interface AuthActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

/**
 * ÚNICO módulo autorizado (junto a middleware.ts dentro de src/shared/auth/)
 * para invocar métodos de autenticación de Supabase.
 * El resto de la aplicación consume únicamente esta fachada desacoplada.
 */

export async function getAuthenticatedIdentity(): Promise<AuthProviderIdentity | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
  };
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<AuthActionResult<AuthProviderIdentity>> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error || !data.user || !data.user.email) {
    return {
      ok: false,
      error: mapAuthErrorMessage(error?.message),
    };
  }

  return {
    ok: true,
    data: {
      id: data.user.id,
      email: data.user.email,
    },
  };
}

export async function createBrokerAuthAccount(params: {
  email: string;
  password: string;
  fullName: string;
}): Promise<AuthActionResult<AuthProviderIdentity>> {
  const admin = createAdminSupabaseClient();
  const normalizedEmail = params.email.trim().toLowerCase();

  const { data, error } = await admin.auth.admin.createUser({
    email: normalizedEmail,
    password: params.password,
    email_confirm: true,
    user_metadata: {
      full_name: params.fullName.trim(),
    },
  });

  if (error || !data.user || !data.user.email) {
    return {
      ok: false,
      error: mapAuthErrorMessage(error?.message),
    };
  }

  return {
    ok: true,
    data: {
      id: data.user.id,
      email: data.user.email,
    },
  };
}

export async function deleteBrokerAuthAccount(userId: string): Promise<void> {
  const admin = createAdminSupabaseClient();
  await admin.auth.admin.deleteUser(userId);
}

export async function signOutCurrentUser(): Promise<void> {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
}

function mapAuthErrorMessage(rawMessage?: string): string {
  if (!rawMessage) {
    return "No pudimos completar la autenticación. Intenta nuevamente.";
  }

  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes("invalid login credentials") ||
    normalized.includes("invalid_credentials")
  ) {
    return "El correo o la contraseña son incorrectos.";
  }

  if (
    normalized.includes("already been registered") ||
    normalized.includes("already exists") ||
    normalized.includes("duplicate")
  ) {
    return "Ya existe una cuenta registrada con este correo electrónico.";
  }

  if (normalized.includes("password")) {
    return "La contraseña no cumple con los requisitos mínimos de seguridad.";
  }

  return rawMessage;
}
