"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import {
  removePushSubscriptionAction,
  savePushSubscriptionAction,
} from "../actions";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PwaPushController() {
  const [subscribed, setSubscribed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => reg.pushManager.getSubscription())
      .then((existing) => {
        if (!cancelled && existing) {
          setSubscribed(true);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  function handleTogglePush() {
    setStatusMessage(null);

    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setStatusMessage("Este navegador no soporta notificaciones Web Push.");
      return;
    }

    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();

    startTransition(async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription();

        if (existing) {
          await existing.unsubscribe();
          await removePushSubscriptionAction(existing.endpoint);
          setSubscribed(false);
          setStatusMessage("Notificaciones push desactivadas.");
          return;
        }

        if (!vapidPublicKey) {
          setStatusMessage(
            "Configura NEXT_PUBLIC_VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY para activar Web Push."
          );
          return;
        }

        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setStatusMessage("Permiso de notificaciones denegado por el navegador.");
          return;
        }

        const subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });

        const json = subscription.toJSON();
        const p256dh = json.keys?.p256dh;
        const authKey = json.keys?.auth;

        if (!subscription.endpoint || !p256dh || !authKey) {
          setStatusMessage("No se pudieron leer las claves de suscripción push.");
          return;
        }

        const res = await savePushSubscriptionAction({
          endpoint: subscription.endpoint,
          p256dh,
          authKey,
          userAgent: navigator.userAgent.slice(0, 280),
        });

        if (!res.ok) {
          setStatusMessage(res.error ?? "No se pudo guardar la suscripción.");
          return;
        }

        setSubscribed(true);
        setStatusMessage("Notificaciones push activadas.");
      } catch {
        setStatusMessage("Error al configurar notificaciones push.");
      }
    });
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={isPending}
        onClick={handleTogglePush}
        title={
          subscribed
            ? "Notificaciones PWA activas (clic para desactivar)"
            : "Activar notificaciones PWA"
        }
        aria-label="Configurar notificaciones push PWA"
        className={cn(
          "inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors",
          subscribed
            ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:border-emerald-400/30 dark:bg-emerald-400/12 dark:text-emerald-300"
            : "border-zinc-200/80 bg-white text-zinc-500 hover:text-zinc-900 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-400 dark:hover:text-zinc-100"
        )}
      >
        {isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : subscribed ? (
          <Bell className="h-3.5 w-3.5" />
        ) : (
          <BellOff className="h-3.5 w-3.5" />
        )}
      </button>

      {statusMessage ? (
        <div
          role="status"
          onClick={() => setStatusMessage(null)}
          className="absolute right-0 top-10 z-50 w-64 cursor-pointer rounded-2xl border border-zinc-200/80 bg-white p-3 text-[11px] leading-snug text-zinc-700 shadow-lg dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
        >
          {statusMessage}
        </div>
      ) : null}
    </div>
  );
}
