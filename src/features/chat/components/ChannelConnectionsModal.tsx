"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Plug, Plus, X } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import {
  createChannelConnectionAction,
  updateChannelConnectionStatusAction,
} from "../actions";
import {
  CHANNEL_META,
  type ChannelConnectionView,
  type ChatChannel,
} from "../domain";

interface ChannelConnectionsModalProps {
  connections: ChannelConnectionView[];
  zernioConfigured: boolean;
  zernioWebhookConfigured: boolean;
  onClose: () => void;
}

export function ChannelConnectionsModal({
  connections,
  zernioConfigured,
  zernioWebhookConfigured,
  onClose,
}: ChannelConnectionsModalProps) {
  const router = useRouter();
  const [provider, setProvider] = useState<"zernio" | "generic">("zernio");
  const [channel, setChannel] = useState<ChatChannel>("whatsapp");
  const [externalAccountId, setExternalAccountId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createChannelConnectionAction({
        provider,
        channel,
        externalAccountId,
        displayName,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo registrar la conexión.");
        return;
      }
      setExternalAccountId("");
      setDisplayName("");
      router.refresh();
    });
  }

  function handleStatusChange(
    connectionId: string,
    status: "active" | "paused" | "disconnected"
  ) {
    setError(null);
    startTransition(async () => {
      const res = await updateChannelConnectionStatusAction({
        connectionId,
        status,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo cambiar el estado.");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-zinc-200/80 bg-white p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-950 dark:text-zinc-50">
              <Plug className="h-4 w-4 text-emerald-500" />
              Conexiones de canales (Multi-tenant)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Mapea qué cuentas o números externos de Zernio o webhook genérico
              pertenecen a esta organización.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 hover:text-zinc-900 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Webhook endpoints & env status */}
        <div className="mt-4 grid gap-2 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3.5 text-xs dark:border-white/[0.06] dark:bg-[#090A0A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              Estado de variables del servidor:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  zernioConfigured
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                )}
              >
                <CheckCircle2 className="h-3 w-3" />
                ZERNIO_API_KEY: {zernioConfigured ? "Activa" : "Pendiente"}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  zernioWebhookConfigured
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                )}
              >
                ZERNIO_WEBHOOK_SECRET:{" "}
                {zernioWebhookConfigured ? "Activo" : "Pendiente"}
              </span>
            </div>
          </div>

          <div className="space-y-1 pt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            <div>Webhook Zernio (WhatsApp/IG/Messenger): POST /api/webhooks/zernio</div>
            <div>Webhook genérico (Portales/Telegram/SMS): POST /api/webhooks/generic</div>
          </div>
        </div>

        {/* Add connection form */}
        <form onSubmit={handleCreate} className="mt-5 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Proveedor
              </label>
              <select
                value={provider}
                onChange={(e) => {
                  const next = e.target.value as "zernio" | "generic";
                  setProvider(next);
                  setChannel(next === "zernio" ? "whatsapp" : "portal");
                }}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="zernio">Zernio (WhatsApp / IG / Messenger)</option>
                <option value="generic">Webhook genérico (Portales / Telegram / SMS)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Canal
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChatChannel)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {provider === "zernio" ? (
                  <>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="instagram">Instagram</option>
                    <option value="messenger">Messenger</option>
                  </>
                ) : (
                  <>
                    <option value="portal">Portal inmobiliario (Zonaprop/Zillow)</option>
                    <option value="telegram">Telegram</option>
                    <option value="sms">SMS</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                External Account ID / Línea *
              </label>
              <input
                type="text"
                required
                value={externalAccountId}
                onChange={(e) => setExternalAccountId(e.target.value)}
                placeholder="Ej. zernio_wa_5491155550000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-xs text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Nombre visible *
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. WhatsApp Principal Ventas"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          {error ? (
            <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isPending || !externalAccountId.trim() || !displayName.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Conectar cuenta
            </button>
          </div>
        </form>

        {/* Existing connections */}
        <div className="mt-6 border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Cuentas registradas ({connections.length})
          </h3>

          {connections.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-zinc-300/80 py-6 text-center text-xs text-zinc-500 dark:border-white/[0.08]">
              Aún no registraste líneas de Zernio ni conectores genéricos.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {connections.map((conn) => (
                <li
                  key={conn.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 px-3.5 py-2.5 dark:border-white/[0.06] dark:bg-[#090A0A]/70"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          CHANNEL_META[conn.channel].badgeClass
                        )}
                      >
                        {CHANNEL_META[conn.channel].label}
                      </span>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {conn.displayName || conn.externalAccountId}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                      {conn.provider} · {conn.externalAccountId}
                    </p>
                  </div>

                  <select
                    aria-label="Estado de la conexión"
                    value={conn.status}
                    disabled={isPending}
                    onChange={(e) =>
                      handleStatusChange(
                        conn.id,
                        e.target.value as "active" | "paused" | "disconnected"
                      )
                    }
                    className="h-8 rounded-full border border-zinc-200/80 bg-white px-2.5 text-xs text-zinc-800 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                  >
                    <option value="active">Activa</option>
                    <option value="paused">Pausada</option>
                    <option value="disconnected">Desconectada</option>
                  </select>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
