"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Tooltip, useToast } from "@/shared/ui";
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

interface PwaPushControllerProps {
  tooltipSide?: "right" | "top" | "bottom";
}

export function PwaPushController({
  tooltipSide = "top",
}: PwaPushControllerProps) {
  const toast = useToast();
  const [subscribed, setSubscribed] = useState(false);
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
    if (isPending) return;

    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      toast.info("Este navegador no soporta notificaciones Web Push.");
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
          toast.info("Notificaciones push desactivadas.");
          return;
        }

        if (!vapidPublicKey) {
          toast.info(
            "Notificaciones push pendientes",
            "Configura las claves VAPID del servidor para activar avisos en este dispositivo."
          );
          return;
        }

        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          toast.error("Permiso de notificaciones denegado por el navegador.");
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
          toast.error("No se pudieron leer las claves de suscripción push.");
          return;
        }

        const res = await savePushSubscriptionAction({
          endpoint: subscription.endpoint,
          p256dh,
          authKey,
          userAgent: navigator.userAgent.slice(0, 280),
        });

        if (!res.ok) {
          toast.error(res.error ?? "No se pudo guardar la suscripción.");
          return;
        }

        setSubscribed(true);
        toast.success("Notificaciones push activadas en este dispositivo.");
      } catch {
        toast.error("Error al configurar notificaciones push.");
      }
    });
  }

  return (
    <Tooltip
      label={
        subscribed
          ? "Avisos push activos (clic para pausar)"
          : "Activar notificaciones push"
      }
      side={tooltipSide}
    >
      <button
        type="button"
        disabled={isPending}
        onClick={handleTogglePush}
        aria-label="Configurar notificaciones push PWA"
        className={cn(
          "relative inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-all duration-150 active:scale-[0.95] disabled:opacity-50",
          subscribed
            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:border-emerald-400/30 dark:bg-emerald-400/12 dark:text-emerald-400"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        )}
      >
        {isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : subscribed ? (
          <>
            <Bell className="h-3.5 w-3.5" />
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"
            />
          </>
        ) : (
          <BellOff className="h-3.5 w-3.5" />
        )}
      </button>
    </Tooltip>
  );
}
