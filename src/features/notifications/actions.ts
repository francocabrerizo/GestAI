"use server";

import { z } from "zod";
import { recordAuditLog } from "@/shared/audit";
import { getAuthContext } from "@/shared/auth/session";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertSafePublicHttpsUrl } from "@/shared/lib/safe-remote-fetch";

const savePushSubscriptionSchema = z.object({
  endpoint: z.string().url("Endpoint Web Push inválido."),
  p256dh: z.string().min(10, "Clave p256dh inválida."),
  authKey: z.string().min(6, "Clave auth inválida."),
  userAgent: z.string().max(300).optional(),
});

export interface PushActionResult {
  ok: boolean;
  error?: string;
}

export async function savePushSubscriptionAction(input: {
  endpoint: string;
  p256dh: string;
  authKey: string;
  userAgent?: string;
}): Promise<PushActionResult> {
  const ctx = await getAuthContext();
  const parsed = savePushSubscriptionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Suscripción Web Push inválida.",
    };
  }

  try {
    await assertSafePublicHttpsUrl(parsed.data.endpoint);
  } catch {
    return {
      ok: false,
      error: "El endpoint Web Push debe ser una URL HTTPS pública válida.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("push_subscriptions")
    .upsert(
      {
        organization_id: ctx.organization.id,
        user_id: ctx.user.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.p256dh,
        auth_key: parsed.data.authKey,
        user_agent: parsed.data.userAgent ?? null,
        is_active: true,
      },
      { onConflict: "user_id,endpoint" }
    )
    .select("id")
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: `No se pudo guardar la suscripción push: ${error?.message ?? "error"}`,
    };
  }

  await recordAuditLog(
    {
      organizationId: ctx.organization.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "push_subscription.saved",
      entityType: "push_subscription",
      entityId: data.id,
      metadata: { active: true },
    },
    supabase
  );

  return { ok: true };
}

export async function removePushSubscriptionAction(
  endpoint: string
): Promise<PushActionResult> {
  const ctx = await getAuthContext();
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("push_subscriptions")
    .update({ is_active: false })
    .eq("user_id", ctx.user.id)
    .eq("organization_id", ctx.organization.id)
    .eq("endpoint", endpoint);

  if (error) {
    return {
      ok: false,
      error: `No se pudo desactivar la suscripción push: ${error.message}`,
    };
  }

  return { ok: true };
}
