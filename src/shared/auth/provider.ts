import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/shared/db/env";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import type { Database } from "@/shared/db/types";

export interface AuthProviderIdentity {
  id: string;
  email: string;
}

export interface CreatedTeamMemberAuthAccount extends AuthProviderIdentity {
  /** Contraseña temporal de un solo uso: mostrar una vez en UI, nunca persistir ni loguear. */
  temporaryPassword: string;
}

export interface AuthActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*-_";
const ALL_CHARSET = UPPER + LOWER + DIGITS + SYMBOLS;

function pickRandomChar(charset: string): string {
  const limit = 256 - (256 % charset.length);
  let byte = randomBytes(1)[0]!;
  while (byte >= limit) {
    byte = randomBytes(1)[0]!;
  }
  return charset[byte % charset.length]!;
}

/**
 * Genera una contraseña temporal criptográficamente segura usando crypto.randomBytes.
 * Garantiza mayúscula, minúscula, número y símbolo sin caracteres ambiguos.
 */
export function generateTemporaryPassword(length = 14): string {
  const safeLength = Math.max(12, length);
  const required = [
    pickRandomChar(UPPER),
    pickRandomChar(LOWER),
    pickRandomChar(DIGITS),
    pickRandomChar(SYMBOLS),
  ];

  const remaining: string[] = [];
  for (let i = required.length; i < safeLength; i += 1) {
    remaining.push(pickRandomChar(ALL_CHARSET));
  }

  const chars = [...required, ...remaining];
  // Fisher-Yates shuffle con entropía criptográfica
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const byte = randomBytes(1)[0]!;
    const j = byte % (i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join("");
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

/**
 * Crea una cuenta de acceso para un nuevo miembro de equipo con contraseña temporal
 * generada con crypto.randomBytes y email_confirm: true (ingreso inmediato sin SMTP).
 */
export async function createTeamMemberAuthAccount(params: {
  email: string;
  fullName: string;
}): Promise<AuthActionResult<CreatedTeamMemberAuthAccount>> {
  const admin = createAdminSupabaseClient();
  const normalizedEmail = params.email.trim().toLowerCase();
  const temporaryPassword = generateTemporaryPassword(14);

  const { data, error } = await admin.auth.admin.createUser({
    email: normalizedEmail,
    password: temporaryPassword,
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
      temporaryPassword,
    },
  };
}

/**
 * Actualiza la contraseña del usuario autenticado en Auth y desactiva
 * `must_change_password` en public.users vía service_role (por REVOKE UPDATE en columnas).
 */
export async function completeUserPasswordChange(
  newPassword: string
): Promise<AuthActionResult<AuthProviderIdentity>> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    return {
      ok: false,
      error: "Tu sesión expiró. Vuelve a iniciar sesión.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { error: authError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (authError) {
    return {
      ok: false,
      error: mapAuthErrorMessage(authError.message),
    };
  }

  const admin = createAdminSupabaseClient();
  const { error: profileError } = await admin
    .from("users")
    .update({
      must_change_password: false,
      password_changed_at: new Date().toISOString(),
    })
    .eq("id", identity.id);

  if (profileError) {
    return {
      ok: false,
      error: `Contraseña actualizada, pero falló el estado de perfil: ${profileError.message}`,
    };
  }

  return {
    ok: true,
    data: identity,
  };
}

/**
 * Cambio voluntario de contraseña:
 * Verifica primero la contraseña actual contra un cliente efímero sin persistencia
 * de sesión para que una clave mal escrita nunca cierre ni corrompa la sesión activa
 * del navegador, y recién después actualiza la contraseña del usuario autenticado.
 */
export async function verifyCurrentPasswordAndChange(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<AuthActionResult<AuthProviderIdentity>> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    return {
      ok: false,
      error: "Tu sesión expiró. Vuelve a iniciar sesión.",
    };
  }

  const { url, anonKey } = getSupabasePublicEnv();
  const ephemeralClient = createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { error: verifyError } = await ephemeralClient.auth.signInWithPassword({
    email: identity.email,
    password: params.currentPassword,
  });

  if (verifyError) {
    return {
      ok: false,
      error:
        "La contraseña actual es incorrecta. Verifícala e intenta nuevamente.",
    };
  }

  return completeUserPasswordChange(params.newPassword);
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
    normalized.includes("duplicate") ||
    normalized.includes("email_exists")
  ) {
    return "Ya existe una cuenta registrada con este correo electrónico.";
  }

  if (normalized.includes("same password") || normalized.includes("different from the old")) {
    return "La nueva contraseña debe ser diferente a tu contraseña temporal actual.";
  }

  if (normalized.includes("password")) {
    return "La contraseña no cumple con los requisitos mínimos de seguridad.";
  }

  return "No pudimos completar la autenticación. Intenta nuevamente.";
}
