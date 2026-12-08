"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  Bath,
  BedDouble,
  Building2,
  Camera,
  Check,
  Copy,
  DollarSign,
  History,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  RotateCcw,
  Ruler,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type {
  Currency,
  PropertyCategory,
  PropertyStatus,
  Region,
} from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatMoney } from "@/shared/lib/format";
import { sanitizeTelHref } from "@/shared/lib/safe-links";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  SafeImage,
  SurfaceCard,
  useToast,
} from "@/shared/ui";
import {
  deletePropertyMediaAction,
  getPropertyDetailAction,
  quickUpdatePropertyAction,
  setPropertyCoverAction,
  softDeletePropertyAction,
} from "../actions";
import { uploadPropertyFileWithOptimization } from "../client-upload";
import {
  derivePropertyCategory,
  formatAreaShort,
  PROPERTY_CATEGORY_LABELS,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  type PropertyDetailData,
  type PropertyFormOptions,
  type PropertyListItem,
  type PropertyMediaItem,
  type PropertyTypeValue,
} from "../domain";
import { formatPropertyCommercialShareText } from "../intake";
import {
  PropertyDetailModal,
  type PropertyDetailTab,
} from "./PropertyDetailModal";
import { PropertyFormModal } from "./PropertyFormModal";
import { PropertyLightbox } from "./PropertyLightbox";

interface PropertiesClientViewProps {
  properties: PropertyListItem[];
  formOptions: PropertyFormOptions;
  canWrite: boolean;
  canUseAi: boolean;
  defaultRegion: Region;
  defaultCurrency: Currency;
  organizationName: string;
  organizationTimezone: string;
  initialPropertyId?: string;
}

type SortOption = "newest" | "price_asc" | "price_desc";

type OptimisticPropertyPatch = Partial<
  Pick<
    PropertyListItem,
    | "status"
    | "category"
    | "assignedAgentId"
    | "assignedAgentName"
    | "coverSignedUrl"
    | "mediaCount"
    | "imageCount"
  >
>;

const CATEGORIES: Array<{ id: "all" | PropertyCategory; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "purchased", label: "Compradas" },
  { id: "for_sale", label: "En venta" },
  { id: "rented", label: "Alquiladas" },
  { id: "for_rent", label: "En alquiler" },
];

function sanitizeWhatsAppHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export function PropertiesClientView({
  properties,
  formOptions,
  canWrite,
  canUseAi,
  defaultRegion,
  defaultCurrency,
  organizationName,
  organizationTimezone,
  initialPropertyId,
}: PropertiesClientViewProps) {
  const router = useRouter();
  const toast = useToast();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Filtros y orden
  const [categoryFilter, setCategoryFilter] = useState<
    "all" | PropertyCategory
  >("all");
  const [search, setSearch] = useState("");
  const [currencyFilter, setCurrencyFilter] = useState<"all" | Currency>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | PropertyTypeValue>(
    "all"
  );
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  // Estado optimista 0ms
  const [optimisticPatches, setOptimisticPatches] = useState<
    Record<string, OptimisticPropertyPatch>
  >({});
  const [optimisticDeletedIds, setOptimisticDeletedIds] = useState<
    Record<string, true>
  >({});

  // Ventana modal dedicada de propiedad (reemplaza panel fijo derecho)
  const validInitialPropertyId =
    initialPropertyId && properties.some((p) => p.id === initialPropertyId)
      ? initialPropertyId
      : null;
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    validInitialPropertyId
  );
  const [detailModalTab, setDetailModalTab] =
    useState<PropertyDetailTab>("summary");

  // Caché de detalle bajo demanda (galería, contrato, pagos y actividad)
  const [detailCache, setDetailCache] = useState<
    Record<string, PropertyDetailData>
  >({});
  const [detailErrorState, setDetailErrorState] = useState<{
    propertyId: string;
    message: string;
  } | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  // Modales, confirmaciones y Lightbox
  const [formOpen, setFormOpen] = useState(false);
  const [editingProperty, setEditingProperty] =
    useState<PropertyListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PropertyListItem | null>(
    null
  );
  const [deleteMediaTarget, setDeleteMediaTarget] =
    useState<PropertyMediaItem | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Subida múltiple de archivos
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [, startMutationTransition] = useTransition();

  // Lista combinada con parches optimistas
  const visibleProperties = useMemo(() => {
    return properties
      .filter((p) => !optimisticDeletedIds[p.id])
      .map((p) => {
        const patch = optimisticPatches[p.id];
        return patch ? { ...p, ...patch } : p;
      });
  }, [properties, optimisticPatches, optimisticDeletedIds]);

  // Contadores en vivo por categoría
  const categoryCounts = useMemo(() => {
    const counts: Record<"all" | PropertyCategory, number> = {
      all: visibleProperties.length,
      purchased: 0,
      for_sale: 0,
      rented: 0,
      for_rent: 0,
    };
    for (const p of visibleProperties) {
      counts[p.category] += 1;
    }
    return counts;
  }, [visibleProperties]);

  const hasActiveFilters =
    categoryFilter !== "all" ||
    search.trim().length > 0 ||
    currencyFilter !== "all" ||
    typeFilter !== "all" ||
    agentFilter !== "all" ||
    sortBy !== "newest";

  // Filtrado y ordenamiento en tiempo real
  const filteredProperties = useMemo(() => {
    const q = search.trim().toLowerCase();

    const filtered = visibleProperties.filter((p) => {
      if (categoryFilter !== "all" && p.category !== categoryFilter) {
        return false;
      }
      if (currencyFilter !== "all" && p.currency !== currencyFilter) {
        return false;
      }
      if (typeFilter !== "all" && p.propertyType !== typeFilter) {
        return false;
      }
      if (agentFilter === "unassigned" && p.assignedAgentId !== null) {
        return false;
      }
      if (
        agentFilter !== "all" &&
        agentFilter !== "unassigned" &&
        p.assignedAgentId !== agentFilter
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          p.title,
          p.code,
          p.addressLine,
          p.neighborhood,
          p.city,
          p.ownerName,
          p.assignedAgentName,
          p.activeLease?.tenantName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "newest") return filtered;

    return [...filtered].sort((a, b) => {
      const aPrice = a.price;
      const bPrice = b.price;
      if (aPrice === null && bPrice === null) return 0;
      if (aPrice === null) return 1;
      if (bPrice === null) return -1;
      return sortBy === "price_asc" ? aPrice - bPrice : bPrice - aPrice;
    });
  }, [
    visibleProperties,
    categoryFilter,
    currencyFilter,
    typeFilter,
    agentFilter,
    search,
    sortBy,
  ]);

  const selectedProperty = useMemo(() => {
    if (!selectedPropertyId) return null;
    return (
      visibleProperties.find((p) => p.id === selectedPropertyId) ?? null
    );
  }, [visibleProperties, selectedPropertyId]);

  const activeDetail = selectedProperty
    ? (detailCache[selectedProperty.id] ?? null)
    : null;
  const activeDetailError =
    selectedProperty && detailErrorState?.propertyId === selectedProperty.id
      ? detailErrorState.message
      : null;

  const galleryImages = useMemo(
    () =>
      (activeDetail?.media ?? []).filter((item) => item.mediaType === "image"),
    [activeDetail]
  );

  const fetchPropertyDetail = useCallback(async (propertyId: string) => {
    setLoadingDetailId(propertyId);
    setDetailErrorState((prev) =>
      prev?.propertyId === propertyId ? null : prev
    );

    try {
      const result = await getPropertyDetailAction(propertyId);
      setLoadingDetailId((curr) => (curr === propertyId ? null : curr));

      if (!result.ok || !result.data) {
        setDetailErrorState({
          propertyId,
          message: result.error ?? "No se pudo cargar la información.",
        });
        return;
      }

      const detailPayload = result.data;
      setDetailCache((prev) => ({ ...prev, [propertyId]: detailPayload }));
    } catch (error) {
      setLoadingDetailId((curr) => (curr === propertyId ? null : curr));
      setDetailErrorState({
        propertyId,
        message:
          error instanceof Error
            ? error.message
            : "No se pudo cargar el detalle de la propiedad.",
      });
    }
  }, []);

  const initialFetchDoneRef = useRef(false);
  useEffect(() => {
    if (validInitialPropertyId && !initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      void fetchPropertyDetail(validInitialPropertyId);
    }
  }, [validInitialPropertyId, fetchPropertyDetail]);

  // Atajo `/` para enfocar el buscador local (sin tocar AppShell)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const hasOpenOverlay =
        lightboxIndex !== null ||
        selectedPropertyId !== null ||
        formOpen ||
        deleteTarget !== null ||
        deleteMediaTarget !== null;

      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !hasOpenOverlay &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    }

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    lightboxIndex,
    selectedPropertyId,
    formOpen,
    deleteTarget,
    deleteMediaTarget,
  ]);

  function clearAllFilters() {
    setCategoryFilter("all");
    setSearch("");
    setCurrencyFilter("all");
    setTypeFilter("all");
    setAgentFilter("all");
    setSortBy("newest");
  }

  function handleOpenProperty(
    propertyId: string,
    targetTab: PropertyDetailTab = "summary"
  ) {
    setDetailModalTab(targetTab);
    setSelectedPropertyId(propertyId);
    if (!detailCache[propertyId]) {
      void fetchPropertyDetail(propertyId);
    }
  }

  async function handleCopyCommercialPitch(property: PropertyListItem) {
    const shareText = formatPropertyCommercialShareText(property);
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedId(property.id);
      toast.success(
        "Ficha copiada para WhatsApp",
        "Ya puedes pegarla en cualquier chat."
      );
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === property.id ? null : curr));
      }, 1800);
    } catch {
      toast.error(
        "No se pudo copiar al portapapeles",
        "Verifica los permisos de copia del navegador."
      );
    }
  }

  // Cambio rápido de estado (0ms Optimistic + rollback + Toast)
  function handleQuickStatusChange(
    property: PropertyListItem,
    nextStatus: PropertyStatus
  ) {
    if (!canWrite || property.status === nextStatus) return;

    const prevPatch = optimisticPatches[property.id];
    const nextCategory = derivePropertyCategory(
      property.operationType,
      nextStatus
    );

    setOptimisticPatches((prev) => ({
      ...prev,
      [property.id]: {
        ...prev[property.id],
        status: nextStatus,
        category: nextCategory,
      },
    }));

    startMutationTransition(async () => {
      try {
        const res = await quickUpdatePropertyAction({
          propertyId: property.id,
          status: nextStatus,
        });

        if (!res.ok) {
          throw new Error(res.error ?? "Intenta nuevamente.");
        }

        toast.success(
          "Estado actualizado",
          `${property.title} ahora figura como ${PROPERTY_STATUS_LABELS[nextStatus]}.`
        );
        void fetchPropertyDetail(property.id);
        router.refresh();
      } catch (error) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[property.id] = prevPatch;
          } else {
            delete next[property.id];
          }
          return next;
        });
        toast.error(
          "No se pudo cambiar el estado",
          error instanceof Error ? error.message : "Intenta nuevamente."
        );
      }
    });
  }

  // Cambio rápido de agente responsable (0ms Optimistic + rollback + Toast)
  function handleQuickAgentChange(
    property: PropertyListItem,
    nextAgentId: string
  ) {
    if (!canWrite) return;
    const normalizedAgentId = nextAgentId.trim() ? nextAgentId : null;
    if (property.assignedAgentId === normalizedAgentId) return;

    const prevPatch = optimisticPatches[property.id];
    const agentName = normalizedAgentId
      ? (formOptions.agents.find((a) => a.userId === normalizedAgentId)
          ?.fullName ?? null)
      : null;

    setOptimisticPatches((prev) => ({
      ...prev,
      [property.id]: {
        ...prev[property.id],
        assignedAgentId: normalizedAgentId,
        assignedAgentName: agentName,
      },
    }));

    startMutationTransition(async () => {
      try {
        const res = await quickUpdatePropertyAction({
          propertyId: property.id,
          assignedAgentId: normalizedAgentId,
        });

        if (!res.ok) {
          throw new Error(res.error ?? "Intenta nuevamente.");
        }

        toast.success(
          "Responsable actualizado",
          agentName
            ? `Asignada a ${agentName}.`
            : "Quedó sin agente asignado (gestión del broker)."
        );
        void fetchPropertyDetail(property.id);
        router.refresh();
      } catch (error) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[property.id] = prevPatch;
          } else {
            delete next[property.id];
          }
          return next;
        });
        toast.error(
          "No se pudo actualizar el responsable",
          error instanceof Error ? error.message : "Intenta nuevamente."
        );
      }
    });
  }

  // Carga múltiple de fotos y PDFs con optimización >1.2 MB y Signed Upload URL
  async function uploadFiles(filesList: FileList | File[]) {
    if (!selectedProperty || !canWrite || uploadProgress) return;

    const files = Array.from(filesList).filter((f) => f.size > 0);
    if (files.length === 0) return;

    const propertyId = selectedProperty.id;
    let uploadedCount = 0;
    let firstError: string | null = null;
    let currentMediaCount = selectedProperty.mediaCount;
    let currentImageCount = selectedProperty.imageCount;
    let currentCoverUrl = selectedProperty.coverSignedUrl;

    setUploadProgress({ current: 0, total: files.length });

    try {
      for (let idx = 0; idx < files.length; idx += 1) {
        const file = files[idx];
        setUploadProgress({ current: idx + 1, total: files.length });

        const res = await uploadPropertyFileWithOptimization({
          propertyId,
          file,
        });

        if (!res.ok || !res.data) {
          if (!firstError) {
            firstError = res.error ?? `No se pudo subir ${file.name}.`;
          }
          continue;
        }

        const newItem = res.data;
        uploadedCount += 1;
        currentMediaCount += 1;
        if (newItem.mediaType === "image") {
          currentImageCount += 1;
          if (newItem.isCover || !currentCoverUrl) {
            currentCoverUrl = newItem.signedUrl;
          }
        }

        setDetailCache((prev) => {
          const existing = prev[propertyId];
          if (!existing) return prev;
          return {
            ...prev,
            [propertyId]: {
              ...existing,
              media: [...existing.media, newItem],
            },
          };
        });

        setOptimisticPatches((prev) => ({
          ...prev,
          [propertyId]: {
            ...prev[propertyId],
            mediaCount: currentMediaCount,
            imageCount: currentImageCount,
            coverSignedUrl: currentCoverUrl,
          },
        }));
      }

      if (uploadedCount > 0) {
        toast.success(
          uploadedCount === 1
            ? "Archivo agregado a la galería"
            : `${uploadedCount} archivos agregados`,
          firstError ? `Algunos archivos fallaron: ${firstError}` : undefined
        );
        void fetchPropertyDetail(propertyId);
        router.refresh();
      } else if (firstError) {
        toast.error("No se pudieron subir los archivos", firstError);
      }
    } catch (error) {
      toast.error(
        "No se pudieron subir los archivos",
        error instanceof Error ? error.message : "Intenta nuevamente."
      );
    } finally {
      setUploadProgress(null);
    }
  }

  // Marcar portada en 1 clic (0ms Optimistic + rollback + Toast)
  function handleSetCover(mediaId: string) {
    if (!selectedProperty || !canWrite) return;
    const propertyId = selectedProperty.id;
    const prevDetail = detailCache[propertyId];
    const targetMedia = prevDetail?.media.find((m) => m.id === mediaId);
    if (!targetMedia || targetMedia.isCover) return;

    const prevPatch = optimisticPatches[propertyId];

    setDetailCache((prev) => {
      const existing = prev[propertyId];
      if (!existing) return prev;
      const updatedMedia = existing.media
        .map((m) => ({ ...m, isCover: m.id === mediaId }))
        .sort((a, b) => Number(b.isCover) - Number(a.isCover));
      return {
        ...prev,
        [propertyId]: {
          ...existing,
          media: updatedMedia,
        },
      };
    });

    setOptimisticPatches((prev) => ({
      ...prev,
      [propertyId]: {
        ...prev[propertyId],
        coverSignedUrl: targetMedia.signedUrl,
      },
    }));

    setLightboxIndex((curr) => (curr !== null ? 0 : null));

    startMutationTransition(async () => {
      try {
        const res = await setPropertyCoverAction({ propertyId, mediaId });
        if (!res.ok) {
          throw new Error(res.error ?? "Intenta nuevamente.");
        }

        toast.success("Portada actualizada");
        void fetchPropertyDetail(propertyId);
        router.refresh();
      } catch (error) {
        if (prevDetail) {
          setDetailCache((prev) => ({ ...prev, [propertyId]: prevDetail }));
        }
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[propertyId] = prevPatch;
          } else {
            delete next[propertyId];
          }
          return next;
        });
        toast.error(
          "No se pudo cambiar la portada",
          error instanceof Error ? error.message : "Intenta nuevamente."
        );
      }
    });
  }

  // Borrado individual confirmado de archivo (0ms Optimistic + rollback + Toast)
  function confirmDeleteMedia() {
    if (!selectedProperty || !deleteMediaTarget || !canWrite) return;

    const propertyId = selectedProperty.id;
    const target = deleteMediaTarget;
    const prevDetail = detailCache[propertyId];
    const prevPatch = optimisticPatches[propertyId];

    setDeleteMediaTarget(null);

    if (prevDetail) {
      const remaining = prevDetail.media.filter((m) => m.id !== target.id);
      const remainingImages = remaining.filter((m) => m.mediaType === "image");
      if (
        target.isCover &&
        remainingImages.length > 0 &&
        !remainingImages.some((m) => m.isCover)
      ) {
        remainingImages[0] = { ...remainingImages[0], isCover: true };
      }
      const nextCover =
        remaining.find((m) => m.mediaType === "image" && m.isCover)
          ?.signedUrl ??
        remaining.find((m) => m.mediaType === "image")?.signedUrl ??
        null;

      setDetailCache((prev) => ({
        ...prev,
        [propertyId]: {
          ...prevDetail,
          media: remaining.map((m) =>
            remainingImages[0] && m.id === remainingImages[0].id
              ? remainingImages[0]
              : m
          ),
        },
      }));

      setOptimisticPatches((prev) => ({
        ...prev,
        [propertyId]: {
          ...prev[propertyId],
          mediaCount: remaining.length,
          imageCount: remainingImages.length,
          coverSignedUrl: nextCover,
        },
      }));
    }

    startMutationTransition(async () => {
      try {
        const res = await deletePropertyMediaAction({
          propertyId,
          mediaId: target.id,
        });

        if (!res.ok) {
          throw new Error(res.error ?? "Intenta nuevamente.");
        }

        toast.success("Archivo eliminado");
        void fetchPropertyDetail(propertyId);
        router.refresh();
      } catch (error) {
        if (prevDetail) {
          setDetailCache((prev) => ({ ...prev, [propertyId]: prevDetail }));
        }
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[propertyId] = prevPatch;
          } else {
            delete next[propertyId];
          }
          return next;
        });
        toast.error(
          "No se pudo eliminar el archivo",
          error instanceof Error ? error.message : "Intenta nuevamente."
        );
      }
    });
  }

  // Borrado lógico de propiedad (0ms Optimistic + rollback + Toast)
  function confirmSoftDeleteProperty() {
    if (!canWrite || !deleteTarget) return;

    const target = deleteTarget;

    setDeleteTarget(null);
    if (selectedPropertyId === target.id) {
      setSelectedPropertyId(null);
    }
    setOptimisticDeletedIds((prev) => ({ ...prev, [target.id]: true }));

    startMutationTransition(async () => {
      try {
        const res = await softDeletePropertyAction(target.id);
        if (!res.ok) {
          throw new Error(res.error ?? "Intenta nuevamente.");
        }

        toast.success("Propiedad archivada", target.title);
        router.refresh();
      } catch (error) {
        setOptimisticDeletedIds((prev) => {
          const next = { ...prev };
          delete next[target.id];
          return next;
        });
        toast.error(
          "No se pudo archivar la propiedad",
          error instanceof Error ? error.message : "Intenta nuevamente."
        );
      }
    });
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      {/* Cabecera editorial Gest v2 */}
      <PageHeader
        kicker={`Cartera inmobiliaria · ${organizationName}`}
        title="Mis propiedades"
        subtitle="Administra tu inventario, galería de fotos, responsables y movimientos en un solo lugar."
        actions={
          <>
            {canUseAi ? (
              <Button
                variant="ai"
                onClick={() =>
                  openGestAiCopilot(
                    "Quiero gestionar propiedades de mi cartera: "
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gestionar propiedades con Gest AI
              </Button>
            ) : null}

            {canWrite ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingProperty(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Nueva propiedad
              </Button>
            ) : null}
          </>
        }
      />

      {/* Chips horizontales desplazables de categorías en móvil/tablet (<xl) */}
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 xl:hidden">
        {CATEGORIES.map((cat) => {
          const active = categoryFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]",
                active
                  ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )}
            >
              <span>{cat.label}</span>
              <span
                className={cn(
                  "font-mono text-[11px] tabular-nums",
                  active
                    ? "text-white/85 dark:text-[#090A0A]/80"
                    : "text-[var(--text-muted)]"
                )}
              >
                {categoryCounts[cat.id]}
              </span>
            </button>
          );
        })}

        {hasActiveFilters ? (
          <button
            type="button"
            onClick={clearAllFilters}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/18 dark:text-emerald-300"
          >
            <RotateCcw className="h-3 w-3" />
            Limpiar filtros
          </button>
        ) : null}
      </div>

      {/* Layout amplio de 2 zonas (Sub-barra categorías + Grilla a ancho completo) */}
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        {/* Sub-barra lateral de categorías (Desktop xl+) */}
        <aside className="hidden xl:sticky xl:top-6 xl:block xl:w-[224px] xl:shrink-0">
          <SurfaceCard padding="sm" className="space-y-3">
            <div className="flex items-center justify-between px-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Categorías
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  title="Limpiar filtros"
                  className="text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Limpiar
                </button>
              ) : null}
            </div>

            <nav aria-label="Categorías de propiedades" className="space-y-1">
              {CATEGORIES.map((cat) => {
                const active = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.98]",
                      active
                        ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <span className="truncate">{cat.label}</span>
                    <span
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        active
                          ? "text-white/90 dark:text-[#090A0A]/80"
                          : "text-[var(--text-muted)]"
                      )}
                    >
                      {categoryCounts[cat.id]}
                    </span>
                  </button>
                );
              })}
            </nav>
          </SurfaceCard>
        </aside>

        {/* Área principal amplia: Buscador + Filtros + Grilla de 2 a 3 columnas */}
        <section className="min-w-0 flex-1 space-y-4">
          <SurfaceCard padding="sm" className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por dirección, barrio, título, código, propietario o inquilino..."
                className="h-10 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-10 pr-12 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/60 focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Borrar búsqueda"
                  className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] sm:inline-block">
                  /
                </kbd>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] sm:inline-flex">
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </span>

              {/* Filtro moneda */}
              <div className="inline-flex rounded-full bg-[var(--bg-inset)] p-0.5 ring-1 ring-inset ring-[var(--border-subtle)]">
                {(["all", "USD", "ARS"] as const).map((curr) => {
                  const active = currencyFilter === curr;
                  return (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setCurrencyFilter(curr)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all duration-150",
                        curr !== "all" && "font-mono",
                        active
                          ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {curr === "all" ? "Todas" : curr}
                    </button>
                  );
                })}
              </div>

              {/* Filtro tipo de inmueble */}
              <select
                aria-label="Filtrar por tipo de inmueble"
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as "all" | PropertyTypeValue)
                }
                className="h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="all">Todos los tipos</option>
                {(
                  Object.entries(PROPERTY_TYPE_LABELS) as Array<
                    [PropertyTypeValue, string]
                  >
                ).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>

              {/* Filtro agente */}
              <select
                aria-label="Filtrar por responsable"
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                className="h-8 max-w-[180px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="all">Todos los agentes</option>
                <option value="unassigned">Sin asignar (broker)</option>
                {formOptions.agents.map((agent) => (
                  <option key={agent.userId} value={agent.userId}>
                    {agent.fullName}
                  </option>
                ))}
              </select>

              {/* Ordenamiento */}
              <select
                aria-label="Ordenar propiedades"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="newest">Más recientes</option>
                <option value="price_asc">Menor precio</option>
                <option value="price_desc">Mayor precio</option>
              </select>

              <div className="ml-auto flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {filteredProperties.length} de {visibleProperties.length}
                </span>

                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/18 dark:text-emerald-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Limpiar filtros
                  </button>
                ) : null}
              </div>
            </div>
          </SurfaceCard>

          {/* Grilla amplia de tarjetas accionables */}
          {filteredProperties.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" />}
              title={
                hasActiveFilters
                  ? "No encontramos propiedades con esos filtros"
                  : "Tu cartera todavía está vacía"
              }
              description={
                hasActiveFilters
                  ? "Prueba limpiando los filtros o buscando por otro barrio o dirección."
                  : canWrite
                    ? "Carga tu primera propiedad con el asistente de 3 pasos o usando Gest AI."
                    : "Cuando se carguen propiedades en tu inmobiliaria aparecerán aquí."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={clearAllFilters}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Limpiar filtros
                  </Button>
                ) : canWrite ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setEditingProperty(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nueva propiedad
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {filteredProperties.map((property) => {
                const areaShort = formatAreaShort(
                  property.totalArea,
                  property.areaUnit
                );
                const quickPhone =
                  property.activeLease?.tenantPhone ?? property.ownerPhone;
                const quickWaHref = sanitizeWhatsAppHref(quickPhone);
                const locationLine = [property.addressLine, property.neighborhood]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <article
                    key={property.id}
                    onClick={() => handleOpenProperty(property.id, "summary")}
                    className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(12,15,14,0.03)] transition-all duration-150 hover:border-[var(--border-strong)] dark:shadow-none"
                  >
                    {/* Portada uniforme con SafeImage */}
                    <div className="relative h-44 w-full overflow-hidden bg-[var(--bg-inset)]">
                      <SafeImage
                        src={property.coverSignedUrl}
                        alt={property.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        fallback={
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
                            <Building2 className="h-7 w-7 opacity-60" />
                            <span className="text-[11px]">Sin fotos aún</span>
                          </div>
                        }
                      />

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />

                      <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#090A0A]/80 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-sm">
                          {PROPERTY_CATEGORY_LABELS[property.category]}
                        </span>
                        {property.status !== "available" &&
                        property.status !== "rented" &&
                        property.status !== "purchased" ? (
                          <span className="rounded-full bg-[#090A0A]/75 px-2 py-0.5 text-[10px] font-medium text-zinc-200 backdrop-blur-sm">
                            {PROPERTY_STATUS_LABELS[property.status]}
                          </span>
                        ) : null}
                      </div>

                      {property.imageCount > 0 ? (
                        <span className="absolute bottom-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-[#090A0A]/75 px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-white backdrop-blur-sm">
                          <Camera className="h-2.5 w-2.5 text-emerald-300" />
                          1/{property.imageCount}
                        </span>
                      ) : null}

                      {property.code ? (
                        <span className="absolute right-3 top-3 rounded-full bg-[#090A0A]/70 px-2 py-0.5 font-mono text-[10px] text-zinc-200 backdrop-blur-sm">
                          {property.code}
                        </span>
                      ) : null}
                    </div>

                    {/* Cuerpo de tarjeta */}
                    <div className="flex min-w-0 flex-1 flex-col p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="truncate font-medium">
                          {PROPERTY_TYPE_LABELS[property.propertyType]} ·{" "}
                          {PROPERTY_STATUS_LABELS[property.status]}
                        </span>
                      </div>

                      <h3 className="mt-1 line-clamp-1 text-sm font-semibold tracking-tight text-[var(--text-primary)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                        {property.title}
                      </h3>

                      {locationLine ? (
                        <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-[var(--text-secondary)]">
                          <MapPin className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate">{locationLine}</span>
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                          {property.price !== null
                            ? formatMoney(property.price, property.currency)
                            : "Consultar"}
                          {property.price !== null &&
                          property.operationType === "rent" ? (
                            <span className="ml-0.5 font-sans text-[11px] font-normal text-[var(--text-muted)]">
                              /mes
                            </span>
                          ) : null}
                        </span>
                      </div>

                      {property.rooms || property.bathrooms || areaShort ? (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                          {property.rooms ? (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <BedDouble className="h-3 w-3 text-[var(--text-muted)]" />
                              {property.rooms} amb
                            </span>
                          ) : null}
                          {property.bathrooms ? (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Bath className="h-3 w-3 text-[var(--text-muted)]" />
                              {property.bathrooms}{" "}
                              {property.bathrooms === 1 ? "baño" : "baños"}
                            </span>
                          ) : null}
                          {areaShort ? (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Ruler className="h-3 w-3 text-[var(--text-muted)]" />
                              {areaShort}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-3 rounded-xl bg-[var(--bg-inset)] px-2.5 py-2 text-[11px] ring-1 ring-inset ring-[var(--border-subtle)]">
                        {property.activeLease ? (
                          <span className="block truncate text-[var(--text-secondary)]">
                            Inquilino:{" "}
                            <strong className="font-semibold text-[var(--text-primary)]">
                              {property.activeLease.tenantName}
                            </strong>
                          </span>
                        ) : property.ownerName ? (
                          <span className="block truncate text-[var(--text-secondary)]">
                            Propietario:{" "}
                            <strong className="font-semibold text-[var(--text-primary)]">
                              {property.ownerName}
                            </strong>
                          </span>
                        ) : (
                          <span className="block truncate text-[var(--text-muted)]">
                            {property.assignedAgentName
                              ? `Responsable: ${property.assignedAgentName}`
                              : "Sin propietario vinculado"}
                          </span>
                        )}
                      </div>

                      {/* Botones rápidos en 1 clic */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-3"
                      >
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenProperty(property.id, "summary")
                            }
                            className="inline-flex h-7 items-center rounded-full bg-emerald-500/12 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all duration-150 hover:bg-emerald-500/20 active:scale-[0.96] dark:bg-emerald-400/12 dark:text-emerald-300"
                          >
                            Gestionar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenProperty(property.id, "finance")
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.96]"
                          >
                            <History className="h-3 w-3" />
                            Historial
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          {sanitizeTelHref(quickPhone) ? (
                            <a
                              href={sanitizeTelHref(quickPhone)!}
                              title="Llamar por teléfono"
                              aria-label="Llamar por teléfono"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:border-emerald-500/40 hover:text-emerald-600 active:scale-[0.94] dark:hover:text-emerald-400"
                            >
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                          ) : null}

                          {quickWaHref ? (
                            <a
                              href={quickWaHref}
                              target="_blank"
                              rel="noreferrer"
                              title="Escribir por WhatsApp"
                              aria-label="Escribir por WhatsApp"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:border-emerald-500/40 hover:text-emerald-600 active:scale-[0.94] dark:hover:text-emerald-400"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          ) : null}

                          <button
                            type="button"
                            title="Ver finanzas y pagos"
                            aria-label="Ver finanzas y pagos"
                            onClick={() =>
                              handleOpenProperty(property.id, "finance")
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:border-emerald-500/40 hover:text-emerald-600 active:scale-[0.94] dark:hover:text-emerald-400"
                          >
                            <DollarSign className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            title="Copiar ficha para WhatsApp"
                            aria-label="Copiar ficha para WhatsApp"
                            onClick={() =>
                              void handleCopyCommercialPitch(property)
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] transition-all duration-150 hover:border-emerald-500/40 hover:text-emerald-600 active:scale-[0.94] dark:hover:text-emerald-400"
                          >
                            {copiedId === property.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Ventana modal dedicada de detalle (Resumen / Galería / Finanzas) */}
      {selectedProperty ? (
        <PropertyDetailModal
          key={`${selectedProperty.id}-${detailModalTab}`}
          property={selectedProperty}
          open={Boolean(selectedProperty)}
          initialTab={detailModalTab}
          preventClose={Boolean(
            deleteTarget || deleteMediaTarget || lightboxIndex !== null
          )}
          onClose={() => {
            if (
              !deleteTarget &&
              !deleteMediaTarget &&
              lightboxIndex === null
            ) {
              setSelectedPropertyId(null);
            }
          }}
          formOptions={formOptions}
          canWrite={canWrite}
          organizationTimezone={organizationTimezone}
          detailData={activeDetail}
          detailError={activeDetailError}
          loadingDetail={loadingDetailId === selectedProperty.id}
          uploadProgress={uploadProgress}
          copied={copiedId === selectedProperty.id}
          onCopyPitch={(p) => void handleCopyCommercialPitch(p)}
          onQuickStatusChange={handleQuickStatusChange}
          onQuickAgentChange={handleQuickAgentChange}
          onUploadFiles={(files) => void uploadFiles(files)}
          onOpenLightbox={setLightboxIndex}
          onSetCover={handleSetCover}
          onRequestDeleteMedia={setDeleteMediaTarget}
          onEdit={(propToEdit) => {
            setSelectedPropertyId(null);
            setEditingProperty(propToEdit);
            setFormOpen(true);
          }}
          onRequestArchive={setDeleteTarget}
        />
      ) : null}

      {/* Asistente guiado de 3 pasos con fotos integradas */}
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
          canUseAi={canUseAi}
          onSaved={(savedId) => {
            if (savedId) {
              setOptimisticPatches((prev) => {
                if (!prev[savedId]) return prev;
                const next = { ...prev };
                delete next[savedId];
                return next;
              });
              void fetchPropertyDetail(savedId);
            }
          }}
        />
      ) : null}

      {/* Confirmación de borrado lógico de propiedad */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmSoftDeleteProperty}
        title="¿Archivar esta propiedad?"
        description={
          deleteTarget
            ? `“${deleteTarget.title}” dejará de mostrarse en tu cartera activa. Los contratos y pagos históricos se conservarán sin cambios.`
            : ""
        }
        confirmLabel="Sí, archivar"
        cancelLabel="Cancelar"
        variant="danger"
      />

      {/* Confirmación individual de borrado de archivo/foto */}
      <ConfirmDialog
        open={Boolean(deleteMediaTarget)}
        onClose={() => setDeleteMediaTarget(null)}
        onConfirm={confirmDeleteMedia}
        title="¿Eliminar este archivo?"
        description="Se quitará de forma permanente de la galería de esta propiedad."
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        variant="danger"
      />

      {/* Lightbox ampliado con navegación por botones y ← / → (Esc cierra solo el lightbox) */}
      {selectedProperty ? (
        <PropertyLightbox
          images={galleryImages}
          activeIndex={lightboxIndex}
          propertyTitle={selectedProperty.title}
          canWrite={canWrite}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
          onSetCover={canWrite ? handleSetCover : undefined}
        />
      ) : null}
    </div>
  );
}
