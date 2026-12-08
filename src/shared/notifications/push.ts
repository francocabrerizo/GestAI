import { sendNotification, setVapidDetails } from "web-push";
import { createAdminSupabaseClient } from "@/shared/db/supabase-admin";
import { assertSafePublicHttpsUrl } from "@/shared/lib/safe-remote-fetch";

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushDispatchSummary {
  configured: boolean;
  sent: number;
  failed: number;
  deactivated: number;
}

let vapidInitialized = false;

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim()
  );
}

function ensureVapidConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) {
    return false;
  }

  if (!vapidInitialized) {
    const subject =
      process.env.VAPID_SUBJECT?.trim() || "mailto:soporte@gestai.app";
    setVapidDetails(subject, publicKey, privateKey);
    vapidInitialized = true;
  }

  return true;
}

/**
 * Emisor server-side de notificaciones Web Push (PWA) aislado estrictamente por
 * `organization_id`. Si faltan las claves VAPID, degrada de forma honesta sin
 * arrojar errores ni simular entregas.
 */
export async function sendOrganizationWebPush(params: {
  organizationId: string;
  targetUserIds?: string[];
  payload: PushNotificationPayload;
}): Promise<PushDispatchSummary> {
  if (!ensureVapidConfigured()) {
    return { configured: false, sent: 0, failed: 0, deactivated: 0 };
  }

  const admin = createAdminSupabaseClient();

  let query = admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth_key, user_id")
    .eq("organization_id", params.organizationId)
    .eq("is_active", true)
    .limit(100);

  if (params.targetUserIds && params.targetUserIds.length > 0) {
    query = query.in("user_id", params.targetUserIds);
  }

  const { data: subscriptions, error } = await query;
  if (error || !subscriptions || subscriptions.length === 0) {
    return { configured: true, sent: 0, failed: 0, deactivated: 0 };
  }

  const serializedPayload = JSON.stringify({
    title: params.payload.title,
    body: params.payload.body,
    url: params.payload.url,
  });

  let sent = 0;
  let failed = 0;
  let deactivated = 0;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await assertSafePublicHttpsUrl(sub.endpoint);
      } catch {
        failed += 1;
        await admin
          .from("push_subscriptions")
          .update({ is_active: false })
          .eq("id", sub.id)
          .eq("organization_id", params.organizationId);
        deactivated += 1;
        return;
      }

      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth_key,
            },
          },
          serializedPayload,
          { TTL: 60 * 60 }
        );
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;

        // 404 / 410 -> suscripción revocada o expirada por el navegador
        if (statusCode === 404 || statusCode === 410) {
          await admin
            .from("push_subscriptions")
            .update({ is_active: false })
            .eq("id", sub.id)
            .eq("organization_id", params.organizationId);
          deactivated += 1;
        }
      }
    })
  );

  return { configured: true, sent, failed, deactivated };
}
