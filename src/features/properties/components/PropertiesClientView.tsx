"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Bath,
  BedDouble,
  Building2,
  Camera,
  Check,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  History,
  ImagePlus,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Ruler,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  User,
  Wallet,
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
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  InsetTile,
  PageHeader,
  SafeImage,
  SurfaceCard,
  useToast,
  type BadgeVariant,
} from "@/shared/ui";
import {
  deletePropertyMediaAction,
  getPropertyDetailAction,
  quickUpdatePropertyAction,
  setPropertyCoverAction,
  softDeletePropertyAction,
  uploadPropertyMediaAction,
} from "../actions";
import {
  derivePropertyCategory,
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
  type PropertyTypeValue,
} from "../domain";
import { formatPropertyCommercialShareText } from "../intake";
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
}

type PanelTab = "summary" | "gallery" | "finance";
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
}: PropertiesClientViewProps) {
  const router = useRouter();
  const toast = useToast();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Filtros y orden (RF-01 & RF-02)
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

  // Estado optimista 0ms (RNF)
  const [optimisticPatches, setOptimisticPatches] = useState<
    Record<string, OptimisticPropertyPatch>
  >({});
  const [optimisticDeletedIds, setOptimisticDeletedIds] = useState<
    Record<string, true>
  >({});

  // Selección y panel lateral de 3 pestañas (RF-04)
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    properties[0]?.id ?? null
  );
  const [panelTab, setPanelTab] = useState<PanelTab>("summary");
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  // Detalle bajo demanda (galería, contrato, pagos y actividad)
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

  // Carga múltiple de archivos (drag & drop + selector)
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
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

  // Contadores en vivo por categoría (RF-01)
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

  // Filtrado y ordenamiento en tiempo real (RF-02)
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
  const isLoadingActiveDetail =
    Boolean(selectedProperty) && loadingDetailId === selectedProperty?.id;

  const galleryImages = useMemo(
    () =>
      (activeDetail?.media ?? []).filter((item) => item.mediaType === "image"),
    [activeDetail]
  );
  const galleryDocuments = useMemo(
    () =>
      (activeDetail?.media ?? []).filter((item) => item.mediaType !== "image"),
    [activeDetail]
  );

  const fetchPropertyDetail = useCallback(async (propertyId: string) => {
    setLoadingDetailId(propertyId);
    setDetailErrorState((prev) =>
      prev?.propertyId === propertyId ? null : prev
    );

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
  }, []);

  // Carga automática del detalle cuando cambia la propiedad seleccionada (sin setState síncrono)
  useEffect(() => {
    if (!selectedPropertyId) return;
    if (detailCache[selectedPropertyId]) return;

    let cancelled = false;
    const propertyId = selectedPropertyId;

    void getPropertyDetailAction(propertyId).then((result) => {
      if (cancelled) return;
      if (!result.ok || !result.data) {
        setDetailErrorState({
          propertyId,
          message: result.error ?? "No se pudo cargar la información.",
        });
        return;
      }
      const payload = result.data;
      setDetailCache((prev) => ({ ...prev, [propertyId]: payload }));
    });

    return () => {
      cancelled = true;
    };
  }, [selectedPropertyId, detailCache]);

  // Atajos de teclado (RNF): `/` enfoca buscador; `Esc` cierra en orden Lightbox -> Modal -> Panel lateral
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const hasOpenOverlay =
        lightboxIndex !== null ||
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
        return;
      }

      if (event.key === "Escape" && !hasOpenOverlay) {
        if (mobilePanelOpen) {
          event.preventDefault();
          setMobilePanelOpen(false);
          return;
        }
        if (selectedPropertyId !== null) {
          event.preventDefault();
          setSelectedPropertyId(null);
        }
      }
    }

    // Fase de captura para priorizar el buscador local de Propiedades frente al atajo global.
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    lightboxIndex,
    formOpen,
    deleteTarget,
    deleteMediaTarget,
    mobilePanelOpen,
    selectedPropertyId,
  ]);

  function clearAllFilters() {
    setCategoryFilter("all");
    setSearch("");
    setCurrencyFilter("all");
    setTypeFilter("all");
    setAgentFilter("all");
    setSortBy("newest");
  }

  function handleSelectProperty(
    propertyId: string,
    targetTab?: PanelTab,
    openSheetOnMobile = true
  ) {
    setSelectedPropertyId(propertyId);
    if (targetTab) {
      setPanelTab(targetTab);
    }
    if (openSheetOnMobile) {
      setMobilePanelOpen(true);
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
      const res = await quickUpdatePropertyAction({
        propertyId: property.id,
        status: nextStatus,
      });

      if (!res.ok) {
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
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success(
        "Estado actualizado",
        `${property.title} ahora figura como ${PROPERTY_STATUS_LABELS[nextStatus]}.`
      );
      void fetchPropertyDetail(property.id);
      router.refresh();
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
      const res = await quickUpdatePropertyAction({
        propertyId: property.id,
        assignedAgentId: normalizedAgentId,
      });

      if (!res.ok) {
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
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success(
        "Responsable actualizado",
        agentName
          ? `Asignada a ${agentName}.`
          : "Quedó sin agente asignado (gestión del broker)."
      );
      void fetchPropertyDetail(property.id);
      router.refresh();
    });
  }

  // Carga múltiple de fotos y PDFs (drag & drop + selector)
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

        const formData = new FormData();
        formData.append("propertyId", propertyId);
        formData.append("file", file);

        const res = await uploadPropertyMediaAction(formData);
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
    } finally {
      setUploadProgress(null);
    }
  }

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (files && files.length > 0) {
      void uploadFiles(files);
    }
    event.target.value = "";
  }

  function handleDropFiles(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingFiles(false);
    if (!canWrite || uploadProgress) return;
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void uploadFiles(event.dataTransfer.files);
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

    // 0ms en galería y en tarjeta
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
      const res = await setPropertyCoverAction({ propertyId, mediaId });
      if (!res.ok) {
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
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success("Portada actualizada");
      void fetchPropertyDetail(propertyId);
      router.refresh();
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
      const res = await deletePropertyMediaAction({
        propertyId,
        mediaId: target.id,
      });

      if (!res.ok) {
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
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success("Archivo eliminado");
      void fetchPropertyDetail(propertyId);
      router.refresh();
    });
  }

  // Borrado lógico de propiedad (0ms Optimistic + rollback + Toast)
  function confirmSoftDeleteProperty() {
    if (!canWrite || !deleteTarget) return;

    const target = deleteTarget;
    const prevSelectedId = selectedPropertyId;

    // 0ms: cerramos diálogo y ocultamos propiedad al instante
    setDeleteTarget(null);
    setMobilePanelOpen(false);
    setOptimisticDeletedIds((prev) => ({ ...prev, [target.id]: true }));

    const nextAvailable = filteredProperties.find((p) => p.id !== target.id);
    setSelectedPropertyId(nextAvailable?.id ?? null);

    startMutationTransition(async () => {
      const res = await softDeletePropertyAction(target.id);
      if (!res.ok) {
        setOptimisticDeletedIds((prev) => {
          const next = { ...prev };
          delete next[target.id];
          return next;
        });
        setSelectedPropertyId(prevSelectedId);
        toast.error(
          "No se pudo archivar la propiedad",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success("Propiedad archivada", target.title);
      router.refresh();
    });
  }

  // Contenido reutilizable del panel de gestión de 3 pestañas (Desktop sticky + Mobile sheet)
  function renderManagementPanel(property: PropertyListItem, isSheet: boolean) {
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

    const tabs: Array<{ id: PanelTab; label: string; count?: number }> = [
      { id: "summary", label: "Resumen" },
      {
        id: "gallery",
        label: "Galería",
        count: activeDetail?.media.length ?? property.mediaCount,
      },
      { id: "finance", label: "Finanzas" },
    ];

    return (
      <div className="flex h-full flex-col">
        {/* Cabecera del panel */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0 flex-1">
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

            <h2 className="mt-2 break-words text-base font-semibold tracking-tight text-[var(--text-primary)]">
              {property.title}
            </h2>

            {property.addressLine || property.neighborhood || property.city ? (
              <p className="mt-0.5 flex items-center gap-1 break-words text-xs text-[var(--text-secondary)]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span>
                  {[property.addressLine, property.neighborhood, property.city]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              title="Copiar ficha para WhatsApp"
              aria-label="Copiar ficha para WhatsApp"
              onClick={() => void handleCopyCommercialPitch(property)}
            >
              {copiedId === property.id ? (
                <Check className="h-4 w-4 text-emerald-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>

            {canWrite ? (
              <Button
                variant="ghost"
                size="icon"
                title="Editar ficha"
                aria-label="Editar ficha"
                onClick={() => {
                  setEditingProperty(property);
                  setFormOpen(true);
                }}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="icon"
              title="Cerrar panel (Esc)"
              aria-label="Cerrar panel"
              onClick={() => {
                if (isSheet) {
                  setMobilePanelOpen(false);
                } else {
                  setSelectedPropertyId(null);
                }
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Selector de 3 pestañas */}
        <div
          role="tablist"
          aria-label="Secciones de la propiedad"
          className="grid shrink-0 grid-cols-3 gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-1.5"
        >
          {tabs.map((tab) => {
            const active = panelTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPanelTab(tab.id)}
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

        {/* Contenido scrollable de la pestaña activa */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {/* PESTAÑA 1: RESUMEN Y GESTIÓN */}
          {panelTab === "summary" ? (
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

                <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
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
                          property.bedrooms
                            ? `${property.bedrooms} dorm`
                            : null,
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
              <div className="space-y-3">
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
                              handleQuickStatusChange(property, statusOption)
                            }
                            className={cn(
                              "rounded-full border px-3 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-[0.96]",
                              active
                                ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
                    htmlFor={`quick-agent-${property.id}`}
                    className="block text-xs font-semibold text-[var(--text-primary)]"
                  >
                    Quién atiende esta propiedad
                  </label>
                  {canWrite ? (
                    <select
                      id={`quick-agent-${property.id}`}
                      value={property.assignedAgentId ?? ""}
                      onChange={(e) =>
                        handleQuickAgentChange(property, e.target.value)
                      }
                      className="h-10 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors focus:border-emerald-500/60 focus:outline-none"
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
              </div>

              {/* Propietario */}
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`tel:${property.ownerPhone}`}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-[0.97]"
                        >
                          <Phone className="h-3 w-3 text-emerald-500" />
                          Llamar
                        </a>
                        {ownerWaHref ? (
                          <a
                            href={ownerWaHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-[0.97] dark:border-emerald-400/25 dark:text-emerald-300"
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

              {/* Inquilino activo */}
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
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
                        <div className="flex items-center gap-1.5">
                          <a
                            href={`tel:${property.activeLease.tenantPhone}`}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-[0.97]"
                          >
                            <Phone className="h-3 w-3 text-emerald-500" />
                            Llamar
                          </a>
                          {tenantWaHref ? (
                            <a
                              href={tenantWaHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-[0.97] dark:border-emerald-400/25 dark:text-emerald-300"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    No tiene un contrato de alquiler vigente vinculado.
                  </p>
                )}
              </InsetTile>

              {/* Acciones del panel */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopyCommercialPitch(property)}
                >
                  {copiedId === property.id ? (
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
                      onClick={() => {
                        setEditingProperty(property);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteTarget(property)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Archivar
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* PESTAÑA 2: GALERÍA Y ARCHIVOS */}
          {panelTab === "gallery" ? (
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
                        Subiendo archivo {uploadProgress.current} de{" "}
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
                        JPG, PNG, WEBP o PDF · Puedes elegir varios a la vez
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

              {isLoadingActiveDetail && !activeDetail ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                  Cargando galería...
                </div>
              ) : activeDetailError && !activeDetail ? (
                <InlineAlert variant="error" message={activeDetailError} />
              ) : (
                <>
                  {/* Fotos */}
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
                      <div className="grid grid-cols-2 gap-2.5">
                        {galleryImages.map((img, index) => (
                          <div
                            key={img.id}
                            className="group overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)]"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxIndex(index)}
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
                                  onClick={() => handleSetCover(img.id)}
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
                                  onClick={() => setDeleteMediaTarget(img)}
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

                  {/* Documentos PDF */}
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
                              href={doc.signedUrl ?? "#"}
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
                                onClick={() => setDeleteMediaTarget(doc)}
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
          {panelTab === "finance" ? (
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

                {isLoadingActiveDetail && !activeDetail ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                    Cargando movimientos...
                  </div>
                ) : activeDetail && activeDetail.payments.length > 0 ? (
                  <div className="space-y-1.5">
                    {activeDetail.payments.map((payment) => (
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

              {/* Actividad reciente (audit_logs reales) */}
              <div className="space-y-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Clock className="h-3.5 w-3.5 text-emerald-500" />
                  Actividad reciente
                </span>

                {activeDetail && activeDetail.auditLogs.length > 0 ? (
                  <div className="space-y-1.5">
                    {activeDetail.auditLogs.map((log) => (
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
        </div>
      </div>
    );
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
                    "Quiero cargar una nueva propiedad en mi cartera: "
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Alta con Gest AI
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

      {/* Layout 3 zonas en escritorio (Sub-barra categorías + Listado + Panel lateral) */}
      <div className="grid items-start gap-5 xl:grid-cols-12">
        {/* RF-01: Sub-barra lateral de categorías (Desktop xl+) */}
        <aside className="hidden xl:sticky xl:top-6 xl:col-span-2 xl:block">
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

        {/* Columna central: Buscador + Filtros + Grilla de tarjetas */}
        <section
          className={cn(
            "min-w-0 space-y-4",
            selectedProperty ? "xl:col-span-6" : "xl:col-span-10"
          )}
        >
          {/* RF-02: Buscador instantáneo + filtros operativos */}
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
                className="h-8 max-w-[170px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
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

          {/* RF-03: Grilla de tarjetas accionables */}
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
                  <Button variant="secondary" size="sm" onClick={clearAllFilters}>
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
            <div
              className={cn(
                "grid gap-4",
                selectedProperty
                  ? "sm:grid-cols-2"
                  : "sm:grid-cols-2 lg:grid-cols-3"
              )}
            >
              {filteredProperties.map((property) => {
                const isSelected = selectedProperty?.id === property.id;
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
                    onClick={() => handleSelectProperty(property.id, "summary")}
                    className={cn(
                      "group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-3xl border bg-[var(--bg-surface)] transition-all duration-150",
                      isSelected
                        ? "border-emerald-500/65 ring-2 ring-emerald-500/18 dark:border-emerald-400/60 dark:ring-emerald-400/18"
                        : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                    )}
                  >
                    {/* Portada uniforme con SafeImage */}
                    <div className="relative h-40 w-full overflow-hidden bg-[var(--bg-inset)]">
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

                      {/* Gradiente inferior sutil para contraste */}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />

                      {/* Badges superiores */}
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

                      {/* Contador de fotos (ej. 1/6) */}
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

                      <h3 className="mt-1 line-clamp-1 text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                        {property.title}
                      </h3>

                      {locationLine ? (
                        <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-[var(--text-secondary)]">
                          <MapPin className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate">{locationLine}</span>
                        </p>
                      ) : null}

                      {/* Precio + Specs compactas */}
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

                      {property.rooms ||
                      property.bathrooms ||
                      areaShort ? (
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

                      {/* Inquilino activo o Propietario */}
                      <div className="mt-3 rounded-xl bg-[var(--bg-inset)] px-2.5 py-2 text-[11px] ring-1 ring-inset ring-[var(--border-subtle)]">
                        {property.activeLease ? (
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <span className="truncate text-[var(--text-secondary)]">
                              Inquilino:{" "}
                              <strong className="font-semibold text-[var(--text-primary)]">
                                {property.activeLease.tenantName}
                              </strong>
                            </span>
                          </div>
                        ) : property.ownerName ? (
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <span className="truncate text-[var(--text-secondary)]">
                              Propietario:{" "}
                              <strong className="font-semibold text-[var(--text-primary)]">
                                {property.ownerName}
                              </strong>
                            </span>
                          </div>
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
                        className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-3"
                      >
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectProperty(property.id, "summary")
                            }
                            className="inline-flex h-7 items-center rounded-full bg-emerald-500/12 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all duration-150 hover:bg-emerald-500/20 active:scale-[0.96] dark:bg-emerald-400/12 dark:text-emerald-300"
                          >
                            Gestionar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectProperty(property.id, "finance")
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.96]"
                          >
                            <History className="h-3 w-3" />
                            Historial
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          {quickPhone ? (
                            <a
                              href={`tel:${quickPhone}`}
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
                              handleSelectProperty(property.id, "finance")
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

        {/* RF-04: Panel de gestión lateral sticky en escritorio (xl+) */}
        {selectedProperty ? (
          <aside className="hidden xl:sticky xl:top-6 xl:col-span-4 xl:block">
            <SurfaceCard
              padding="none"
              className="flex max-h-[calc(100dvh-3rem)] flex-col overflow-hidden"
            >
              {renderManagementPanel(selectedProperty, false)}
            </SurfaceCard>
          </aside>
        ) : null}
      </div>

      {/* Sheet lateral/inferior para móvil y tablet (<xl) sin perder filtros ni scroll */}
      {mobilePanelOpen && selectedProperty ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Gestión de ${selectedProperty.title}`}
          className="fixed inset-0 z-40 flex items-end justify-end xl:hidden"
        >
          <div
            onClick={() => setMobilePanelOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="animate-gest-fade-up relative z-10 flex h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-full sm:rounded-l-3xl sm:rounded-tr-none">
            {renderManagementPanel(selectedProperty, true)}
          </div>
        </div>
      ) : null}

      {/* Asistente guiado de 3 pasos (RF-05) */}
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
              setSelectedPropertyId(savedId);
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
