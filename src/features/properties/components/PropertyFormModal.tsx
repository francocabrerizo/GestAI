"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, Check, Loader2, X } from "lucide-react";
import type {
  AreaUnit,
  Currency,
  PropertyOperationType,
  PropertyStatus,
  Region,
} from "@/shared/db/types";
import { createPropertyAction, updatePropertyAction } from "../actions";
import {
  PROPERTY_OPERATION_LABELS,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  type PropertyFormOptions,
  type PropertyListItem,
} from "../domain";

interface PropertyFormModalProps {
  open: boolean;
  onClose: () => void;
  editingProperty: PropertyListItem | null;
  options: PropertyFormOptions;
  defaultRegion: Region;
  defaultCurrency: Currency;
}

const VALID_STATUSES_BY_OP: Record<PropertyOperationType, PropertyStatus[]> = {
  sale: ["available", "reserved", "sold", "purchased", "maintenance", "inactive"],
  rent: ["available", "reserved", "rented", "maintenance", "inactive"],
};

function toNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function PropertyFormModal({
  open,
  onClose,
  editingProperty,
  options,
  defaultRegion,
  defaultCurrency,
}: PropertyFormModalProps) {
  const router = useRouter();
  const [title, setTitle] = useState(editingProperty?.title ?? "");
  const [code, setCode] = useState(editingProperty?.code ?? "");
  const [description, setDescription] = useState(
    editingProperty?.description ?? ""
  );
  const [propertyType, setPropertyType] = useState(
    editingProperty?.propertyType ?? "apartment"
  );
  const [operationType, setOperationType] = useState<PropertyOperationType>(
    editingProperty?.operationType ?? "rent"
  );
  const [status, setStatus] = useState<PropertyStatus>(
    editingProperty?.status ?? "available"
  );
  const [ownerContactId, setOwnerContactId] = useState(
    editingProperty?.ownerContactId ?? ""
  );
  const [assignedAgentId, setAssignedAgentId] = useState(
    editingProperty?.assignedAgentId ?? ""
  );
  const [addressLine, setAddressLine] = useState(
    editingProperty?.addressLine ?? ""
  );
  const [neighborhood, setNeighborhood] = useState(
    editingProperty?.neighborhood ?? ""
  );
  const [city, setCity] = useState(editingProperty?.city ?? "");
  const [country, setCountry] = useState<Region>(
    editingProperty?.country ?? defaultRegion
  );
  const [price, setPrice] = useState(
    editingProperty?.price !== null && editingProperty?.price !== undefined
      ? String(editingProperty.price)
      : ""
  );
  const [expensesAmount, setExpensesAmount] = useState(
    editingProperty?.expensesAmount !== null &&
      editingProperty?.expensesAmount !== undefined
      ? String(editingProperty.expensesAmount)
      : ""
  );
  const [currency, setCurrency] = useState<Currency>(
    editingProperty?.currency ?? defaultCurrency
  );
  const [rooms, setRooms] = useState(
    editingProperty?.rooms !== null && editingProperty?.rooms !== undefined
      ? String(editingProperty.rooms)
      : ""
  );
  const [bedrooms, setBedrooms] = useState(
    editingProperty?.bedrooms !== null && editingProperty?.bedrooms !== undefined
      ? String(editingProperty.bedrooms)
      : ""
  );
  const [bathrooms, setBathrooms] = useState(
    editingProperty?.bathrooms !== null &&
      editingProperty?.bathrooms !== undefined
      ? String(editingProperty.bathrooms)
      : ""
  );
  const [totalArea, setTotalArea] = useState(
    editingProperty?.totalArea !== null &&
      editingProperty?.totalArea !== undefined
      ? String(editingProperty.totalArea)
      : ""
  );
  const [coveredArea, setCoveredArea] = useState(
    editingProperty?.coveredArea !== null &&
      editingProperty?.coveredArea !== undefined
      ? String(editingProperty.coveredArea)
      : ""
  );
  const [areaUnit, setAreaUnit] = useState<AreaUnit>(
    editingProperty?.areaUnit ?? (defaultRegion === "US" ? "sqft" : "m2")
  );

  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) return null;

  const allowedStatuses = VALID_STATUSES_BY_OP[operationType];
  const effectiveStatus = allowedStatuses.includes(status)
    ? status
    : "available";

  function handleOperationChange(nextOp: PropertyOperationType) {
    setOperationType(nextOp);
    if (!VALID_STATUSES_BY_OP[nextOp].includes(status)) {
      setStatus("available");
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const payload = {
      title,
      code: code || undefined,
      description: description || undefined,
      propertyType: propertyType as
        | "apartment"
        | "house"
        | "ph"
        | "commercial"
        | "office"
        | "land"
        | "other",
      operationType,
      status: effectiveStatus,
      ownerContactId: ownerContactId || null,
      assignedAgentId: assignedAgentId || null,
      addressLine: addressLine || undefined,
      neighborhood: neighborhood || undefined,
      city: city || undefined,
      country,
      price: toNullableNumber(price),
      expensesAmount: toNullableNumber(expensesAmount),
      currency,
      rooms: toNullableNumber(rooms),
      bedrooms: toNullableNumber(bedrooms),
      bathrooms: toNullableNumber(bathrooms),
      totalArea: toNullableNumber(totalArea),
      coveredArea: toNullableNumber(coveredArea),
      areaUnit,
    };

    startTransition(async () => {
      const result = editingProperty
        ? await updatePropertyAction({
            ...payload,
            propertyId: editingProperty.id,
          })
        : await createPropertyAction(payload);

      if (!result.ok) {
        setError(result.error ?? "No se pudo guardar la propiedad.");
        return;
      }

      router.refresh();
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingProperty ? "Editar propiedad" : "Nueva propiedad"}
        className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#111313]"
      >
        <div className="flex items-center justify-between border-b border-zinc-200/70 px-6 py-4 dark:border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                {editingProperty ? "Editar propiedad" : "Nueva propiedad"}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                La categoría de la barra lateral se sincroniza automáticamente con
                operación y estado.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-500 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.06]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto p-6"
        >
          {error ? (
            <div className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Título / Publicación
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isPending}
                placeholder="Ej. Depto 3 amb con balcón · Palermo Soho"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Código interno
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={isPending}
                placeholder="Ej. PAL-204"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Tipo de inmueble
              </label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {Object.entries(PROPERTY_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Operación
              </label>
              <select
                value={operationType}
                onChange={(e) =>
                  handleOperationChange(e.target.value as PropertyOperationType)
                }
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {(Object.keys(PROPERTY_OPERATION_LABELS) as PropertyOperationType[]).map(
                  (k) => (
                    <option key={k} value={k}>
                      {PROPERTY_OPERATION_LABELS[k]}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Estado actual
              </label>
              <select
                value={effectiveStatus}
                onChange={(e) => setStatus(e.target.value as PropertyStatus)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {allowedStatuses.map((s) => (
                  <option key={s} value={s}>
                    {PROPERTY_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Agente responsable (asignación de leads)
              </label>
              <select
                value={assignedAgentId}
                onChange={(e) => setAssignedAgentId(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin agente asignado (cola manual)</option>
                {options.agents.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propietario vinculado
              </label>
              <select
                value={ownerContactId}
                onChange={(e) => setOwnerContactId(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin propietario vinculado</option>
                {options.owners.map((o) => (
                  <option key={o.contactId} value={o.contactId}>
                    {o.fullName}
                    {o.phone ? ` (${o.phone})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Precio
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                disabled={isPending}
                placeholder="185000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Expensas / HOA
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={expensesAmount}
                onChange={(e) => setExpensesAmount(e.target.value)}
                disabled={isPending}
                placeholder="120000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Dirección
              </label>
              <input
                type="text"
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                disabled={isPending}
                placeholder="Av. del Libertador 4250"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Barrio / Zona
              </label>
              <input
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                disabled={isPending}
                placeholder="Palermo"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                País
              </label>
              <select
                value={country}
                onChange={(e) => {
                  const nextCountry = e.target.value as Region;
                  setCountry(nextCountry);
                  setAreaUnit(nextCountry === "US" ? "sqft" : "m2");
                }}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="AR">Argentina</option>
                <option value="US">Estados Unidos</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-6">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Ciudad
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isPending}
                placeholder="CABA"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Amb.
              </label>
              <input
                type="number"
                min="0"
                value={rooms}
                onChange={(e) => setRooms(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Dorm.
              </label>
              <input
                type="number"
                min="0"
                value={bedrooms}
                onChange={(e) => setBedrooms(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Baños
              </label>
              <input
                type="number"
                min="0"
                value={bathrooms}
                onChange={(e) => setBathrooms(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Sup. total
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={totalArea}
                onChange={(e) => setTotalArea(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Unidad
              </label>
              <select
                value={areaUnit}
                onChange={(e) => setAreaUnit(e.target.value as AreaUnit)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-2.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="m2">m²</option>
                <option value="sqft">sqft</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Sup. cubierta ({areaUnit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={coveredArea}
                onChange={(e) => setCoveredArea(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Descripción / notas técnicas
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isPending}
                placeholder="Luminosidad, cochera, amenities, condiciones..."
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-200/70 pt-4 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {editingProperty ? "Guardar cambios" : "Crear propiedad"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
