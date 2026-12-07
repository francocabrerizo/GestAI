"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import type { ContactRole, Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatMoney } from "@/shared/lib/format";
import {
  formatLocalizedMoneyInput,
  parseLocalizedMoneyInput,
} from "@/shared/lib/money";
import { Button, InlineAlert, Modal, useToast } from "@/shared/ui";
import { createContactAction, updateContactAction } from "../actions";
import {
  CONTACT_CATEGORY_TAG_LABELS,
  CONTACT_ROLE_LABELS,
  CONTACT_STATUS_LABELS,
  formatSelectedRolesCount,
  type ContactCategoryTag,
  type ContactListItem,
  type ContactStatus,
} from "../domain";
import {
  cleanContactTags,
  normalizeContactIntakeToPayload,
} from "../intake";

interface ContactFormModalProps {
  open: boolean;
  onClose: () => void;
  editingContact: ContactListItem | null;
  agents: Array<{ userId: string; fullName: string }>;
  defaultCurrency: Currency;
  canUseAi: boolean;
  onSaved?: (contactId?: string) => void;
}

type WizardStep = 1 | 2 | 3;

const STEPS: Array<{ id: WizardStep; shortTitle: string }> = [
  { id: 1, shortTitle: "Quién es" },
  { id: 2, shortTitle: "Operación y presupuesto" },
  { id: 3, shortTitle: "Datos adicionales" },
];

const ALL_ROLES: ContactRole[] = [
  "lead",
  "owner",
  "tenant",
  "buyer",
  "provider",
  "other",
];

const CATEGORY_OPTIONS: ContactCategoryTag[] = [
  "none",
  "for_rent",
  "rented",
  "for_sale",
  "purchased",
];

const STATUS_OPTIONS: ContactStatus[] = ["active", "inactive", "archived"];

function toNullableBudget(raw: string): number | null {
  return parseLocalizedMoneyInput(raw);
}

export function ContactFormModal({
  open,
  onClose,
  editingContact,
  agents,
  defaultCurrency,
  canUseAi,
  onSaved,
}: ContactFormModalProps) {
  const router = useRouter();
  const toast = useToast();
  const isEditing = Boolean(editingContact);

  const [step, setStep] = useState<WizardStep>(1);

  // Paso 1 — ¿Quién es?
  const [fullName, setFullName] = useState(editingContact?.fullName ?? "");
  const [phone, setPhone] = useState(editingContact?.phone ?? "");
  const [contactRoles, setContactRoles] = useState<ContactRole[]>(
    editingContact?.contactRoles ?? ["lead"]
  );

  // Paso 2 — Operación y Presupuesto
  const [categoryTag, setCategoryTag] = useState<ContactCategoryTag>(
    editingContact?.categoryTag ?? "none"
  );
  const [currency, setCurrency] = useState<Currency>(
    editingContact?.currency ?? defaultCurrency
  );
  const [budgetMin, setBudgetMin] = useState(
    editingContact?.budgetMin !== null && editingContact?.budgetMin !== undefined
      ? formatLocalizedMoneyInput(
          editingContact.budgetMin,
          editingContact.currency
        )
      : ""
  );
  const [budgetMax, setBudgetMax] = useState(
    editingContact?.budgetMax !== null && editingContact?.budgetMax !== undefined
      ? formatLocalizedMoneyInput(
          editingContact.budgetMax,
          editingContact.currency
        )
      : ""
  );
  const [assignedTo, setAssignedTo] = useState(
    editingContact?.assignedTo ?? ""
  );

  // Paso 3 — Datos adicionales
  const [email, setEmail] = useState(editingContact?.email ?? "");
  const [nationalId, setNationalId] = useState(
    editingContact?.nationalId ?? ""
  );
  const [birthDate, setBirthDate] = useState(editingContact?.birthDate ?? "");
  const [instagramHandle, setInstagramHandle] = useState(
    editingContact?.instagramHandle ?? ""
  );
  const [tags, setTags] = useState<string[]>(editingContact?.tags ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [notes, setNotes] = useState(editingContact?.notes ?? "");
  const [status, setStatus] = useState<ContactStatus>(
    editingContact?.status ?? "active"
  );

  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) return null;

  const canQuickCreateFromStep1 =
    fullName.trim().length >= 2 && contactRoles.length > 0;

  function toggleRole(role: ContactRole) {
    setContactRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  }

  function addDraftTags() {
    if (!tagDraft.trim()) return;
    const merged = cleanContactTags([...tags, ...cleanContactTags(tagDraft)]);
    setTags(merged);
    setTagDraft("");
  }

  function removeTag(tagToRemove: string) {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  }

  function validateStep(targetStep: WizardStep): string | null {
    if (targetStep === 1) {
      if (fullName.trim().length < 2) {
        return "Ingresa el nombre completo del contacto (al menos 2 caracteres).";
      }
      if (contactRoles.length === 0) {
        return "Selecciona al menos un rol para esta persona.";
      }
    }

    if (targetStep === 2) {
      const minVal = toNullableBudget(budgetMin);
      const maxVal = toNullableBudget(budgetMax);
      if (budgetMin.trim() && (minVal === null || minVal < 0)) {
        return "El presupuesto mínimo debe ser un número válido (ej. 900.000).";
      }
      if (budgetMax.trim() && (maxVal === null || maxVal < 0)) {
        return "El presupuesto máximo debe ser un número válido (ej. 1.200.000).";
      }
      if (minVal !== null && maxVal !== null && maxVal < minVal) {
        return "El presupuesto máximo no puede ser menor al mínimo.";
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

  function submitContact() {
    if (isPending) return;
    setError(null);

    const step1Err = validateStep(1);
    if (step1Err) {
      setStep(1);
      setError(step1Err);
      return;
    }

    const step2Err = validateStep(2);
    if (step2Err) {
      setStep(2);
      setError(step2Err);
      return;
    }

    const combinedTags = cleanContactTags([
      ...tags,
      ...cleanContactTags(tagDraft),
    ]);

    const phoneUnchanged =
      editingContact !== null &&
      (editingContact.phone ?? "").trim() === phone.trim();
    const preservedWhatsappId =
      phoneUnchanged && editingContact?.whatsappId
        ? editingContact.whatsappId
        : undefined;

    let normalizedPayload;
    try {
      normalizedPayload = normalizeContactIntakeToPayload(
        {
          fullName,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          whatsappId: preservedWhatsappId,
          instagramHandle: instagramHandle.trim() || undefined,
          nationalId: nationalId.trim() || undefined,
          birthDate: birthDate.trim() || undefined,
          contactRoles,
          categoryTag,
          status,
          sourceChannel:
            (editingContact?.sourceChannel as
              | "whatsapp"
              | "instagram"
              | "messenger"
              | "manual"
              | "portal"
              | "referral"
              | "telegram"
              | "sms"
              | undefined) ?? "manual",
          assignedTo: assignedTo || null,
          budgetMin: toNullableBudget(budgetMin),
          budgetMax: toNullableBudget(budgetMax),
          currency,
          tags: combinedTags,
          notes: notes.trim() || undefined,
        },
        { currency: defaultCurrency }
      );
    } catch (validationErr) {
      setError(
        validationErr instanceof Error
          ? validationErr.message
          : "Revisa los datos ingresados."
      );
      return;
    }

    startTransition(async () => {
      const result = editingContact
        ? await updateContactAction({
            ...normalizedPayload,
            contactId: editingContact.id,
          })
        : await createContactAction(normalizedPayload);

      if (!result.ok) {
        setError(result.error ?? "No se pudo guardar el contacto.");
        return;
      }

      toast.success(
        editingContact ? "Contacto actualizado" : "Contacto agregado",
        normalizedPayload.fullName
      );
      router.refresh();
      const savedId =
        !editingContact && result.data && "id" in result.data
          ? result.data.id
          : editingContact?.id;
      onSaved?.(savedId);
      onClose();
    });
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isEditing && step < 3) {
      goToStep((step + 1) as WizardStep);
      return;
    }
    submitContact();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingContact ? "Editar contacto" : "Nuevo contacto"}
      subtitle={
        editingContact
          ? "Navega entre las pestañas para actualizar la ficha de esta persona."
          : "Carga lo esencial en segundos y completa los extras solo si los necesitas."
      }
      maxWidth="2xl"
      preventClose={isPending}
    >
      <form onSubmit={handleFormSubmit} className="space-y-5">
        {/* Opción superior discreta hacia Gest AI */}
        {canUseAi && !editingContact ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3.5 py-2.5 dark:border-emerald-400/20 dark:bg-emerald-400/[0.07]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>¿Preferís dictárselo a Gest AI en lenguaje natural?</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                openGestAiCopilot(
                  "Quiero registrar un nuevo contacto en mi agenda: "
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
            aria-label="Pasos del formulario de contacto"
            className="grid grid-cols-3 gap-2"
          >
            {STEPS.map((item) => {
              const isCurrent = step === item.id;
              const isCompleted = !isEditing && step > item.id;
              const isClickable =
                isEditing ||
                item.id <= step ||
                (item.id === 2 && canQuickCreateFromStep1);

              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  disabled={!isClickable || isPending}
                  onClick={() => goToStep(item.id)}
                  className={cn(
                    "flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150",
                    isCurrent
                      ? "border-emerald-500/50 bg-emerald-500/10 text-[var(--text-primary)] dark:border-emerald-400/45 dark:bg-emerald-400/12"
                      : isCompleted
                        ? "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                        : isClickable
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

        {/* PASO 1 — ¿Quién es? */}
        {step === 1 ? (
          <div className="animate-gest-fade-up space-y-5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-fullname"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Nombre completo
                </label>
                <input
                  id="contact-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isPending}
                  placeholder="Ej. Carolina Méndez"
                  className="h-11 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="contact-phone"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Teléfono / WhatsApp{" "}
                  <span className="font-normal text-[var(--text-muted)]">
                    (opcional)
                  </span>
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={isPending}
                  placeholder="+54 9 11 5555-1234"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-emerald-500/60 focus:outline-none"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  Se vincula automáticamente con WhatsApp para futuros chats.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  ¿Qué rol cumple?
                </p>
                <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatSelectedRolesCount(contactRoles.length)}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Puedes elegir más de uno si la misma persona es, por ejemplo,
                propietario y comprador.
              </p>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_ROLES.map((role) => {
                  const active = contactRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      disabled={isPending}
                      onClick={() => toggleRole(role)}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all duration-150 active:scale-[0.98]",
                        active
                          ? "border-emerald-500 bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <span>{CONTACT_ROLE_LABELS[role]}</span>
                      {active ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* PASO 2 — Operación y Presupuesto */}
        {step === 2 ? (
          <div className="animate-gest-fade-up space-y-5">
            {!isEditing ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Todo en este paso es opcional. Completa lo que tengas o guarda
                directamente.
              </p>
            ) : null}

            {/* Categoría de operación */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Categoría
              </p>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((cat) => {
                  const active = categoryTag === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      disabled={isPending}
                      onClick={() => setCategoryTag(cat)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]",
                        active
                          ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {CONTACT_CATEGORY_TAG_LABELS[cat]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Presupuesto y moneda */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Presupuesto{" "}
                    <span className="font-normal text-[var(--text-muted)]">
                      (opcional)
                    </span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Útil si está buscando alquilar o comprar una propiedad.
                  </p>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Moneda del presupuesto"
                  className="inline-flex rounded-full bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)]"
                >
                  {(["ARS", "USD"] as const).map((curr) => {
                    const active = currency === curr;
                    return (
                      <button
                        key={curr}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isPending}
                        onClick={() => setCurrency(curr)}
                        className={cn(
                          "rounded-full px-3.5 py-1 font-mono text-xs font-semibold transition-all duration-150",
                          active
                            ? "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-[#090A0A]"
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
                    htmlFor="contact-budget-min"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Presupuesto mínimo
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[var(--text-muted)]">
                      {currency}
                    </span>
                    <input
                      id="contact-budget-min"
                      type="text"
                      inputMode="decimal"
                      value={budgetMin}
                      onChange={(e) => setBudgetMin(e.target.value)}
                      disabled={isPending}
                      placeholder={currency === "USD" ? "100.000" : "500.000"}
                      className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-14 pr-3.5 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  {budgetMin.trim() && toNullableBudget(budgetMin) !== null ? (
                    <p className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                      Se guardará: {formatMoney(toNullableBudget(budgetMin)!, currency)}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-budget-max"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Presupuesto máximo
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[var(--text-muted)]">
                      {currency}
                    </span>
                    <input
                      id="contact-budget-max"
                      type="text"
                      inputMode="decimal"
                      value={budgetMax}
                      onChange={(e) => setBudgetMax(e.target.value)}
                      disabled={isPending}
                      placeholder={currency === "USD" ? "180.000" : "900.000"}
                      className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-14 pr-3.5 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  {budgetMax.trim() && toNullableBudget(budgetMax) !== null ? (
                    <p className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400">
                      Se guardará: {formatMoney(toNullableBudget(budgetMax)!, currency)}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Responsable */}
            <div className="space-y-1.5">
              <label
                htmlFor="contact-agent"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Quién atiende este contacto
              </label>
              <select
                id="contact-agent"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                disabled={isPending}
                className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">Sin asignar — lo gestiona el broker</option>
                {agents.map((agent) => (
                  <option key={agent.userId} value={agent.userId}>
                    {agent.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {/* PASO 3 — Datos adicionales */}
        {step === 3 ? (
          <div className="animate-gest-fade-up space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-email"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Correo electrónico
                </label>
                <input
                  id="contact-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isPending}
                  placeholder="carolina@correo.com"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="contact-dni"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  DNI
                </label>
                <input
                  id="contact-dni"
                  type="text"
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  disabled={isPending}
                  placeholder="34.123.456"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="contact-birthdate"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Fecha de nacimiento
                </label>
                <input
                  id="contact-birthdate"
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  disabled={isPending}
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-xs text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="contact-instagram"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Instagram
                </label>
                <input
                  id="contact-instagram"
                  type="text"
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  disabled={isPending}
                  placeholder="@usuario"
                  className="h-11 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            {/* Etiquetas en chips interactivos */}
            <div className="space-y-2">
              <label
                htmlFor="contact-tags-input"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Etiquetas{" "}
                <span className="font-normal text-[var(--text-muted)]">
                  (escribe y presiona Enter o coma)
                </span>
              </label>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    id="contact-tags-input"
                    type="text"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addDraftTags();
                      }
                    }}
                    disabled={isPending}
                    placeholder="Ej. VIP, Crédito, Palermo"
                    className="h-10 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isPending || !tagDraft.trim()}
                  onClick={addDraftTags}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar
                </Button>
              </div>

              {tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/12 dark:text-emerald-300"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        aria-label={`Quitar etiqueta ${tag}`}
                        className="rounded-full p-0.5 hover:bg-emerald-500/20"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Notas */}
            <div className="space-y-1.5">
              <label
                htmlFor="contact-notes"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Notas
              </label>
              <textarea
                id="contact-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={isPending}
                placeholder="Preferencias de zona, horarios para llamar, garantías, comentarios..."
                className="w-full resize-none rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            {/* Estado */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Estado
              </p>
              <div className="flex flex-wrap gap-2">
                {STATUS_OPTIONS.map((st) => {
                  const active = status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={isPending}
                      onClick={() => setStatus(st)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]",
                        active
                          ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {CONTACT_STATUS_LABELS[st]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* Footer inteligente */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-2">
            {step > 1 && !isEditing ? (
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() => goToStep((step - 1) as WizardStep)}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Atrás
              </Button>
            ) : (
              <Button variant="ghost" disabled={isPending} onClick={onClose}>
                Cancelar
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isEditing ? (
              <Button
                key="contact-edit-submit"
                type="submit"
                variant="primary"
                isPending={isPending}
                pendingLabel="Guardando..."
              >
                <Check className="h-3.5 w-3.5" />
                Guardar cambios
              </Button>
            ) : step < 3 ? (
              <>
                <Button
                  key={`contact-step-${step}-next`}
                  type="button"
                  variant="secondary"
                  disabled={isPending}
                  onClick={(e) => {
                    e.preventDefault();
                    goToStep((step + 1) as WizardStep);
                  }}
                >
                  Siguiente (opcional)
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  key={`contact-step-${step}-quick-create`}
                  type="button"
                  variant="primary"
                  disabled={!canQuickCreateFromStep1}
                  isPending={isPending}
                  pendingLabel="Creando..."
                  onClick={() => submitContact()}
                >
                  <Check className="h-3.5 w-3.5" />
                  Crear ahora
                </Button>
              </>
            ) : (
              <Button
                key="contact-step3-submit"
                type="button"
                variant="primary"
                isPending={isPending}
                pendingLabel="Creando..."
                onClick={() => submitContact()}
              >
                <Check className="h-3.5 w-3.5" />
                Crear contacto
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
