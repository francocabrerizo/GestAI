"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { Currency, DealStage } from "@/shared/db/types";
import { createDealAction, updateDealAction } from "../actions";
import {
  DEAL_STAGE_COLUMNS,
  DEAL_STATUS_LABELS,
  type DealCardItem,
  type DealStatus,
  type PipelineOptionItem,
} from "../domain";

interface DealFormModalProps {
  deal: DealCardItem | null;
  defaultStage?: DealStage;
  defaultCurrency: Currency;
  contacts: PipelineOptionItem[];
  properties: PipelineOptionItem[];
  agents: PipelineOptionItem[];
  onClose: () => void;
}

export function DealFormModal({
  deal,
  defaultStage = "ai_qualified",
  defaultCurrency,
  contacts,
  properties,
  agents,
  onClose,
}: DealFormModalProps) {
  const router = useRouter();
  const isEditing = Boolean(deal);

  const [title, setTitle] = useState(deal?.title ?? "");
  const [contactId, setContactId] = useState(deal?.contactId ?? "");
  const [propertyId, setPropertyId] = useState(deal?.propertyId ?? "");
  const [assignedTo, setAssignedTo] = useState(deal?.assignedTo ?? "");
  const [stage, setStage] = useState<DealStage>(deal?.stage ?? defaultStage);
  const [status, setStatus] = useState<DealStatus>(deal?.status ?? "open");
  const [estimatedValue, setEstimatedValue] = useState(
    deal?.estimatedValue !== null && deal?.estimatedValue !== undefined
      ? String(deal.estimatedValue)
      : ""
  );
  const [currency, setCurrency] = useState<Currency>(
    deal?.currency ?? defaultCurrency
  );
  const [nextStep, setNextStep] = useState(deal?.nextStep ?? "");
  const [lastStatusNote, setLastStatusNote] = useState(
    deal?.lastStatusNote ?? ""
  );
  const [aiSummary, setAiSummary] = useState(deal?.aiSummary ?? "");
  const [expectedCloseDate, setExpectedCloseDate] = useState(
    deal?.expectedCloseDate ?? ""
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedProperty = properties.find((p) => p.id === propertyId);
  const inheritedAgentName = selectedProperty?.assignedAgentId
    ? agents.find((a) => a.id === selectedProperty.assignedAgentId)?.label ??
      null
    : null;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      if (deal) {
        const result = await updateDealAction({
          dealId: deal.id,
          title,
          contactId: contactId || undefined,
          propertyId: propertyId || undefined,
          assignedTo: assignedTo || undefined,
          clearAssignedTo: !assignedTo,
          stage,
          status,
          estimatedValue: estimatedValue || undefined,
          currency,
          nextStep,
          lastStatusNote,
          aiSummary,
          expectedCloseDate: expectedCloseDate || undefined,
        });

        if (!result.ok) {
          setError(result.error ?? "No se pudo actualizar la oportunidad.");
          return;
        }
      } else {
        const result = await createDealAction({
          title,
          contactId: contactId || undefined,
          propertyId: propertyId || undefined,
          assignedTo: assignedTo || undefined,
          stage,
          status,
          estimatedValue: estimatedValue || undefined,
          currency,
          nextStep,
          lastStatusNote,
          aiSummary,
          expectedCloseDate: expectedCloseDate || undefined,
        });

        if (!result.ok) {
          setError(result.error ?? "No se pudo crear la oportunidad.");
          return;
        }
      }

      router.refresh();
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-zinc-200/80 bg-white p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              {isEditing ? "Editar oportunidad" : "Nueva oportunidad en embudo"}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Regla híbrida activa: si no eliges agente y la propiedad tiene
              responsable, se asigna automáticamente; de lo contrario entra a
              cola sin asignar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 transition-colors hover:text-zinc-900 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Título de la oportunidad *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Compra 3 amb Palermo — Familia Gómez"
              className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Contacto / Lead
              </label>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin contacto vinculado</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                    {c.secondary ? ` (${c.secondary})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propiedad de interés
              </label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Consulta general (sin propiedad)</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Etapa del embudo
              </label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as DealStage)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {DEAL_STAGE_COLUMNS.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Agente responsable
              </label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">
                  {!isEditing && inheritedAgentName
                    ? `Automático (${inheritedAgentName})`
                    : "Sin asignar (cola del broker)"}
                </option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Estado comercial
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DealStatus)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {(Object.keys(DEAL_STATUS_LABELS) as DealStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {DEAL_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Valor estimado
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={estimatedValue}
                onChange={(e) => setEstimatedValue(e.target.value)}
                placeholder="Ej. 185000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Cierre estimado
              </label>
              <input
                type="date"
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Próximo paso
              </label>
              <input
                type="text"
                value={nextStep}
                onChange={(e) => setNextStep(e.target.value)}
                placeholder="Ej. Confirmar segunda visita con propietario"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Último estado registrado
              </label>
              <input
                type="text"
                value={lastStatusNote}
                onChange={(e) => setLastStatusNote(e.target.value)}
                placeholder="Ej. Pidió plano y expensas actualizadas"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Resumen por Gest AI (opcional)
            </label>
            <textarea
              rows={2}
              value={aiSummary}
              onChange={(e) => setAiSummary(e.target.value)}
              placeholder="Notas ejecutivas o resumen generado con Gest AI..."
              className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 py-2.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          {error ? (
            <div className="flex items-center gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || title.trim().length < 2}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {isEditing ? "Guardar cambios" : "Crear oportunidad"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
