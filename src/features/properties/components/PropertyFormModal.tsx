"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Home,
  ImagePlus,
  Landmark,
  Map as MapIcon,
  Minus,
  Plus,
  Sparkles,
  Star,
  Store,
  UploadCloud,
  X,
} from "lucide-react";
import type {
  AreaUnit,
  Currency,
  PropertyOperationType,
  PropertyStatus,
  Region,
} from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatMoney } from "@/shared/lib/format";
import { Button, InlineAlert, InsetTile, Modal, useToast } from "@/shared/ui";
import { createPropertyAction, updatePropertyAction } from "../actions";
import { uploadPropertyFileWithOptimization } from "../client-upload";
import {
  formatAreaUnitLabel,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  VALID_STATUSES_BY_OPERATION,
  type PropertyFormOptions,
  type PropertyListItem,
  type PropertyOperationIntent,
  type PropertyTypeValue,
} from "../domain";
import {
  buildSuggestedPropertyTitle,
  formatLocalizedMoneyInput,
  normalizePropertyIntakeToPayload,
  parseLocalizedAreaInput,
  parseLocalizedMoneyInput,
} from "../intake";

interface PropertyFormModalProps {
  open: boolean;
  onClose: () => void;
  editingProperty: PropertyListItem | null;
  options: PropertyFormOptions;
  defaultRegion: Region;
  defaultCurrency: Currency;
  canUseAi: boolean;
  onSaved?: (propertyId?: string) => void;
}

type WizardStep = 1 | 2 | 3;

interface QueuedPhoto {
  id: string;
  file: File;
  previewUrl: string;
  isCover: boolean;
}

const STEPS: Array<{ id: WizardStep; shortTitle: string; heading: string }> = [
  {
    id: 1,
    shortTitle: "Ubicación y tipo",
    heading: "¿Qué propiedad es y dónde está?",
  },
  {
    id: 2,
    shortTitle: "Precio y comodidades",
    heading: "Precio y comodidades",
  },
  {
    id: 3,
    shortTitle: "Fotos y detalles",
    heading: "Fotos, equipo y detalles",
  },
];

const OPERATION_PILLS: Array<{
  id: PropertyOperationIntent;
  label: string;
  hint: string;
}> = [
  { id: "rent", label: "Alquiler", hint: "Renta mensual" },
  { id: "sale", label: "Venta", hint: "En comercialización" },
  { id: "purchased", label: "Comprada", hint: "Adquirida / cartera propia" },
];

const PROPERTY_TYPE_OPTIONS: Array<{
  id: PropertyTypeValue;
  label: string;
  icon: typeof Building2;
}> = [
  { id: "apartment", label: "Departamento", icon: Building2 },
  { id: "house", label: "Casa", icon: Home },
  { id: "ph", label: "PH", icon: Building },
  { id: "commercial", label: "Local", icon: Store },
  { id: "office", label: "Oficina", icon: Briefcase },
  { id: "land", label: "Terreno", icon: MapIcon },
];

const ALLOWED_CREATE_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

let queuedPhotoSeq = 0;

function formatFileSizeShort(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function deriveInitialIntent(
  property: PropertyListItem | null
): PropertyOperationIntent {
  if (!property) return "rent";
  if (property.status === "purchased") return "purchased";
  if (property.operationType === "sale") return "sale";
  return "rent";
}

function CounterStepper({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  disabled?: boolean;
}) {
  const displayValue = value === null ? "—" : String(value);

  function decrement() {
    if (disabled) return;
    if (value === null || value <= 1) {
      onChange(null);
      return;
    }
    onChange(value - 1);
  }

  function increment() {
    if (disabled) return;
    const next = value === null ? 1 : Math.min(99, value + 1);
    onChange(next);
  }

  return (
    <InsetTile padding="sm" className="flex flex-col justify-between gap-2.5">
      <span className="text-xs font-medium text-[var(--text-secondary)]">
        {label}
      </span>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={decrement}
          disabled={disabled || value === null}
          aria-label={`Restar ${label}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-all duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.94] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <span className="min-w-[2.25rem] text-center font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
          {displayValue}
        </span>

        <button
          type="button"
          onClick={increment}
          disabled={disabled || (value !== null && value >= 99)}
          aria-label={`Sumar ${label}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 transition-all duration-150 hover:bg-emerald-500/20 active:scale-[0.94] disabled:cursor-not-allowed disabled:opacity-35 dark:border-emerald-400/30 dark:bg-emerald-400/12 dark:text-emerald-300"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </InsetTile>
  );
}

export function PropertyFormModal({
  open,
  onClose,
  editingProperty,
  options,
  defaultRegion,
  defaultCurrency,
  canUseAi,
  onSaved,
}: PropertyFormModalProps) {
  const router = useRouter();
  const toast = useToast();
  const isEditing = Boolean(editingProperty);

  const [step, setStep] = useState<WizardStep>(1);
  const [showRegionFields, setShowRegionFields] = useState(
    Boolean(editingProperty?.city)
  );

  // Paso 1
  const [operationIntent, setOperationIntent] =
    useState<PropertyOperationIntent>(() => deriveInitialIntent(editingProperty));
  const [propertyType, setPropertyType] = useState<PropertyTypeValue>(
    editingProperty?.propertyType ?? "apartment"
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
  const [title, setTitle] = useState(editingProperty?.title ?? "");

  // Paso 2
  const initialCurrency: Currency =
    editingProperty?.currency ?? defaultCurrency;
  const [currency, setCurrency] = useState<Currency>(initialCurrency);
  const [price, setPrice] = useState(() =>
    formatLocalizedMoneyInput(editingProperty?.price, initialCurrency)
  );
  const [expensesAmount, setExpensesAmount] = useState(() =>
    formatLocalizedMoneyInput(editingProperty?.expensesAmount, initialCurrency)
  );
  const [rooms, setRooms] = useState<number | null>(
    editingProperty?.rooms ?? null
  );
  const [bedrooms, setBedrooms] = useState<number | null>(
    editingProperty?.bedrooms ?? null
  );
  const [bathrooms, setBathrooms] = useState<number | null>(
    editingProperty?.bathrooms ?? null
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

  // Paso 3 (fotos al crear + equipo + detalles)
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const queuedPhotosRef = useRef<QueuedPhoto[]>([]);
  const [isDraggingPhotos, setIsDraggingPhotos] = useState(false);

  const [ownerContactId, setOwnerContactId] = useState(
    editingProperty?.ownerContactId ?? ""
  );
  const [assignedAgentId, setAssignedAgentId] = useState(
    editingProperty?.assignedAgentId ?? ""
  );
  const [status, setStatus] = useState<PropertyStatus>(
    editingProperty?.status ??
      (deriveInitialIntent(editingProperty) === "purchased"
        ? "purchased"
        : "available")
  );
  const [description, setDescription] = useState(
    editingProperty?.description ?? ""
  );
  const [code, setCode] = useState(editingProperty?.code ?? "");

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStageLabel, setSubmitStageLabel] = useState<string | null>(null);

  useEffect(() => {
    queuedPhotosRef.current = queuedPhotos;
  }, [queuedPhotos]);

  useEffect(() => {
    return () => {
      for (const item of queuedPhotosRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  if (!open) return null;

  const operationType: PropertyOperationType =
    operationIntent === "rent" ? "rent" : "sale";
  const allowedStatuses = VALID_STATUSES_BY_OPERATION[operationType];
  const effectiveStatus: PropertyStatus = allowedStatuses.includes(status)
    ? status
    : operationIntent === "purchased"
      ? "purchased"
      : "available";

  const suggestedTitle = buildSuggestedPropertyTitle({
    propertyType,
    operationIntent,
    rooms,
    neighborhood,
    addressLine,
    city,
  });

  const parsedPricePreview = parseLocalizedMoneyInput(price);
  const hasInvalidPriceText =
    price.trim().length > 0 && parsedPricePreview === null;
  const parsedExpensesPreview = parseLocalizedMoneyInput(expensesAmount);
  const hasInvalidExpensesText =
    expensesAmount.trim().length > 0 && parsedExpensesPreview === null;

  const areaUnitLabel = formatAreaUnitLabel(areaUnit);
  const regionDisplay = country === "US" ? "Estados Unidos" : "Argentina";

  function handleSelectOperationIntent(nextIntent: PropertyOperationIntent) {
    setOperationIntent(nextIntent);
    if (nextIntent === "purchased") {
      setStatus("purchased");
      return;
    }
    const nextOp: PropertyOperationType =
      nextIntent === "rent" ? "rent" : "sale";
    const valid = VALID_STATUSES_BY_OPERATION[nextOp];
    if (
      !valid.includes(status) ||
      (nextIntent === "sale" && status === "purchased")
    ) {
      setStatus("available");
    }
  }

  function addPhotosToQueue(filesList: FileList | File[]) {
    const incoming = Array.from(filesList);
    if (incoming.length === 0) return;

    const rejected: string[] = [];
    const nextEntries: QueuedPhoto[] = [];

    for (const file of incoming) {
      if (!ALLOWED_CREATE_IMAGE_MIMES.has(file.type)) {
        rejected.push(`${file.name} (solo JPG, PNG, WEBP o AVIF)`);
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        rejected.push(`${file.name} (supera 15 MB)`);
        continue;
      }
      queuedPhotoSeq += 1;
      nextEntries.push({
        id: `queued-photo-${queuedPhotoSeq}`,
        file,
        previewUrl: URL.createObjectURL(file),
        isCover: false,
      });
    }

    if (rejected.length > 0) {
      toast.error(
        "Algunos archivos no se agregaron",
        rejected.slice(0, 2).join(" · ")
      );
    }

    if (nextEntries.length === 0) return;

    setQueuedPhotos((prev) => {
      const merged = [...prev, ...nextEntries].slice(0, 15);
      if (!merged.some((item) => item.isCover) && merged.length > 0) {
        merged[0] = { ...merged[0], isCover: true };
      }
      return merged;
    });
  }

  function removeQueuedPhoto(photoId: string) {
    setQueuedPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const remaining = prev.filter((p) => p.id !== photoId);
      if (
        target?.isCover &&
        remaining.length > 0 &&
        !remaining.some((p) => p.isCover)
      ) {
        remaining[0] = { ...remaining[0], isCover: true };
      }
      return remaining;
    });
  }

  function markQueuedCover(photoId: string) {
    setQueuedPhotos((prev) =>
      prev.map((p) => ({ ...p, isCover: p.id === photoId }))
    );
  }

  function validateStep(targetStep: WizardStep): string | null {
    if (targetStep === 1) {
      const hasAnyIdentity =
        Boolean(addressLine.trim()) ||
        Boolean(neighborhood.trim()) ||
        Boolean(title.trim());
      if (!hasAnyIdentity) {
        return "Indica al menos la dirección, el barrio o un título para identificar la propiedad.";
      }
      if (title.trim().length > 0 && title.trim().length < 3) {
        return "Si escribes un título personalizado, usa al menos 3 caracteres (o déjalo vacío para usar el sugerido).";
      }
    }

    if (targetStep === 2) {
      if (price.trim() && parseLocalizedMoneyInput(price) === null) {
        return "Revisa el formato del precio (ej. 900.000 o 175.500).";
      }
      if (
        expensesAmount.trim() &&
        parseLocalizedMoneyInput(expensesAmount) === null
      ) {
        return "Revisa el formato de las expensas (ej. 120.000).";
      }
      if (totalArea.trim() && parseLocalizedAreaInput(totalArea) === null) {
        return "La superficie total debe ser un número válido.";
      }
      if (coveredArea.trim() && parseLocalizedAreaInput(coveredArea) === null) {
        return "La superficie cubierta debe ser un número válido.";
      }
    }

    return null;
  }

  function goToStep(nextStep: WizardStep) {
    setError(null);
    if (!isEditing && nextStep > step) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
    }
    setStep(nextStep);
  }

  async function submitProperty() {
    if (isSubmitting) return;
    setError(null);

    const step1Error = validateStep(1);
    if (step1Error) {
      setStep(1);
      setError(step1Error);
      return;
    }

    const step2Error = validateStep(2);
    if (step2Error) {
      setStep(2);
      setError(step2Error);
      return;
    }

    let normalizedPayload;
    try {
      normalizedPayload = normalizePropertyIntakeToPayload(
        {
          title: title.trim() || undefined,
          code: code.trim() || undefined,
          description: description.trim() || undefined,
          propertyType,
          operationIntent,
          status: effectiveStatus,
          ownerContactId: ownerContactId || null,
          assignedAgentId: assignedAgentId || null,
          addressLine: addressLine.trim() || undefined,
          neighborhood: neighborhood.trim() || undefined,
          city: city.trim() || undefined,
          country,
          price: parseLocalizedMoneyInput(price),
          expensesAmount: parseLocalizedMoneyInput(expensesAmount),
          currency,
          rooms,
          bedrooms,
          bathrooms,
          totalArea: parseLocalizedAreaInput(totalArea),
          coveredArea: parseLocalizedAreaInput(coveredArea),
          areaUnit,
        },
        {
          country: defaultRegion,
          currency: defaultCurrency,
        }
      );
    } catch (validationErr) {
      setError(
        validationErr instanceof Error
          ? validationErr.message
          : "Revisa los datos ingresados."
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitStageLabel(editingProperty ? "Guardando..." : "Creando...");

    try {
      const result = editingProperty
        ? await updatePropertyAction({
            ...normalizedPayload,
            propertyId: editingProperty.id,
          })
        : await createPropertyAction(normalizedPayload);

      if (!result.ok) {
        setError(result.error ?? "No se pudo guardar la propiedad.");
        return;
      }

      const savedId =
        !editingProperty && result.data && "id" in result.data
          ? result.data.id
          : editingProperty?.id;

      // Si estamos creando y hay fotos en cola, las subimos en el mismo flujo
      if (!editingProperty && savedId && queuedPhotos.length > 0) {
        const ordered = [
          ...queuedPhotos.filter((p) => p.isCover),
          ...queuedPhotos.filter((p) => !p.isCover),
        ];

        let uploadedCount = 0;
        let failedCount = 0;

        for (let i = 0; i < ordered.length; i += 1) {
          const item = ordered[i];
          setSubmitStageLabel(`Subiendo foto ${i + 1} de ${ordered.length}...`);

          const uploadRes = await uploadPropertyFileWithOptimization({
            propertyId: savedId,
            file: item.file,
            isCover: item.isCover,
          });

          if (uploadRes.ok) {
            uploadedCount += 1;
          } else {
            failedCount += 1;
          }
        }

        if (failedCount > 0) {
          toast.info(
            "Propiedad creada con avisos en fotos",
            uploadedCount > 0
              ? `Se cargaron ${uploadedCount} foto(s) y ${failedCount} falló. Puedes subir el resto desde Galería.`
              : `La propiedad se guardó, pero ${failedCount} foto(s) no se pudieron subir. Reintenta desde Galería.`
          );
        } else {
          toast.success(
            "Propiedad agregada a tu cartera",
            `${normalizedPayload.title} · ${uploadedCount} ${uploadedCount === 1 ? "foto cargada" : "fotos cargadas"}`
          );
        }
      } else {
        toast.success(
          editingProperty
            ? "Propiedad actualizada"
            : "Propiedad agregada a tu cartera",
          normalizedPayload.title
        );
      }

      router.refresh();
      onSaved?.(savedId);
      onClose();
    } catch (unexpectedErr) {
      setError(
        unexpectedErr instanceof Error
          ? unexpectedErr.message
          : "Ocurrió un error al guardar la propiedad."
      );
    } finally {
      setIsSubmitting(false);
      setSubmitStageLabel(null);
    }
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isEditing && step === 1) {
      goToStep(2);
      return;
    }
    if (!isEditing && step === 2) {
      goToStep(3);
      return;
    }
    void submitProperty();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingProperty ? "Editar propiedad" : "Nueva propiedad"}
      subtitle={
        editingProperty
          ? "Navega libremente entre las pestañas para actualizar la ficha."
          : "Completa lo esencial en 3 pasos simples. Puedes editar todo después."
      }
      maxWidth="2xl"
      preventClose={isSubmitting}
    >
      <form onSubmit={handleFormSubmit} className="space-y-5">
        {/* Opción superior discreta para dictársela a Gest AI */}
        {canUseAi && !editingProperty ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3.5 py-2.5 dark:border-emerald-400/20 dark:bg-emerald-400/[0.07]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>¿Preferís dictársela a Gest AI en lenguaje natural?</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                openGestAiCopilot(
                  "Quiero cargar una nueva propiedad en mi cartera: "
                );
              }}
              className="text-xs font-semibold text-emerald-700 transition-colors hover:text-emerald-600 hover:underline dark:text-emerald-300 dark:hover:text-emerald-200"
            >
              Usar Gest AI
            </button>
          </div>
        ) : null}

        {/* Barra de progreso / Pestañas de 3 pasos */}
        <div className="space-y-2.5">
          <div
            role="tablist"
            aria-label="Pasos del formulario de propiedad"
            className="grid grid-cols-3 gap-2"
          >
            {STEPS.map((item) => {
              const isCurrent = step === item.id;
              const isCompleted = !isEditing && step > item.id;
              const isClickable = isEditing || item.id <= step;

              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  disabled={!isClickable || isSubmitting}
                  onClick={() => goToStep(item.id)}
                  className={cn(
                    "group flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150",
                    isCurrent
                      ? "border-emerald-500/50 bg-emerald-500/10 text-[var(--text-primary)] dark:border-emerald-400/45 dark:bg-emerald-400/12"
                      : isCompleted
                        ? "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                        : isEditing
                          ? "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          : "cursor-default border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 text-[var(--text-muted)]"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums transition-colors",
                      isCurrent
                        ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                        : isCompleted
                          ? "bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300"
                          : "bg-[var(--bg-surface)] text-[var(--text-muted)] ring-1 ring-inset ring-[var(--border-subtle)]"
                    )}
                  >
                    {isCompleted ? <Check className="h-3.5 w-3.5" /> : item.id}
                  </span>
                  <span className="min-w-0 truncate text-xs font-semibold">
                    {item.shortTitle}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-track)]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-200 dark:bg-emerald-400"
              style={{ width: `${(step / 3) * 100}%` }}
            />
          </div>
        </div>

        {error ? (
          <InlineAlert
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}

        {/* PASO 1 — ¿Qué propiedad es y dónde está? */}
        {step === 1 ? (
          <div className="animate-gest-fade-up space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Operación
              </p>
              <div className="grid grid-cols-3 gap-2">
                {OPERATION_PILLS.map((pill) => {
                  const active = operationIntent === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleSelectOperationIntent(pill.id)}
                      className={cn(
                        "flex flex-col items-start rounded-2xl border px-3.5 py-2.5 text-left transition-all duration-150 active:scale-[0.98]",
                        active
                          ? "border-emerald-500 bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                      )}
                    >
                      <span className="text-xs font-semibold">{pill.label}</span>
                      <span
                        className={cn(
                          "mt-0.5 text-[10px]",
                          active
                            ? "text-white/85 dark:text-[#090A0A]/75"
                            : "text-[var(--text-muted)]"
                        )}
                      >
                        {pill.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Tipo de inmueble
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {PROPERTY_TYPE_OPTIONS.map((item) => {
                  const Icon = item.icon;
                  const active = propertyType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setPropertyType(item.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all duration-150 active:scale-[0.98]",
                        active
                          ? "border-emerald-500/60 bg-emerald-500/14 text-emerald-700 dark:border-emerald-400/55 dark:bg-emerald-400/14 dark:text-emerald-300"
                          : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
                {propertyType === "other" ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setPropertyType("other")}
                    className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/60 bg-emerald-500/14 px-3.5 py-2.5 text-left text-xs font-semibold text-emerald-700 dark:border-emerald-400/55 dark:bg-emerald-400/14 dark:text-emerald-300"
                  >
                    <Landmark className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {PROPERTY_TYPE_LABELS.other}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="prop-address"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Dirección
                </label>
                <input
                  id="prop-address"
                  type="text"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Ej. Av. del Libertador 4250"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="prop-neighborhood"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Barrio / Zona
                </label>
                <input
                  id="prop-neighborhood"
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Ej. Palermo, Recoleta, Brickell"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setShowRegionFields((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
              >
                {showRegionFields ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {city.trim()
                    ? `${city.trim()}, ${regionDisplay}`
                    : regionDisplay}{" "}
                  · Editar ciudad / país
                </span>
              </button>

              {showRegionFields ? (
                <div className="grid gap-3 rounded-2xl bg-[var(--bg-inset)] p-3.5 ring-1 ring-inset ring-[var(--border-subtle)] sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="prop-city"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Ciudad
                    </label>
                    <input
                      id="prop-city"
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      disabled={isSubmitting}
                      placeholder={country === "US" ? "Miami" : "Buenos Aires"}
                      className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="prop-country"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      País
                    </label>
                    <select
                      id="prop-country"
                      value={country}
                      onChange={(e) => {
                        const nextCountry = e.target.value as Region;
                        setCountry(nextCountry);
                        setAreaUnit(nextCountry === "US" ? "sqft" : "m2");
                      }}
                      disabled={isSubmitting}
                      className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                    >
                      <option value="AR">Argentina</option>
                      <option value="US">Estados Unidos</option>
                    </select>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="prop-title"
                  className="text-xs font-semibold text-[var(--text-primary)]"
                >
                  Título de publicación{" "}
                  <span className="font-normal text-[var(--text-muted)]">
                    (opcional)
                  </span>
                </label>
                {!title.trim() ? (
                  <span className="truncate text-[11px] text-emerald-600 dark:text-emerald-400">
                    Sugerido: {suggestedTitle}
                  </span>
                ) : null}
              </div>
              <input
                id="prop-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isSubmitting}
                placeholder={suggestedTitle}
                className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
          </div>
        ) : null}

        {/* PASO 2 — Precio y Comodidades (con parser LATAM/US + confirmación en vivo) */}
        {step === 2 ? (
          <div className="animate-gest-fade-up space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Valor comercial
                </p>

                <div
                  role="radiogroup"
                  aria-label="Moneda"
                  className="inline-flex rounded-full bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)]"
                >
                  {(["USD", "ARS"] as const).map((curr) => {
                    const active = currency === curr;
                    return (
                      <button
                        key={curr}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isSubmitting}
                        onClick={() => setCurrency(curr)}
                        className={cn(
                          "rounded-full px-3.5 py-1 font-mono text-xs font-semibold transition-all duration-150",
                          active
                            ? "bg-emerald-600 text-white shadow-sm dark:bg-emerald-400 dark:text-[#090A0A]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {curr}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="prop-price"
                    className="block text-xs font-semibold text-[var(--text-primary)]"
                  >
                    Precio{" "}
                    <span className="font-normal text-[var(--text-muted)]">
                      ({operationType === "rent" ? "por mes" : "total"})
                    </span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[var(--text-muted)]">
                      {currency}
                    </span>
                    <input
                      id="prop-price"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      onBlur={() => {
                        const parsed = parseLocalizedMoneyInput(price);
                        if (parsed !== null) {
                          setPrice(formatLocalizedMoneyInput(parsed, currency));
                        }
                      }}
                      disabled={isSubmitting}
                      placeholder={
                        currency === "ARS" ? "900.000" : "185.000"
                      }
                      className={cn(
                        "h-12 w-full rounded-2xl border bg-[var(--bg-inset)] pl-14 pr-4 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none",
                        hasInvalidPriceText
                          ? "border-amber-500/60 focus:border-amber-500"
                          : "border-[var(--border-strong)] focus:border-emerald-500"
                      )}
                    />
                  </div>
                  {parsedPricePreview !== null ? (
                    <p className="font-mono text-[11px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                      Se guardará: {formatMoney(parsedPricePreview, currency)}
                    </p>
                  ) : hasInvalidPriceText ? (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Formato no reconocido. Ejemplo: 900.000 o 175.500
                    </p>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Puedes escribir 900.000, 175.500 o dejar vacío para
                      &ldquo;Consultar&rdquo;.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="prop-expenses"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Expensas{" "}
                    <span className="text-[var(--text-muted)]">(opcional)</span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[var(--text-muted)]">
                      {currency}
                    </span>
                    <input
                      id="prop-expenses"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={expensesAmount}
                      onChange={(e) => setExpensesAmount(e.target.value)}
                      onBlur={() => {
                        const parsed = parseLocalizedMoneyInput(expensesAmount);
                        if (parsed !== null) {
                          setExpensesAmount(
                            formatLocalizedMoneyInput(parsed, currency)
                          );
                        }
                      }}
                      disabled={isSubmitting}
                      placeholder={
                        currency === "ARS" ? "175.500" : "250"
                      }
                      className={cn(
                        "h-12 w-full rounded-2xl border bg-[var(--bg-inset)] pl-14 pr-4 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none",
                        hasInvalidExpensesText
                          ? "border-amber-500/60 focus:border-amber-500"
                          : "border-[var(--border-subtle)] focus:border-emerald-500/60"
                      )}
                    />
                  </div>
                  {parsedExpensesPreview !== null ? (
                    <p className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                      Expensas: {formatMoney(parsedExpensesPreview, currency)}
                    </p>
                  ) : hasInvalidExpensesText ? (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Revisa el monto de expensas (ej. 120.000).
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Steppers táctiles */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Comodidades{" "}
                <span className="font-normal text-[var(--text-muted)]">
                  (opcional)
                </span>
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                <CounterStepper
                  label="Ambientes"
                  value={rooms}
                  onChange={setRooms}
                  disabled={isSubmitting}
                />
                <CounterStepper
                  label="Dormitorios"
                  value={bedrooms}
                  onChange={setBedrooms}
                  disabled={isSubmitting}
                />
                <CounterStepper
                  label="Baños"
                  value={bathrooms}
                  onChange={setBathrooms}
                  disabled={isSubmitting}
                />
              </div>
            </div>

            {/* Superficie con unidad dinámica */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Superficie{" "}
                  <span className="font-normal text-[var(--text-muted)]">
                    (opcional)
                  </span>
                </p>

                <div
                  role="radiogroup"
                  aria-label="Unidad de superficie"
                  className="inline-flex rounded-full bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)]"
                >
                  {(
                    [
                      { id: "m2", label: "m²" },
                      { id: "sqft", label: "sqft" },
                    ] as const
                  ).map((u) => {
                    const active = areaUnit === u.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isSubmitting}
                        onClick={() => setAreaUnit(u.id)}
                        className={cn(
                          "rounded-full px-3 py-1 font-mono text-xs font-semibold transition-all duration-150",
                          active
                            ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {u.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="prop-total-area"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Superficie total ({areaUnitLabel})
                  </label>
                  <input
                    id="prop-total-area"
                    type="text"
                    inputMode="decimal"
                    value={totalArea}
                    onChange={(e) => setTotalArea(e.target.value)}
                    disabled={isSubmitting}
                    placeholder={areaUnit === "sqft" ? "1150" : "85"}
                    className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="prop-covered-area"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Superficie cubierta ({areaUnitLabel})
                  </label>
                  <input
                    id="prop-covered-area"
                    type="text"
                    inputMode="decimal"
                    value={coveredArea}
                    onChange={(e) => setCoveredArea(e.target.value)}
                    disabled={isSubmitting}
                    placeholder={areaUnit === "sqft" ? "980" : "76"}
                    className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* PASO 3 — Fotos (en creación), Equipo, Propietario y Detalles */}
        {step === 3 ? (
          <div className="animate-gest-fade-up space-y-5">
            {/* Subida múltiple de fotos integrada al crear */}
            {!isEditing ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Fotos de la propiedad{" "}
                    <span className="font-normal text-[var(--text-muted)]">
                      (opcional · hasta 15 MB por foto)
                    </span>
                  </p>
                  {queuedPhotos.length > 0 ? (
                    <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                      {queuedPhotos.length}{" "}
                      {queuedPhotos.length === 1 ? "lista" : "listas"}
                    </span>
                  ) : null}
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingPhotos(true);
                  }}
                  onDragLeave={() => setIsDraggingPhotos(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingPhotos(false);
                    if (!isSubmitting && e.dataTransfer.files.length > 0) {
                      addPhotosToQueue(e.dataTransfer.files);
                    }
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-4 text-center transition-all duration-150",
                    isDraggingPhotos
                      ? "border-emerald-500 bg-emerald-500/10"
                      : "border-[var(--border-strong)] bg-[var(--bg-inset)] hover:border-emerald-500/50"
                  )}
                >
                  <UploadCloud className="h-5 w-5 text-emerald-500" />
                  <p className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    Arrastra tus fotos aquí o selecciónalas desde tu dispositivo
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    JPG, PNG, WEBP · Se optimizan automáticamente antes de subir
                  </p>
                  <label className="mt-2.5 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-all duration-150 hover:bg-emerald-500 active:scale-[0.97] dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300">
                    <ImagePlus className="h-3.5 w-3.5" />
                    Elegir fotos
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      disabled={isSubmitting}
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          addPhotosToQueue(e.target.files);
                        }
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {queuedPhotos.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {queuedPhotos.map((photo) => (
                      <div
                        key={photo.id}
                        className="group relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.previewUrl}
                          alt={photo.file.name}
                          className="h-24 w-full object-cover"
                        />

                        {photo.isCover ? (
                          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-[#090A0A]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            Portada
                          </span>
                        ) : null}

                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => removeQueuedPhoto(photo.id)}
                          aria-label={`Quitar ${photo.file.name}`}
                          className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-red-600"
                        >
                          <X className="h-3 w-3" />
                        </button>

                        <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[10px]">
                          <button
                            type="button"
                            disabled={isSubmitting || photo.isCover}
                            onClick={() => markQueuedCover(photo.id)}
                            className={cn(
                              "inline-flex items-center gap-1 font-semibold",
                              photo.isCover
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            )}
                          >
                            <Star className="h-2.5 w-2.5" />
                            {photo.isCover ? "Portada" : "Usar portada"}
                          </button>
                          <span className="font-mono tabular-nums text-[var(--text-muted)]">
                            {formatFileSizeShort(photo.file.size)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="prop-owner"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Propietario
                </label>
                <select
                  id="prop-owner"
                  value={ownerContactId}
                  onChange={(e) => setOwnerContactId(e.target.value)}
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="">Sin propietario vinculado por ahora</option>
                  {options.owners.map((owner) => (
                    <option key={owner.contactId} value={owner.contactId}>
                      {owner.fullName}
                      {owner.phone ? ` (${owner.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="prop-agent"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Quién atiende esta propiedad
                </label>
                <select
                  id="prop-agent"
                  value={assignedAgentId}
                  onChange={(e) => setAssignedAgentId(e.target.value)}
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="">
                    Sin asignar — lo gestiona el broker
                  </option>
                  {options.agents.map((agent) => (
                    <option key={agent.userId} value={agent.userId}>
                      {agent.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Estado actual
              </p>
              <div className="flex flex-wrap gap-2">
                {allowedStatuses.map((statusOption) => {
                  const active = effectiveStatus === statusOption;
                  return (
                    <button
                      key={statusOption}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setStatus(statusOption)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]",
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
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="prop-description"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Descripción / detalles{" "}
                <span className="font-normal text-[var(--text-muted)]">
                  (opcional)
                </span>
              </label>
              <textarea
                id="prop-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isSubmitting}
                placeholder="Luminosidad, balcón, cochera, amenities, condiciones de ingreso..."
                className="w-full resize-none rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 sm:max-w-xs">
              <label
                htmlFor="prop-code"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Código interno{" "}
                <span className="text-[var(--text-muted)]">(opcional)</span>
              </label>
              <input
                id="prop-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={isSubmitting}
                placeholder="Ej. PAL-204"
                className="h-10 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
          </div>
        ) : null}

        {/* Footer de navegación */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-2">
            {step > 1 && !isEditing ? (
              <Button
                variant="secondary"
                disabled={isSubmitting}
                onClick={() => goToStep((step - 1) as WizardStep)}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Atrás
              </Button>
            ) : (
              <Button
                variant="ghost"
                disabled={isSubmitting}
                onClick={onClose}
              >
                Cancelar
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isEditing ? (
              <Button
                key="prop-edit-submit"
                type="submit"
                variant="primary"
                isPending={isSubmitting}
                pendingLabel={submitStageLabel ?? "Guardando..."}
              >
                <Check className="h-3.5 w-3.5" />
                Guardar cambios
              </Button>
            ) : step === 1 ? (
              <Button
                key="prop-step1-next"
                type="button"
                variant="primary"
                disabled={isSubmitting}
                onClick={(e) => {
                  e.preventDefault();
                  goToStep(2);
                }}
              >
                Siguiente
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : step === 2 ? (
              <>
                <Button
                  key="prop-step2-next"
                  type="button"
                  variant="secondary"
                  disabled={isSubmitting}
                  onClick={(e) => {
                    e.preventDefault();
                    goToStep(3);
                  }}
                >
                  Siguiente (fotos y detalles)
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  key="prop-step2-quick-create"
                  type="button"
                  variant="primary"
                  isPending={isSubmitting}
                  pendingLabel={submitStageLabel ?? "Creando..."}
                  onClick={() => void submitProperty()}
                >
                  <Check className="h-3.5 w-3.5" />
                  Crear ahora
                </Button>
              </>
            ) : (
              <Button
                key="prop-step3-submit"
                type="button"
                variant="primary"
                isPending={isSubmitting}
                pendingLabel={submitStageLabel ?? "Creando..."}
                onClick={() => void submitProperty()}
              >
                <Check className="h-3.5 w-3.5" />
                {queuedPhotos.length > 0
                  ? `Crear con ${queuedPhotos.length} ${queuedPhotos.length === 1 ? "foto" : "fotos"}`
                  : "Crear propiedad"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
