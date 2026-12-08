"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Building2,
  Camera,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  ImagePlus,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Pencil,
  Phone,
  Star,
  Trash2,
  UploadCloud,
  User,
  Wallet,
} from "lucide-react";
import type { PropertyStatus } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import {
  sanitizeExternalHttpUrl,
  sanitizeTelHref,
} from "@/shared/lib/safe-links";
import {
  Badge,
  Button,
  EmptyState,
  InlineAlert,
  InsetTile,
  Modal,
  SafeImage,
  type BadgeVariant,
} from "@/shared/ui";
import {
  formatAreaShort,
  formatAreaWithConversion,
  PROPERTY_CATEGORY_LABELS,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  VALID_STATUSES_BY_OPERATION,
  type PropertyDetailData,
  type PropertyFormOptions,
  type PropertyListItem,
  type PropertyMediaItem,
} from "../domain";

export type PropertyDetailTab = "summary" | "gallery" | "finance";

interface PropertyDetailModalProps {
  property: PropertyListItem | null;
  open: boolean;
  initialTab?: PropertyDetailTab;
  preventClose?: boolean;
  onClose: () => void;
  formOptions: PropertyFormOptions;
  canWrite: boolean;
  organizationTimezone: string;
  detailData: PropertyDetailData | null;
  detailError: string | null;
  loadingDetail: boolean;
  uploadProgress: { current: number; total: number } | null;
  copied: boolean;
  onCopyPitch: (property: PropertyListItem) => void;
  onQuickStatusChange: (
    property: PropertyListItem,
    nextStatus: PropertyStatus
  ) => void;
  onQuickAgentChange: (
    property: PropertyListItem,
    nextAgentId: string
  ) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onOpenLightbox: (imageIndex: number) => void;
  onSetCover: (mediaId: string) => void;
  onRequestDeleteMedia: (media: PropertyMediaItem) => void;
  onEdit: (property: PropertyListItem) => void;
  onRequestArchive: (property: PropertyListItem) => void;
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: "Pagado",
  pending: "Pendiente",
  overdue: "Vencido",
  canceled: "Anulado",
};

const PAYMENT_STATUS_VARIANT: Record<string, BadgeVariant> = {
  paid: "emerald",
  pending: "amber",
  overdue: "danger",
  canceled: "neutral",
};

const PAYMENT_ENTRY_LABELS: Record<string, string> = {
  rent_income: "Cobro de alquiler",
  owner_settlement: "Liquidación a propietario",
  commission_income: "Comisión",
  maintenance_expense: "Gasto de mantenimiento",
  deposit: "Depósito",
  other: "Movimiento",
};

const STATUS_BADGE_VARIANT: Record<PropertyStatus, BadgeVariant> = {
  available: "emerald",
  reserved: "amber",
  rented: "solid",
  sold: "neutral",
  purchased: "neutral",
  maintenance: "amber",
  inactive: "neutral",
};

function sanitizeWhatsAppHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function PropertyDetailModal({
  property,
  open,
  initialTab = "summary",
  preventClose = false,
  onClose,
  formOptions,
  canWrite,
  organizationTimezone,
  detailData,
  detailError,
  loadingDetail,
  uploadProgress,
  copied,
  onCopyPitch,
  onQuickStatusChange,
  onQuickAgentChange,
  onUploadFiles,
  onOpenLightbox,
  onSetCover,
  onRequestDeleteMedia,
  onEdit,
  onRequestArchive,
}: PropertyDetailModalProps) {
  const [activeTab, setActiveTab] = useState<PropertyDetailTab>(initialTab);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  if (!open || !property) return null;

  const allowedStatuses = VALID_STATUSES_BY_OPERATION[property.operationType];
  const ownerWaHref = sanitizeWhatsAppHref(property.ownerPhone);
  const tenantWaHref = sanitizeWhatsAppHref(property.activeLease?.tenantPhone);
  const areaDetail = formatAreaWithConversion(
    property.totalArea,
    property.areaUnit
  );
  const coveredAreaDetail = formatAreaShort(
    property.coveredArea,
    property.areaUnit
  );

  const galleryImages = (detailData?.media ?? []).filter(
    (item) => item.mediaType === "image"
  );
  const galleryDocuments = (detailData?.media ?? []).filter(
    (item) => item.mediaType !== "image"
  );

  const locationText = [property.addressLine, property.neighborhood, property.city]
    .filter(Boolean)
    .join(" · ");

  const tabs: Array<{ id: PropertyDetailTab; label: string; count?: number }> = [
    { id: "summary", label: "Resumen" },
    {
      id: "gallery",
      label: "Galería",
      count: detailData?.media.length ?? property.mediaCount,
    },
    { id: "finance", label: "Finanzas" },
  ];

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (files && files.length > 0) {
      onUploadFiles(files);
    }
    event.target.value = "";
  }

  function handleDropFiles(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingFiles(false);
    if (!canWrite || uploadProgress) return;
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      onUploadFiles(event.dataTransfer.files);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={property.title}
      subtitle={locationText || PROPERTY_TYPE_LABELS[property.propertyType]}
      maxWidth="2xl"
      preventClose={preventClose || Boolean(uploadProgress)}
    >
      <div className="space-y-4">
        {/* Badges de estado y categoría */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="emerald">
              {PROPERTY_CATEGORY_LABELS[property.category]}
            </Badge>
            <Badge variant={STATUS_BADGE_VARIANT[property.status]} dot>
              {PROPERTY_STATUS_LABELS[property.status]}
            </Badge>
            {property.code ? (
              <Badge variant="neutral" mono>
                {property.code}
              </Badge>
            ) : null}
          </div>

          {locationText ? (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate">{locationText}</span>
            </span>
          ) : null}
        </div>

        {/* Selector de 3 pestañas */}
        <div
          role="tablist"
          aria-label="Secciones de la propiedad"
          className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-all duration-150",
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-inset ring-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" && tab.count > 0 ? (
                  <span className="rounded-full bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* PESTAÑA 1: RESUMEN Y GESTIÓN */}
        {activeTab === "summary" ? (
          <div className="animate-gest-fade-up space-y-4">
            {/* Precio y specs */}
            <InsetTile padding="md" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="block text-[11px] font-medium text-[var(--text-muted)]">
                    {property.operationType === "rent"
                      ? "Valor mensual"
                      : "Valor publicado"}
                  </span>
                  <span className="font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                    {property.price !== null
                      ? formatMoney(property.price, property.currency)
                      : "Consultar"}
                  </span>
                </div>
                {property.expensesAmount !== null &&
                property.expensesAmount > 0 ? (
                  <div className="text-right">
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      Expensas
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
                      + {formatMoney(property.expensesAmount, property.currency)}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Tipo
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {PROPERTY_TYPE_LABELS[property.propertyType]}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    Superficie total
                  </span>
                  <span className="font-mono text-[var(--text-primary)] tabular-nums">
                    {areaDetail ?? "No indicada"}
                  </span>
                </div>
                {coveredAreaDetail ? (
                  <div>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      Superficie cubierta
                    </span>
                    <span className="font-mono text-[var(--text-primary)] tabular-nums">
                      {coveredAreaDetail}
                    </span>
                  </div>
                ) : null}
                {property.rooms || property.bedrooms || property.bathrooms ? (
                  <div>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      Distribución
                    </span>
                    <span className="font-mono text-[var(--text-primary)] tabular-nums">
                      {[
                        property.rooms ? `${property.rooms} amb` : null,
                        property.bedrooms ? `${property.bedrooms} dorm` : null,
                        property.bathrooms
                          ? `${property.bathrooms} ${property.bathrooms === 1 ? "baño" : "baños"}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                ) : null}
              </div>

              {property.description ? (
                <p className="border-t border-[var(--border-subtle)] pt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {property.description}
                </p>
              ) : null}
            </InsetTile>

            {/* Gestión rápida: Estado + Responsable */}
            <InsetTile padding="md" className="space-y-3">
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Estado rápido
                </span>
                {canWrite ? (
                  <div className="flex flex-wrap gap-1.5">
                    {allowedStatuses.map((statusOption) => {
                      const active = property.status === statusOption;
                      return (
                        <button
                          key={statusOption}
                          type="button"
                          onClick={() =>
                            onQuickStatusChange(property, statusOption)
                          }
                          className={cn(
                            "rounded-full border px-3 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-[0.96]",
                            active
                              ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          )}
                        >
                          {PROPERTY_STATUS_LABELS[statusOption]}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <Badge variant={STATUS_BADGE_VARIANT[property.status]} dot>
                    {PROPERTY_STATUS_LABELS[property.status]}
                  </Badge>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={`modal-quick-agent-${property.id}`}
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Quién atiende esta propiedad
                </label>
                {canWrite ? (
                  <select
                    id={`modal-quick-agent-${property.id}`}
                    value={property.assignedAgentId ?? ""}
                    onChange={(e) =>
                      onQuickAgentChange(property, e.target.value)
                    }
                    className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors focus:border-emerald-500/60 focus:outline-none"
                  >
                    <option value="">
                      Sin asignar — lo gestiona el broker
                    </option>
                    {formOptions.agents.map((agent) => (
                      <option key={agent.userId} value={agent.userId}>
                        {agent.fullName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {property.assignedAgentName ??
                      "Sin asignar — lo gestiona el broker"}
                  </p>
                )}
              </div>
            </InsetTile>

            {/* Propietario e Inquilino en 2 columnas */}
            <div className="grid gap-3 sm:grid-cols-2">
              <InsetTile padding="md" className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <User className="h-3.5 w-3.5 text-emerald-500" />
                    Propietario
                  </span>
                  <Link
                    href="/contacts"
                    prefetch
                    className="text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ver contactos
                  </Link>
                </div>

                {property.ownerName ? (
                  <div className="space-y-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {property.ownerName}
                      </p>
                      {property.ownerPhone ? (
                        <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {property.ownerPhone}
                        </p>
                      ) : null}
                    </div>
                    {property.ownerPhone ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sanitizeTelHref(property.ownerPhone) ? (
                          <a
                            href={sanitizeTelHref(property.ownerPhone)!}
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-[0.97]"
                          >
                            <Phone className="h-3 w-3 text-emerald-500" />
                            Llamar
                          </a>
                        ) : null}
                        {ownerWaHref ? (
                          <a
                            href={ownerWaHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-[0.97] dark:border-emerald-400/25 dark:text-emerald-300"
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Sin propietario vinculado todavía.
                  </p>
                )}
              </InsetTile>

              <InsetTile padding="md" className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <User className="h-3.5 w-3.5 text-emerald-500" />
                    Inquilino activo
                  </span>
                  <Link
                    href="/leases"
                    prefetch
                    className="text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Ver alquileres
                  </Link>
                </div>

                {property.activeLease ? (
                  <div className="space-y-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {property.activeLease.tenantName}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {formatMoney(
                          property.activeLease.monthlyRent,
                          property.activeLease.currency
                        )}
                        /mes · Vence {property.activeLease.endDate}
                      </p>
                    </div>

                    {property.activeLease.tenantPhone ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sanitizeTelHref(property.activeLease.tenantPhone) ? (
                          <a
                            href={
                              sanitizeTelHref(property.activeLease.tenantPhone)!
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-[0.97]"
                          >
                            <Phone className="h-3 w-3 text-emerald-500" />
                            Llamar
                          </a>
                        ) : null}
                        {tenantWaHref ? (
                          <a
                            href={tenantWaHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-[0.97] dark:border-emerald-400/25 dark:text-emerald-300"
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    No tiene un contrato de alquiler vigente vinculado.
                  </p>
                )}
              </InsetTile>
            </div>
          </div>
        ) : null}

        {/* PESTAÑA 2: GALERÍA Y ARCHIVOS */}
        {activeTab === "gallery" ? (
          <div className="animate-gest-fade-up space-y-4">
            {canWrite ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={handleDropFiles}
                className={cn(
                  "relative flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition-all duration-150",
                  isDraggingFiles
                    ? "border-emerald-500 bg-emerald-500/10"
                    : "border-[var(--border-strong)] bg-[var(--bg-inset)] hover:border-emerald-500/50"
                )}
              >
                {uploadProgress ? (
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
                    <p className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                      Optimizando y subiendo archivo {uploadProgress.current} de{" "}
                      {uploadProgress.total}...
                    </p>
                  </div>
                ) : (
                  <>
                    <UploadCloud className="h-5 w-5 text-emerald-500" />
                    <p className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                      Arrastra fotos o documentos aquí
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      JPG, PNG, WEBP o PDF hasta 15 MB · Optimización automática
                    </p>
                    <label className="mt-3 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.97] dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300">
                      <ImagePlus className="h-3.5 w-3.5" />
                      Elegir archivos
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,image/avif,application/pdf"
                        disabled={Boolean(uploadProgress)}
                        onChange={handleFileInputChange}
                        className="sr-only"
                      />
                    </label>
                  </>
                )}
              </div>
            ) : null}

            {loadingDetail && !detailData ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                Cargando galería...
              </div>
            ) : detailError && !detailData ? (
              <InlineAlert variant="error" message={detailError} />
            ) : (
              <>
                {galleryImages.length > 0 ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Fotos ({galleryImages.length})
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Clic para ampliar
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {galleryImages.map((img, index) => (
                        <div
                          key={img.id}
                          className="group overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)]"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenLightbox(index)}
                            className="relative block h-28 w-full overflow-hidden text-left"
                          >
                            <SafeImage
                              src={img.signedUrl}
                              alt={`Foto ${index + 1} de ${property.title}`}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                              fallback={
                                <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                                  <Building2 className="h-5 w-5" />
                                </div>
                              }
                            />
                            <span className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
                              <Maximize2 className="h-3 w-3" />
                            </span>
                            {img.isCover ? (
                              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-[#090A0A]">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                Portada
                              </span>
                            ) : null}
                          </button>

                          {canWrite ? (
                            <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px]">
                              <button
                                type="button"
                                disabled={img.isCover}
                                onClick={() => onSetCover(img.id)}
                                className={cn(
                                  "inline-flex items-center gap-1 font-medium transition-colors",
                                  img.isCover
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                )}
                              >
                                <Star className="h-3 w-3" />
                                {img.isCover ? "Portada" : "Usar portada"}
                              </button>
                              <button
                                type="button"
                                onClick={() => onRequestDeleteMedia(img)}
                                aria-label="Eliminar foto"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {galleryDocuments.length > 0 ? (
                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-[var(--text-primary)]">
                      Documentos ({galleryDocuments.length})
                    </span>
                    <div className="space-y-1.5">
                      {galleryDocuments.map((doc, idx) => (
                        <InsetTile
                          key={doc.id}
                          padding="sm"
                          className="flex items-center justify-between gap-2"
                        >
                          <a
                            href={sanitizeExternalHttpUrl(doc.signedUrl) ?? "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-[var(--text-primary)] hover:text-emerald-600 dark:hover:text-emerald-400"
                          >
                            <FileText className="h-4 w-4 shrink-0 text-emerald-500" />
                            <span className="truncate">
                              Documento PDF #{idx + 1}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          </a>
                          {canWrite ? (
                            <button
                              type="button"
                              onClick={() => onRequestDeleteMedia(doc)}
                              aria-label="Eliminar documento"
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </InsetTile>
                      ))}
                    </div>
                  </div>
                ) : null}

                {galleryImages.length === 0 &&
                galleryDocuments.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Camera className="h-5 w-5" />}
                    title="Sin fotos ni documentos todavía"
                    description={
                      canWrite
                        ? "Sube las primeras fotos para destacar esta propiedad en tu cartera."
                        : "Esta propiedad aún no tiene fotos o documentos cargados."
                    }
                  />
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {/* PESTAÑA 3: FINANZAS E HISTORIAL */}
        {activeTab === "finance" ? (
          <div className="animate-gest-fade-up space-y-4">
            {/* Contrato vigente */}
            <InsetTile padding="md" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <FileText className="h-3.5 w-3.5 text-emerald-500" />
                  Contrato vigente
                </span>
                <Link
                  href="/leases"
                  prefetch
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Ir a Alquileres
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              {property.activeLease ? (
                <div className="space-y-1 text-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {property.activeLease.tenantName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatMoney(
                        property.activeLease.monthlyRent,
                        property.activeLease.currency
                      )}
                      /mes
                    </span>
                  </div>
                  <p className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                    Vigencia: {property.activeLease.startDate} →{" "}
                    {property.activeLease.endDate}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  No hay un contrato activo registrado para esta propiedad.
                </p>
              )}
            </InsetTile>

            {/* Últimos pagos y liquidaciones */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                  Pagos y liquidaciones
                </span>
                <Link
                  href="/billing"
                  prefetch
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Ir a Facturación
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              {loadingDetail && !detailData ? (
                <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                  Cargando movimientos...
                </div>
              ) : detailData && detailData.payments.length > 0 ? (
                <div className="space-y-1.5">
                  {detailData.payments.map((payment) => (
                    <InsetTile
                      key={payment.id}
                      padding="sm"
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {payment.description ??
                            PAYMENT_ENTRY_LABELS[payment.entryType] ??
                            "Movimiento"}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {payment.periodMonth ?? payment.dueDate ?? "—"}
                          </span>
                          <Badge
                            variant={
                              PAYMENT_STATUS_VARIANT[payment.status] ??
                              "neutral"
                            }
                          >
                            {PAYMENT_STATUS_LABELS[payment.status] ??
                              payment.status}
                          </Badge>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatMoney(payment.amount, payment.currency)}
                      </span>
                    </InsetTile>
                  ))}
                </div>
              ) : (
                <InsetTile padding="md" className="text-center">
                  <p className="text-xs text-[var(--text-muted)]">
                    Todavía no hay cobros ni liquidaciones cargados para esta
                    propiedad.
                  </p>
                </InsetTile>
              )}
            </div>

            {/* Actividad reciente */}
            <div className="space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Clock className="h-3.5 w-3.5 text-emerald-500" />
                Actividad reciente
              </span>

              {detailData && detailData.auditLogs.length > 0 ? (
                <div className="space-y-1.5">
                  {detailData.auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start gap-2.5 rounded-2xl bg-[var(--bg-inset)] px-3 py-2.5 ring-1 ring-inset ring-[var(--border-subtle)]"
                    >
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--text-primary)]">
                          {log.label}
                        </p>
                        {log.detail ? (
                          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                            {log.detail}
                          </p>
                        ) : null}
                        <p className="mt-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                          {formatDateTimeInTimezone(
                            log.createdAt,
                            organizationTimezone
                          )}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <InsetTile padding="md" className="text-center">
                  <p className="text-xs text-[var(--text-muted)]">
                    Los cambios de estado, fotos y ediciones aparecerán aquí.
                  </p>
                </InsetTile>
              )}
            </div>
          </div>
        ) : null}

        {/* Barra de acciones inferior */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onCopyPitch(property)}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            Copiar ficha WhatsApp
          </Button>

          {canWrite ? (
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onEdit(property)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRequestArchive(property)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Archivar
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
