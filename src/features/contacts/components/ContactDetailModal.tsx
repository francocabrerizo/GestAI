"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  AtSign,
  Building2,
  Calendar,
  Camera,
  Check,
  Copy,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { formatDateTimeInTimezone, shiftIsoDateDays } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import {
  sanitizeInstagramHref,
  sanitizeMailtoHref,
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
  useToast,
  type BadgeVariant,
} from "@/shared/ui";
import {
  CONTACT_CATEGORY_TAG_LABELS,
  CONTACT_ROLE_BADGE_CLASSES,
  CONTACT_ROLE_LABELS,
  CONTACT_STATUS_LABELS,
  getContactInitials,
  type ContactHistoryData,
  type ContactListItem,
  type ContactStatus,
} from "../domain";

interface ContactDetailModalProps {
  contact: ContactListItem | null;
  open: boolean;
  preventClose?: boolean;
  onClose: () => void;
  agents: Array<{ userId: string; fullName: string }>;
  canWrite: boolean;
  canChatWrite: boolean;
  organizationTimezone: string;
  todayIso: string;
  historyData: ContactHistoryData | null;
  historyError: string | null;
  loadingHistory: boolean;
  uploadingAvatar: boolean;
  onUploadAvatar: (
    contactId: string,
    event: React.ChangeEvent<HTMLInputElement>
  ) => void;
  onQuickStatusChange: (contact: ContactListItem, nextStatus: ContactStatus) => void;
  onQuickAgentChange: (contact: ContactListItem, nextAgentId: string) => void;
  onEdit: (contact: ContactListItem) => void;
  onRequestDelete: (contact: ContactListItem) => void;
}

type DetailViewTab = "profile" | "history";

const STATUS_OPTIONS: ContactStatus[] = ["active", "inactive", "archived"];

const STATUS_BADGE_VARIANT: Record<ContactStatus, BadgeVariant> = {
  active: "emerald",
  inactive: "amber",
  archived: "neutral",
};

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

const ENTRY_TYPE_LABELS: Record<string, string> = {
  rent_income: "Cobro de alquiler",
  owner_settlement: "Liquidación a propietario",
  commission_income: "Comisión",
  maintenance_expense: "Gasto de mantenimiento",
  deposit: "Depósito",
  other: "Movimiento",
};

const DEAL_STAGE_LABELS: Record<string, string> = {
  ai_qualified: "Calificado por IA",
  visit_pending: "Visita pendiente",
  negotiation: "Negociación",
  reserved: "Reservado",
  closed: "Cerrado",
};

const CONTRACT_STATUS_LABELS: Record<string, string> = {
  draft: "Borrador",
  active: "Vigente",
  expiring: "Por vencer",
  expired: "Vencido",
  terminated: "Rescindido",
};

function sanitizeWhatsAppHref(
  phone: string | null | undefined,
  whatsappId: string | null | undefined
): string | null {
  const digits = (whatsappId || phone || "").replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

function getDueAlert(
  dueDate: string,
  status: string,
  todayIso: string
): { label: string; variant: BadgeVariant } | null {
  const isoDay = dueDate.slice(0, 10);
  if (status === "overdue" || (isoDay && isoDay < todayIso)) {
    return { label: "Vencido", variant: "danger" };
  }
  const soonThreshold = shiftIsoDateDays(todayIso, 7);
  if (isoDay && isoDay <= soonThreshold) {
    return { label: "Vence pronto", variant: "amber" };
  }
  return null;
}

export function ContactDetailModal({
  contact,
  open,
  preventClose = false,
  onClose,
  agents,
  canWrite,
  canChatWrite,
  organizationTimezone,
  todayIso,
  historyData,
  historyError,
  loadingHistory,
  uploadingAvatar,
  onUploadAvatar,
  onQuickStatusChange,
  onQuickAgentChange,
  onEdit,
  onRequestDelete,
}: ContactDetailModalProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<DetailViewTab>("profile");
  const [copiedField, setCopiedField] = useState<"phone" | "email" | null>(
    null
  );

  if (!open || !contact) return null;

  const initials = getContactInitials(contact.fullName);
  const waHref = sanitizeWhatsAppHref(contact.phone, contact.whatsappId);
  const telHref = sanitizeTelHref(contact.phone);
  const mailtoHref = sanitizeMailtoHref(contact.email);
  const igInfo = sanitizeInstagramHref(contact.instagramHandle);
  const hasPersonalDetails =
    contact.age !== null ||
    Boolean(contact.nationalId) ||
    contact.budgetMin !== null ||
    contact.budgetMax !== null;

  const nextDueAlert = contact.nextDuePayment
    ? getDueAlert(
        contact.nextDuePayment.date,
        contact.nextDuePayment.status,
        todayIso
      )
    : null;

  async function copyValue(
    value: string,
    field: "phone" | "email",
    label: string
  ) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      toast.success(`${label} copiado`, value);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === field ? null : curr));
      }, 1600);
    } catch {
      toast.error(
        "No se pudo copiar al portapapeles",
        "Verifica los permisos de copia del navegador."
      );
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={contact.fullName}
      subtitle={
        contact.categoryTag !== "none"
          ? `Categoría: ${CONTACT_CATEGORY_TAG_LABELS[contact.categoryTag]}`
          : "Ficha de contacto"
      }
      maxWidth="2xl"
      preventClose={preventClose}
    >
      <div className="space-y-5">
        {/* Cabecera de persona: Avatar + Roles + Estado */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative shrink-0">
            <SafeImage
              src={contact.avatarSignedUrl}
              alt={contact.fullName}
              className="h-16 w-16 rounded-2xl object-cover ring-1 ring-inset ring-[var(--border-subtle)]"
              fallback={
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/14 text-base font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/14 dark:text-emerald-300">
                  {initials}
                </div>
              }
            />

            {canWrite ? (
              <label
                title="Cambiar foto"
                className="absolute -bottom-1.5 -right-1.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm transition-all duration-150 hover:border-emerald-500/50 hover:text-emerald-600 active:scale-[0.94] dark:hover:text-emerald-400"
              >
                {uploadingAvatar ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  disabled={uploadingAvatar}
                  onChange={(e) => onUploadAvatar(contact.id, e)}
                  className="sr-only"
                />
              </label>
            ) : null}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={STATUS_BADGE_VARIANT[contact.status]} dot>
                {CONTACT_STATUS_LABELS[contact.status]}
              </Badge>
              {contact.contactRoles.map((role) => (
                <span
                  key={role}
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                    CONTACT_ROLE_BADGE_CLASSES[role]
                  )}
                >
                  {CONTACT_ROLE_LABELS[role]}
                </span>
              ))}
              {contact.categoryTag !== "none" ? (
                <Badge variant="neutral">
                  {CONTACT_CATEGORY_TAG_LABELS[contact.categoryTag]}
                </Badge>
              ) : null}
            </div>

            {contact.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {contact.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-[var(--bg-inset)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Conmutador integrado Ficha | Historial (sin apilar modales) */}
        <div
          role="tablist"
          aria-label="Vistas del contacto"
          className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--bg-inset)] p-1 ring-1 ring-inset ring-[var(--border-subtle)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "profile"}
            onClick={() => setActiveTab("profile")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-150",
              activeTab === "profile"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-inset ring-[var(--border-subtle)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <User className="h-3.5 w-3.5" />
            Ficha y pagos
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            onClick={() => setActiveTab("history")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-150",
              activeTab === "history"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-inset ring-[var(--border-subtle)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <Activity className="h-3.5 w-3.5" />
            Historial
            {historyData ? (
              <span className="rounded-full bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                {historyData.payments.length +
                  historyData.contracts.length +
                  historyData.deals.length +
                  historyData.events.length}
              </span>
            ) : null}
          </button>
        </div>

        {/* PESTAÑA 1: FICHA */}
        {activeTab === "profile" ? (
          <div className="animate-gest-fade-up space-y-3.5">
            {/* Contacto directo */}
            <InsetTile padding="md" className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Contacto directo
              </p>

              {!contact.phone && !contact.email && !contact.instagramHandle ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Todavía no tiene teléfono ni correo cargado.
                </p>
              ) : (
                <div className="space-y-2">
                  {contact.phone ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-xs">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span className="truncate font-mono font-medium text-[var(--text-primary)]">
                          {contact.phone}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void copyValue(contact.phone!, "phone", "Teléfono")
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-all hover:text-[var(--text-primary)] active:scale-[0.96]"
                        >
                          {copiedField === "phone" ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copiar
                        </button>
                        {telHref ? (
                          <a
                            href={telHref}
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-all hover:bg-[var(--bg-hover)] active:scale-[0.96]"
                          >
                            <Phone className="h-3 w-3 text-emerald-500" />
                            Llamar
                          </a>
                        ) : null}
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-[0.96] dark:border-emerald-400/25 dark:text-emerald-300"
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp
                          </a>
                        ) : null}
                        {canChatWrite ? (
                          <Link
                            href={
                              contact.conversationId
                                ? `/chat?conversationId=${contact.conversationId}`
                                : `/chat?contactId=${contact.id}&startChat=1`
                            }
                            prefetch
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-semibold text-white transition-all hover:bg-emerald-500 active:scale-[0.96] dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
                          >
                            <MessageSquare className="h-3 w-3" />
                            Chat en Gest
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {!contact.phone && canChatWrite ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-secondary)]">
                        Conversación en Gest
                      </span>
                      <Link
                        href={
                          contact.conversationId
                            ? `/chat?conversationId=${contact.conversationId}`
                            : `/chat?contactId=${contact.id}&startChat=1`
                        }
                        prefetch
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[11px] font-semibold text-white transition-all hover:bg-emerald-500 active:scale-[0.96] dark:bg-emerald-400 dark:text-[#090A0A] dark:hover:bg-emerald-300"
                      >
                        <MessageSquare className="h-3 w-3" />
                        Chat en Gest
                      </Link>
                    </div>
                  ) : null}

                  {contact.email ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-xs">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        {mailtoHref ? (
                          <a
                            href={mailtoHref}
                            className="truncate text-[var(--text-primary)] hover:text-emerald-600 hover:underline dark:hover:text-emerald-400"
                          >
                            {contact.email}
                          </a>
                        ) : (
                          <span className="truncate text-[var(--text-primary)]">
                            {contact.email}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void copyValue(contact.email!, "email", "Correo")
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-all hover:text-[var(--text-primary)] active:scale-[0.96]"
                      >
                        {copiedField === "email" ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        Copiar
                      </button>
                    </div>
                  ) : null}

                  {igInfo ? (
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={igInfo.href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] hover:text-emerald-600 hover:underline dark:hover:text-emerald-400"
                      >
                        <AtSign className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span>{igInfo.username}</span>
                        <ArrowUpRight className="h-3 w-3 text-[var(--text-muted)]" />
                      </a>
                    </div>
                  ) : null}
                </div>
              )}
            </InsetTile>

            {/* Pagos */}
            <div className="grid gap-3 sm:grid-cols-2">
              <InsetTile padding="md" className="space-y-1.5">
                <span className="block text-[11px] font-medium text-[var(--text-muted)]">
                  Último pago registrado
                </span>
                {contact.lastPaidPayment ? (
                  <>
                    <p className="font-mono text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatMoney(
                        contact.lastPaidPayment.amount,
                        contact.lastPaidPayment.currency
                      )}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                      Pagado el {contact.lastPaidPayment.date.slice(0, 10)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Sin pagos registrados aún
                  </p>
                )}
              </InsetTile>

              <InsetTile padding="md" className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    Próximo pago
                  </span>
                  {nextDueAlert ? (
                    <Badge variant={nextDueAlert.variant} dot>
                      {nextDueAlert.label}
                    </Badge>
                  ) : null}
                </div>
                {contact.nextDuePayment ? (
                  <>
                    <p className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatMoney(
                        contact.nextDuePayment.amount,
                        contact.nextDuePayment.currency
                      )}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                      Vence el {contact.nextDuePayment.date.slice(0, 10)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Sin vencimientos pendientes
                  </p>
                )}
              </InsetTile>
            </div>

            {/* Datos personales (solo campos cargados, sin "s/d") */}
            {hasPersonalDetails ? (
              <InsetTile padding="md">
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Datos personales y búsqueda
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                  {contact.age !== null ? (
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        Edad
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {contact.age} años
                      </span>
                    </div>
                  ) : null}
                  {contact.nationalId ? (
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        DNI
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {contact.nationalId}
                      </span>
                    </div>
                  ) : null}
                  {contact.budgetMin !== null || contact.budgetMax !== null ? (
                    <div className="col-span-2 sm:col-span-1">
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        Presupuesto
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {contact.budgetMin !== null &&
                        contact.budgetMax !== null
                          ? `${formatMoney(contact.budgetMin, contact.currency)} – ${formatMoney(contact.budgetMax, contact.currency)}`
                          : contact.budgetMax !== null
                            ? `Hasta ${formatMoney(contact.budgetMax, contact.currency)}`
                            : `Desde ${formatMoney(contact.budgetMin!, contact.currency)}`}
                      </span>
                    </div>
                  ) : null}
                </div>
              </InsetTile>
            ) : null}

            {/* Estado rápido y responsable (0ms Optimistic UI cuando canWrite) */}
            <InsetTile padding="md" className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Estado
                  </span>
                  {canWrite ? (
                    <div className="flex flex-wrap gap-1.5">
                      {STATUS_OPTIONS.map((st) => {
                        const active = contact.status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => onQuickStatusChange(contact, st)}
                            className={cn(
                              "rounded-full border px-3 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-[0.96]",
                              active
                                ? "border-emerald-500 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-[#090A0A]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            )}
                          >
                            {CONTACT_STATUS_LABELS[st]}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Badge variant={STATUS_BADGE_VARIANT[contact.status]} dot>
                      {CONTACT_STATUS_LABELS[contact.status]}
                    </Badge>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`detail-agent-${contact.id}`}
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    Quién atiende este contacto
                  </label>
                  {canWrite ? (
                    <select
                      id={`detail-agent-${contact.id}`}
                      value={contact.assignedTo ?? ""}
                      onChange={(e) =>
                        onQuickAgentChange(contact, e.target.value)
                      }
                      className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
                    >
                      <option value="">
                        Sin asignar — lo gestiona el broker
                      </option>
                      {agents.map((agent) => (
                        <option key={agent.userId} value={agent.userId}>
                          {agent.fullName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      {contact.assignedAgentName ??
                        "Sin asignar — lo gestiona el broker"}
                    </p>
                  )}
                </div>
              </div>
            </InsetTile>

            {/* Propiedades y contratos vinculados */}
            {historyData &&
            (historyData.properties.length > 0 ||
              historyData.contracts.length > 0) ? (
              <InsetTile padding="md" className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Propiedades y contratos vinculados
                </p>

                {historyData.properties.length > 0 ? (
                  <div className="space-y-1.5">
                    {historyData.properties.map((prop) => (
                      <Link
                        key={prop.id}
                        href="/properties"
                        prefetch
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs ring-1 ring-inset ring-[var(--border-subtle)] transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--text-primary)]">
                              {prop.title}
                            </p>
                            {prop.addressLine || prop.neighborhood ? (
                              <p className="truncate text-[11px] text-[var(--text-muted)]">
                                {[prop.addressLine, prop.neighborhood]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge variant="neutral">
                            {prop.relation === "owner"
                              ? "Propietario"
                              : "Inquilino"}
                          </Badge>
                          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : null}

                {historyData.contracts.length > 0 ? (
                  <div className="space-y-1.5">
                    {historyData.contracts.slice(0, 3).map((contract) => (
                      <Link
                        key={contract.id}
                        href="/leases"
                        prefetch
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs ring-1 ring-inset ring-[var(--border-subtle)] transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--text-primary)]">
                              {contract.propertyTitle ?? "Contrato de alquiler"}
                            </p>
                            <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                              {contract.startDate} → {contract.endDate} ·{" "}
                              {CONTRACT_STATUS_LABELS[contract.status] ??
                                contract.status}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatMoney(contract.monthlyRent, contract.currency)}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </InsetTile>
            ) : loadingHistory ? (
              <div className="flex items-center gap-2 px-1 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                Buscando propiedades y contratos vinculados...
              </div>
            ) : null}

            {/* Notas */}
            {contact.notes ? (
              <InsetTile padding="md" className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Notas
                </p>
                <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
                  {contact.notes}
                </p>
              </InsetTile>
            ) : null}
          </div>
        ) : null}

        {/* PESTAÑA 2: HISTORIAL INTEGRADO */}
        {activeTab === "history" ? (
          <div className="animate-gest-fade-up space-y-4 text-xs">
            {loadingHistory && !historyData ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                Cargando historial del contacto...
              </div>
            ) : historyError && !historyData ? (
              <InlineAlert variant="error" message={historyError} />
            ) : !historyData ? (
              <EmptyState
                compact
                icon={<AlertCircle className="h-5 w-5" />}
                title="Sin datos disponibles"
                description="No se pudo recuperar el historial de esta persona."
              />
            ) : historyData.payments.length === 0 &&
              historyData.contracts.length === 0 &&
              historyData.deals.length === 0 &&
              historyData.events.length === 0 ? (
              <EmptyState
                compact
                icon={<Activity className="h-5 w-5" />}
                title="Sin movimientos registrados todavía"
                description="Cuando este contacto tenga pagos, contratos, oportunidades o visitas aparecerán aquí."
              />
            ) : (
              <>
                {/* Pagos */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                      Pagos y movimientos ({historyData.payments.length})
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

                  {historyData.payments.length === 0 ? (
                    <p className="text-[var(--text-muted)]">
                      Sin pagos registrados.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {historyData.payments.map((p) => (
                        <InsetTile
                          key={p.id}
                          padding="sm"
                          className="flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--text-primary)]">
                              {p.description ??
                                ENTRY_TYPE_LABELS[p.entryType] ??
                                "Movimiento"}
                            </p>
                            <div className="mt-1 flex items-center gap-1.5">
                              {p.date ? (
                                <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                                  {p.date.slice(0, 10)}
                                </span>
                              ) : null}
                              <Badge
                                variant={
                                  PAYMENT_STATUS_VARIANT[p.status] ?? "neutral"
                                }
                              >
                                {PAYMENT_STATUS_LABELS[p.status] ?? p.status}
                              </Badge>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatMoney(p.amount, p.currency)}
                          </span>
                        </InsetTile>
                      ))}
                    </div>
                  )}
                </div>

                {/* Contratos */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <FileText className="h-3.5 w-3.5 text-emerald-500" />
                      Contratos ({historyData.contracts.length})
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

                  {historyData.contracts.length === 0 ? (
                    <p className="text-[var(--text-muted)]">
                      Sin contratos vinculados.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {historyData.contracts.map((c) => (
                        <InsetTile
                          key={c.id}
                          padding="sm"
                          className="flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--text-primary)]">
                              {c.propertyTitle ?? "Contrato de alquiler"}
                            </p>
                            <p className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                              {c.startDate} → {c.endDate} ·{" "}
                              {CONTRACT_STATUS_LABELS[c.status] ?? c.status}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatMoney(c.monthlyRent, c.currency)}/mes
                          </span>
                        </InsetTile>
                      ))}
                    </div>
                  )}
                </div>

                {/* Oportunidades */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Building2 className="h-3.5 w-3.5 text-emerald-500" />
                      Oportunidades ({historyData.deals.length})
                    </span>
                    <Link
                      href="/pipeline"
                      prefetch
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                    >
                      Ir al Embudo
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>

                  {historyData.deals.length === 0 ? (
                    <p className="text-[var(--text-muted)]">
                      Sin oportunidades activas.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {historyData.deals.map((d) => (
                        <InsetTile
                          key={d.id}
                          padding="sm"
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                            {d.title}
                          </span>
                          <Badge variant="emerald">
                            {DEAL_STAGE_LABELS[d.stage] ?? d.stage}
                          </Badge>
                        </InsetTile>
                      ))}
                    </div>
                  )}
                </div>

                {/* Eventos y visitas */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Calendar className="h-3.5 w-3.5 text-emerald-500" />
                      Visitas y agenda ({historyData.events.length})
                    </span>
                    <Link
                      href="/calendar"
                      prefetch
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                    >
                      Ir al Calendario
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>

                  {historyData.events.length === 0 ? (
                    <p className="text-[var(--text-muted)]">
                      Sin visitas ni eventos registrados.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {historyData.events.map((ev) => (
                        <InsetTile
                          key={ev.id}
                          padding="sm"
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                            {ev.title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {formatDateTimeInTimezone(
                              ev.startAt,
                              organizationTimezone
                            )}
                          </span>
                        </InsetTile>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* Barra de acciones limpias */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setActiveTab((prev) =>
                  prev === "history" ? "profile" : "history"
                )
              }
            >
              <Activity className="h-3.5 w-3.5" />
              {activeTab === "history" ? "Ver ficha" : "Historial"}
            </Button>

            {canChatWrite ? (
              <Link
                href={
                  contact.conversationId
                    ? `/chat?conversationId=${contact.conversationId}`
                    : `/chat?contactId=${contact.id}&startChat=1`
                }
                prefetch
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 transition-all duration-150 hover:bg-emerald-500/18 active:scale-[0.98] dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Chat en Gest
              </Link>
            ) : null}
          </div>

          {canWrite ? (
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onEdit(contact)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Más info / Editar
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRequestDelete(contact)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
