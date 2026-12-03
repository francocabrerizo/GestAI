"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  FileText,
  ImagePlus,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import type { Currency, PropertyCategory, Region } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatMoney } from "@/shared/lib/format";
import {
  deletePropertyMediaAction,
  getPropertyDetailAction,
  setPropertyCoverAction,
  softDeletePropertyAction,
  uploadPropertyMediaAction,
} from "../actions";
import {
  formatAreaWithConversion,
  PROPERTY_CATEGORY_LABELS,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  type PropertyDetailData,
  type PropertyFormOptions,
  type PropertyListItem,
} from "../domain";
import { PropertyFormModal } from "./PropertyFormModal";

interface PropertiesClientViewProps {
  properties: PropertyListItem[];
  formOptions: PropertyFormOptions;
  canWrite: boolean;
  canUseAi: boolean;
  defaultRegion: Region;
  defaultCurrency: Currency;
  organizationName: string;
}

const CATEGORIES: Array<{ id: "all" | PropertyCategory; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "purchased", label: "Compradas" },
  { id: "for_sale", label: "En venta" },
  { id: "rented", label: "Alquiladas" },
  { id: "for_rent", label: "En alquiler" },
];

export function PropertiesClientView({
  properties,
  formOptions,
  canWrite,
  canUseAi,
  defaultRegion,
  defaultCurrency,
  organizationName,
}: PropertiesClientViewProps) {
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] = useState<"all" | PropertyCategory>(
    "all"
  );
  const [search, setSearch] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    properties[0]?.id ?? null
  );
  const [detailData, setDetailData] = useState<PropertyDetailData | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingDetail, startDetailTransition] = useTransition();

  const [formOpen, setFormOpen] = useState(false);
  const [editingProperty, setEditingProperty] =
    useState<PropertyListItem | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [isMutating, startMutationTransition] = useTransition();

  const filteredProperties = properties.filter((p) => {
    if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        (p.code ?? "").toLowerCase().includes(q) ||
        (p.addressLine ?? "").toLowerCase().includes(q) ||
        (p.neighborhood ?? "").toLowerCase().includes(q) ||
        (p.city ?? "").toLowerCase().includes(q) ||
        (p.assignedAgentName ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const selectedProperty =
    properties.find((p) => p.id === selectedPropertyId) ??
    filteredProperties[0] ??
    null;

  function loadDetail(propertyId: string) {
    setDetailError(null);
    startDetailTransition(async () => {
      const result = await getPropertyDetailAction(propertyId);
      if (!result.ok || !result.data) {
        setDetailError(result.error ?? "No se pudo cargar el detalle.");
        setDetailData(null);
        return;
      }
      setDetailData(result.data);
    });
  }

  function handleSelectProperty(propertyId: string) {
    setSelectedPropertyId(propertyId);
    setMutationError(null);
    loadDetail(propertyId);
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    if (!selectedProperty || !canWrite) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setMutationError(null);
    setUploadingMedia(true);

    try {
      const formData = new FormData();
      formData.append("propertyId", selectedProperty.id);
      formData.append("file", file);

      const result = await uploadPropertyMediaAction(formData);
      if (!result.ok) {
        setMutationError(result.error ?? "No se pudo subir el archivo.");
        return;
      }

      loadDetail(selectedProperty.id);
      router.refresh();
    } finally {
      setUploadingMedia(false);
    }
  }

  function handleSetCover(mediaId: string) {
    if (!selectedProperty || !canWrite) return;
    setMutationError(null);
    startMutationTransition(async () => {
      const res = await setPropertyCoverAction({
        propertyId: selectedProperty.id,
        mediaId,
      });
      if (!res.ok) {
        setMutationError(res.error ?? "No se pudo actualizar la portada.");
        return;
      }
      loadDetail(selectedProperty.id);
      router.refresh();
    });
  }

  function handleDeleteMedia(mediaId: string) {
    if (!selectedProperty || !canWrite) return;
    setMutationError(null);
    startMutationTransition(async () => {
      const res = await deletePropertyMediaAction({
        propertyId: selectedProperty.id,
        mediaId,
      });
      if (!res.ok) {
        setMutationError(res.error ?? "No se pudo eliminar el archivo.");
        return;
      }
      loadDetail(selectedProperty.id);
      router.refresh();
    });
  }

  function handleSoftDelete(property: PropertyListItem) {
    if (!canWrite) return;
    if (
      !window.confirm(
        `¿Deseas archivar/eliminar "${property.title}" de la cartera activa?`
      )
    ) {
      return;
    }

    setMutationError(null);
    startMutationTransition(async () => {
      const res = await softDeletePropertyAction(property.id);
      if (!res.ok) {
        setMutationError(res.error ?? "No se pudo eliminar la propiedad.");
        return;
      }
      setSelectedPropertyId(null);
      setDetailData(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Cartera Inmobiliaria · {organizationName}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-zinc-50">
            Mis propiedades
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Inventario sincronizado por categoría, fotos en storage privado y
            gestión de propietario/inquilino.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canUseAi ? (
            <button
              type="button"
              onClick={() =>
                openGestAiCopilot(
                  "Ayúdame a cargar una nueva propiedad en cartera: "
                )
              }
              className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Alta con Gest AI
            </button>
          ) : null}

          {canWrite ? (
            <button
              type="button"
              onClick={() => {
                setEditingProperty(null);
                setFormOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva propiedad
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile horizontal category chips */}
      <div className="flex gap-2 overflow-x-auto pb-1 xl:hidden">
        {CATEGORIES.map((cat) => {
          const count =
            cat.id === "all"
              ? properties.length
              : properties.filter((p) => p.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                categoryFilter === cat.id
                  ? "bg-emerald-500 font-semibold text-zinc-950"
                  : "border border-zinc-200/80 bg-white text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
              )}
            >
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      {/* 3-zone desktop layout */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Sub-barra lateral de categorías */}
        <aside className="hidden xl:col-span-2 xl:block">
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/[0.06] dark:bg-[#111313]">
            <p className="mb-2.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Categorías
            </p>
            <div className="space-y-1">
              {CATEGORIES.map((cat) => {
                const count =
                  cat.id === "all"
                    ? properties.length
                    : properties.filter((p) => p.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-medium transition-colors",
                      categoryFilter === cat.id
                        ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                        : "text-zinc-600 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                    )}
                  >
                    <span>{cat.label}</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Grilla central + buscador */}
        <section className="space-y-4 xl:col-span-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por título, código, dirección, barrio o agente..."
              className="h-10 w-full rounded-full border border-zinc-200/80 bg-white pl-10 pr-4 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.06] dark:bg-[#111313] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          {filteredProperties.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-zinc-300/80 bg-white p-10 text-center dark:border-white/[0.08] dark:bg-[#111313]">
              <Building2 className="mx-auto h-7 w-7 text-emerald-500 dark:text-emerald-400" />
              <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                No hay propiedades en esta vista
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Carga tu primera propiedad con el botón{" "}
                <strong>Nueva propiedad</strong> o usando <strong>Gest AI</strong>.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {filteredProperties.map((property) => {
                const isSelected = selectedProperty?.id === property.id;
                const areaLabel = formatAreaWithConversion(
                  property.totalArea,
                  property.areaUnit
                );

                return (
                  <button
                    key={property.id}
                    type="button"
                    onClick={() => handleSelectProperty(property.id)}
                    className={cn(
                      "group flex flex-col overflow-hidden rounded-3xl border bg-white text-left transition-all dark:bg-[#111313]",
                      isSelected
                        ? "border-emerald-500/60 ring-2 ring-emerald-500/15 dark:border-emerald-400/50 dark:ring-emerald-400/15"
                        : "border-zinc-200/70 hover:border-zinc-300 dark:border-white/[0.06] dark:hover:border-white/[0.12]"
                    )}
                  >
                    {/* Cover */}
                    <div className="relative h-36 w-full overflow-hidden bg-zinc-100 dark:bg-[#090A0A]">
                      {property.coverSignedUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={property.coverSignedUrl}
                          alt={property.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-600">
                          <Building2 className="h-8 w-8" />
                        </div>
                      )}

                      <span className="absolute left-3 top-3 rounded-full bg-zinc-950/75 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-sm">
                        {PROPERTY_CATEGORY_LABELS[property.category]}
                      </span>

                      {property.code ? (
                        <span className="absolute right-3 top-3 rounded-full bg-zinc-950/70 px-2 py-0.5 font-mono text-[10px] text-zinc-200 backdrop-blur-sm">
                          {property.code}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-1 flex-col p-4">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        {PROPERTY_TYPE_LABELS[property.propertyType] ??
                          property.propertyType}{" "}
                        · {PROPERTY_STATUS_LABELS[property.status]}
                      </p>

                      <h3 className="mt-1 line-clamp-1 text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {property.title}
                      </h3>

                      {property.addressLine || property.neighborhood ? (
                        <p className="mt-1 flex items-center gap-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {[property.addressLine, property.neighborhood]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      ) : null}

                      <div className="mt-3 flex items-baseline justify-between gap-2 pt-2">
                        <span className="font-mono text-sm font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
                          {property.price !== null
                            ? formatMoney(property.price, property.currency)
                            : "Consultar"}
                        </span>
                        {areaLabel ? (
                          <span className="truncate font-mono text-[10px] text-zinc-400">
                            {property.totalArea} {property.areaUnit}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-zinc-200/60 pt-2.5 text-[11px] text-zinc-500 dark:border-white/[0.06] dark:text-zinc-400">
                        <span className="truncate">
                          {property.assignedAgentName
                            ? `Agente: ${property.assignedAgentName}`
                            : "Sin agente"}
                        </span>
                        <span className="shrink-0 font-mono">
                          {property.mediaCount} archivo(s)
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Panel derecho de gestión por propiedad */}
        <aside className="xl:col-span-4">
          {!selectedProperty ? (
            <div className="rounded-3xl border border-dashed border-zinc-300/80 bg-white p-8 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-400">
              Selecciona una propiedad de la grilla para gestionar sus fotos,
              inquilino, propietario e historial de pagos.
            </div>
          ) : (
            <div className="space-y-4 rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                      {PROPERTY_CATEGORY_LABELS[selectedProperty.category]}
                    </span>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                      {PROPERTY_STATUS_LABELS[selectedProperty.status]}
                    </span>
                  </div>
                  <h2 className="mt-2 text-base font-semibold text-zinc-950 dark:text-zinc-100">
                    {selectedProperty.title}
                  </h2>
                  {selectedProperty.addressLine ? (
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {[
                        selectedProperty.addressLine,
                        selectedProperty.neighborhood,
                        selectedProperty.city,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  ) : null}
                </div>

                {canWrite ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProperty(selectedProperty);
                        setFormOpen(true);
                      }}
                      title="Editar propiedad"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-600 hover:border-emerald-500/40 hover:text-emerald-600 dark:border-white/[0.08] dark:text-zinc-300"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => handleSoftDelete(selectedProperty)}
                      title="Eliminar propiedad"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200/80 text-zinc-600 hover:border-red-500/30 hover:text-red-600 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              {mutationError ? (
                <div className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{mutationError}</span>
                </div>
              ) : null}

              {/* Datos clave */}
              <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#F7F9F8] p-3.5 text-xs dark:bg-[#090A0A]">
                <div>
                  <span className="block text-[11px] text-zinc-500">Valor</span>
                  <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                    {selectedProperty.price !== null
                      ? formatMoney(
                          selectedProperty.price,
                          selectedProperty.currency
                        )
                      : "Sin precio"}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-500">
                    Superficie
                  </span>
                  <span className="font-mono text-zinc-800 dark:text-zinc-200">
                    {formatAreaWithConversion(
                      selectedProperty.totalArea,
                      selectedProperty.areaUnit
                    ) ?? "No indicada"}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-500">
                    Agente responsable
                  </span>
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {selectedProperty.assignedAgentName ?? "Sin asignar"}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-500">
                    Propietario
                  </span>
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {selectedProperty.ownerName ?? "No vinculado"}
                  </span>
                </div>
              </div>

              {/* Inquilino activo (desde contracts reales) */}
              <div className="space-y-2 rounded-2xl border border-zinc-200/70 p-3.5 dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <User className="h-3.5 w-3.5 text-emerald-500" />
                    Inquilino / Contrato activo
                  </span>
                  <Link
                    href="/leases"
                    className="text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ver alquileres
                  </Link>
                </div>

                {selectedProperty.activeLease ? (
                  <div className="space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
                    <p className="font-medium text-zinc-950 dark:text-zinc-100">
                      {selectedProperty.activeLease.tenantName}
                    </p>
                    {selectedProperty.activeLease.tenantPhone ? (
                      <p className="flex items-center gap-1.5 font-mono text-[11px]">
                        <Phone className="h-3 w-3 text-emerald-500" />
                        {selectedProperty.activeLease.tenantPhone}
                      </p>
                    ) : null}
                    <p className="font-mono text-[11px] text-zinc-500">
                      Canon:{" "}
                      {formatMoney(
                        selectedProperty.activeLease.monthlyRent,
                        selectedProperty.activeLease.currency
                      )}{" "}
                      · Vence {selectedProperty.activeLease.endDate}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Sin contrato de alquiler vigente vinculado.
                  </p>
                )}
              </div>

              {/* Fotos y documentos (shared/storage -> Signed URLs) */}
              <div className="space-y-2.5 rounded-2xl border border-zinc-200/70 p-3.5 dark:border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Fotos y documentos (Storage privado)
                  </span>

                  {canWrite ? (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:bg-emerald-400/12 dark:text-emerald-300">
                      {uploadingMedia ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ImagePlus className="h-3 w-3" />
                      )}
                      <span>{uploadingMedia ? "Subiendo..." : "Subir"}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,application/pdf"
                        disabled={uploadingMedia}
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </label>
                  ) : null}
                </div>

                {!detailData && !loadingDetail ? (
                  <button
                    type="button"
                    onClick={() => loadDetail(selectedProperty.id)}
                    className="w-full rounded-2xl border border-dashed border-zinc-300/80 py-3 text-xs font-medium text-emerald-600 hover:bg-emerald-500/5 dark:border-white/[0.1] dark:text-emerald-400"
                  >
                    Cargar galería e historial de pagos
                  </button>
                ) : loadingDetail ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-zinc-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Firmando URLs desde Storage privado...
                  </div>
                ) : detailError ? (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {detailError}
                  </p>
                ) : detailData && detailData.media.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {detailData.media.map((media) => (
                      <div
                        key={media.id}
                        className="group relative overflow-hidden rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] dark:border-white/[0.06] dark:bg-[#090A0A]"
                      >
                        {media.mediaType === "image" && media.signedUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={media.signedUrl}
                            alt="Foto de propiedad"
                            loading="lazy"
                            className="h-24 w-full object-cover"
                          />
                        ) : (
                          <a
                            href={media.signedUrl ?? "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="flex h-24 flex-col items-center justify-center gap-1 p-2 text-[11px] text-zinc-600 hover:text-emerald-600 dark:text-zinc-300"
                          >
                            <FileText className="h-5 w-5" />
                            <span>Ver PDF</span>
                          </a>
                        )}

                        {canWrite ? (
                          <div className="flex items-center justify-between gap-1 px-2 py-1 text-[10px]">
                            <button
                              type="button"
                              disabled={media.isCover || isMutating}
                              onClick={() => handleSetCover(media.id)}
                              className={cn(
                                "inline-flex items-center gap-1 font-medium",
                                media.isCover
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                              )}
                            >
                              <Star className="h-2.5 w-2.5" />
                              {media.isCover ? "Portada" : "Usar portada"}
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => handleDeleteMedia(media.id)}
                              aria-label="Eliminar archivo"
                              className="text-zinc-400 hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Sin archivos subidos todavía. Toda media se guarda con{" "}
                    <code className="font-mono text-[10px]">storage_path</code>{" "}
                    relativo.
                  </p>
                )}
              </div>

              {/* Historial de pagos (real desde financial_entries) */}
              <div className="space-y-2 rounded-2xl border border-zinc-200/70 p-3.5 dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                    Historial de pagos
                  </span>
                  <Link
                    href="/billing"
                    className="text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ir a Facturación
                  </Link>
                </div>

                {detailData && detailData.payments.length > 0 ? (
                  <div className="space-y-1.5">
                    {detailData.payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F9F8] px-3 py-2 text-xs dark:bg-[#090A0A]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                            {payment.description ?? payment.entryType}
                          </p>
                          <p className="font-mono text-[10px] text-zinc-400">
                            {payment.periodMonth ?? payment.dueDate ?? "—"} ·{" "}
                            {payment.status}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                          {formatMoney(payment.amount, payment.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Sin movimientos financieros registrados para esta propiedad.
                  </p>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {formOpen ? (
        <PropertyFormModal
          key={editingProperty?.id ?? "new-property"}
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingProperty(null);
          }}
          editingProperty={editingProperty}
          options={formOptions}
          defaultRegion={defaultRegion}
          defaultCurrency={defaultCurrency}
        />
      ) : null}
    </div>
  );
}
