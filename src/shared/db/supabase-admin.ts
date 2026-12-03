import { createClient } from "@supabase/supabase-js";
import { getSupabaseServiceEnv } from "./env";
import type { Database } from "./types";

/**
 * Cliente administrativo de Supabase con Service Role Key.
 * USO EXCLUSIVO EN SERVIDOR (ej. onboarding inicial de brokers y storage privado).
 * Nunca importar desde Client Components.
 */
export function createAdminSupabaseClient() {
  const { url, serviceRoleKey } = getSupabaseServiceEnv();

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
