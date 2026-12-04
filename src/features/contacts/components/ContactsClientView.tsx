"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserSquare2,
} from "lucide-react";
import type { ContactRole, Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import {
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  Modal,
  SafeImage,
} from "@/shared/ui";
import {
  getContactHistoryAction,
  softDeleteContactAction,
  uploadContactAvatarAction,
} from "../actions";
import {
  CONTACT_CATEGORY_LABELS,
  CONTACT_ROLE_LABELS,
  CONTACT_STATUS_LABELS,
  type ContactCategoryFilter,
  type ContactHistoryData,
  type ContactListItem,
  type RecentContactMessage,
} from "../domain";
import { ContactFormModal } from "./ContactFormModal";

interface ContactsClientViewProps {
  contacts: ContactListItem[];
  recentMessages: RecentContactMessage[];
  agents: Array<{ userId: string; fullName: string }>;
  canWrite: boolean;
  canUseAi: boolean;
  defaultCurrency: Currency;
  organizationName: string;
  organizationTimezone: string;
}

const HISTORY_PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: "Pagado",
  pending: "Pendiente",
  overdue: "Vencido",
  canceled: "Anulado",
};

const HISTORY_ENTRY_TYPE_LABELS: Record<string, string> = {
  rent_income: "Cobro alquiler",
  owner_settlement: "Liquidación propietario",
  commission_income: "Comisión",
  maintenance_expense: "Gasto mantenimiento",
  deposit: "Depósito",
  other: "Movimiento",
};

const HISTORY_DEAL_STAGE_LABELS: Record<string, string> = {
  new_lead: "Nuevo lead",
  ai_qualified: "Calificado IA",
  visit_scheduled: "Visita agendada",
  proposal_sent: "Propuesta enviada",
  negotiation: "Negociación",
  closed_won: "Cerrado ganado",
  closed_lost: "Cerrado perdido",
};

const HISTORY_CONTRACT_STATUS_LABELS: Record<string, string> = {
  draft: "Borrador",
  active: "Vigente",
  expiring: "Por vencer",
  expired: "Vencido",
  terminated: "Rescindido",
};

const CATEGORY_FILTERS: ContactCategoryFilter[] = [
  "all",
  "purchased",
  "for_sale",
  "rented",
  "for_rent",
];

const ROLE_FILTERS: Array<{ id: "all" | ContactRole; label: string }> = [
  { id: "all", label: "Todos los roles" },
  { id: "lead", label: "Leads" },
  { id: "owner", label: "Propietarios" },
  { id: "tenant", label: "Inquilinos" },
  { id: "buyer", label: "Compradores" },
  { id: "provider", label: "Proveedores" },
];

export function ContactsClientView({
  contacts,
  recentMessages,
  agents,
  canWrite,
  canUseAi,
  defaultCurrency,
  organizationName,
  organizationTimezone,
}: ContactsClientViewProps) {
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] =
    useState<ContactCategoryFilter>("all");
  const [roleFilter, setRoleFilter] = useState<"all" | ContactRole>("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(
    contacts[0]?.id ?? null
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactListItem | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<ContactListItem | null>(
    null
  );
  const [historyContact, setHistoryContact] = useState<ContactListItem | null>(
    null
  );
  const [historyData, setHistoryData] = useState<ContactHistoryData | null>(
    null
  );
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadingHistory, startHistoryTransition] = useTransition();
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMutating, startMutateTransition] = useTransition();

  const filteredContacts = contacts.filter((c) => {
    if (categoryFilter !== "all" && c.categoryTag !== categoryFilter) {
      return false;
    }
    if (roleFilter !== "all" && !c.contactRoles.includes(roleFilter)) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.email ?? "").toLowerCase().includes(q) ||
        (c.phone ?? "").toLowerCase().includes(q) ||
        (c.nationalId ?? "").toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });

  function openHistory(contact: ContactListItem) {
    setHistoryContact(contact);
    setHistoryData(null);
    setHistoryError(null);
    startHistoryTransition(async () => {
      const res = await getContactHistoryAction(contact.id);
      if (!res.ok || !res.data) {
        setHistoryError(res.error ?? "No se pudo cargar el historial.");
        return;
      }
      setHistoryData(res.data);
    });
  }

  async function handleAvatarUpload(
    contactId: string,
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    if (!canWrite || uploadingId !== null) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setUploadingId(contactId);
    try {
      const formData = new FormData();
      formData.append("contactId", contactId);
      formData.append("file", file);
      const res = await uploadContactAvatarAction(formData);
      if (!res.ok) {
        setError(res.error ?? "No se pudo subir la foto.");
        return;
      }
      router.refresh();
    } finally {
      setUploadingId(null);
    }
  }

  function confirmSoftDelete() {
    if (!canWrite || !deleteTarget || isMutating) return;
    const targetId = deleteTarget.id;
    setError(null);
    startMutateTransition(async () => {
      const res = await softDeleteContactAction(targetId);
      if (!res.ok) {
        setError(res.error ?? "No se pudo eliminar el contacto.");
        return;
      }
      setDeleteTarget(null);
      if (expandedId === targetId) setExpandedId(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Directorio 360° · {organizationName}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-zinc-50">
            Contactos
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Propietarios, inquilinos, leads y compradores con roles múltiples,
            estado de pagos y acceso directo al Inbox.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canUseAi ? (
            <button
              type="button"
              onClick={() =>
                openGestAiCopilot(
                  "Registra un nuevo contacto con los siguientes datos: "
                )
              }
              className="inline-flex h-10 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Alta vía IA
            </button>
          ) : null}

          {canWrite ? (
            <button
              type="button"
              onClick={() => {
                setEditingContact(null);
                setFormOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Nuevo contacto
            </button>
          ) : null}
        </div>
      </header>

      {error && !deleteTarget ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Mobile horizontal filter chips (Operación + Rol múltiple) */}
      <div className="space-y-2 xl:hidden">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                categoryFilter === cat
                  ? "bg-emerald-500 font-semibold text-zinc-950"
                  : "border border-zinc-200/80 bg-white text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300"
              )}
            >
              {CONTACT_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {ROLE_FILTERS.map((rf) => (
            <button
              key={rf.id}
              type="button"
              onClick={() => setRoleFilter(rf.id)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
                roleFilter === rf.id
                  ? "bg-emerald-500/15 font-semibold text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-400/15 dark:text-emerald-300"
                  : "border border-zinc-200/80 bg-white/80 text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-400"
              )}
            >
              {rf.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Column Desktop Layout */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Sub-barra lateral de filtros */}
        <aside className="hidden space-y-4 xl:col-span-2 xl:block">
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/[0.06] dark:bg-[#111313]">
            <p className="mb-2.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Operación
            </p>
            <div className="space-y-1">
              {CATEGORY_FILTERS.map((cat) => {
                const count =
                  cat === "all"
                    ? contacts.length
                    : contacts.filter((c) => c.categoryTag === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-medium transition-colors",
                      categoryFilter === cat
                        ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                        : "text-zinc-600 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                    )}
                  >
                    <span>{CONTACT_CATEGORY_LABELS[cat]}</span>
                    <span className="font-mono text-[11px]">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-zinc-200/70 bg-white p-3.5 dark:border-white/[0.06] dark:bg-[#111313]">
            <p className="mb-2.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Rol múltiple
            </p>
            <div className="space-y-1">
              {ROLE_FILTERS.map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRoleFilter(rf.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-2xl px-3 py-1.5 text-xs font-medium transition-colors",
                    roleFilter === rf.id
                      ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                      : "text-zinc-600 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                  )}
                >
                  <span>{rf.label}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Lista central con ficha desplegable */}
        <section className="space-y-4 xl:col-span-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, DNI, teléfono, email o etiqueta..."
              className="h-10 w-full rounded-full border border-zinc-200/80 bg-white pl-10 pr-4 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.06] dark:bg-[#111313] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          {filteredContacts.length === 0 ? (
            <EmptyState
              icon={<UserSquare2 className="h-5 w-5" />}
              title="No hay contactos en este filtro"
              description="Registra un propietario, inquilino o lead para vincularlo a propiedades, embudo y alquileres."
            />
          ) : (
            <div className="space-y-3">
              {filteredContacts.map((contact) => {
                const isExpanded = expandedId === contact.id;
                const initials = contact.fullName
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase())
                  .join("");

                return (
                  <article
                    key={contact.id}
                    className="rounded-3xl border border-zinc-200/70 bg-white transition-colors dark:border-white/[0.06] dark:bg-[#111313]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : contact.id)
                      }
                      className="flex w-full items-center justify-between gap-3 p-4 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <SafeImage
                          src={contact.avatarSignedUrl}
                          alt={contact.fullName}
                          className="h-11 w-11 shrink-0 rounded-2xl object-cover"
                          fallback={
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-xs font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                              {initials || "CT"}
                            </div>
                          }
                        />

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                              {contact.fullName}
                            </h3>
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                              {CONTACT_STATUS_LABELS[contact.status]}
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap gap-1">
                            {contact.contactRoles.map((role) => (
                              <span
                                key={role}
                                className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                              >
                                {CONTACT_ROLE_LABELS[role]}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                      )}
                    </button>

                    {/* Ficha desplegable completa */}
                    {isExpanded ? (
                      <div className="space-y-4 border-t border-zinc-200/60 px-4 pb-4 pt-3.5 dark:border-white/[0.06]">
                        <div className="grid gap-3 rounded-2xl bg-[#F7F9F8] p-3.5 text-xs sm:grid-cols-2 dark:bg-[#090A0A]">
                          <div className="space-y-1">
                            <span className="block text-[11px] text-zinc-500">
                              Edad / DNI
                            </span>
                            <p className="font-mono text-zinc-900 dark:text-zinc-100">
                              {contact.age !== null
                                ? `${contact.age} años`
                                : "Edad s/d"}{" "}
                              · DNI {contact.nationalId ?? "s/d"}
                            </p>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] text-zinc-500">
                              Contacto directo
                            </span>
                            <div className="space-y-0.5 text-zinc-800 dark:text-zinc-200">
                              {contact.phone ? (
                                <p className="flex items-center gap-1.5 font-mono text-[11px]">
                                  <Phone className="h-3 w-3 text-emerald-500" />
                                  {contact.phone}
                                </p>
                              ) : null}
                              {contact.email ? (
                                <p className="flex items-center gap-1.5 truncate text-[11px]">
                                  <Mail className="h-3 w-3 text-emerald-500" />
                                  {contact.email}
                                </p>
                              ) : null}
                              {!contact.phone && !contact.email ? (
                                <p className="text-zinc-500 dark:text-zinc-400">
                                  Sin datos
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                              Último pago registrado
                            </span>
                            {contact.lastPaidPayment ? (
                              <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                {formatMoney(
                                  contact.lastPaidPayment.amount,
                                  contact.lastPaidPayment.currency
                                )}{" "}
                                · {contact.lastPaidPayment.date.slice(0, 10)}
                              </p>
                            ) : (
                              <p className="text-zinc-500 dark:text-zinc-400">
                                Sin pagos aún
                              </p>
                            )}
                          </div>

                          <div className="space-y-1">
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                              Próximo pago
                            </span>
                            {contact.nextDuePayment ? (
                              <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                                {formatMoney(
                                  contact.nextDuePayment.amount,
                                  contact.nextDuePayment.currency
                                )}{" "}
                                · Vence {contact.nextDuePayment.date.slice(0, 10)}
                              </p>
                            ) : (
                              <p className="text-zinc-500 dark:text-zinc-400">
                                Sin vencimientos
                              </p>
                            )}
                          </div>
                        </div>

                        {contact.notes ? (
                          <p className="text-xs text-zinc-600 dark:text-zinc-400">
                            {contact.notes}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openHistory(contact)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 hover:border-emerald-500/40 hover:text-emerald-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:text-emerald-300"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            Historial
                          </button>

                          <Link
                            href={
                              contact.conversationId
                                ? `/chat?conversationId=${contact.conversationId}`
                                : `/chat?contactId=${contact.id}`
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 hover:border-emerald-500/40 hover:text-emerald-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300 dark:hover:text-emerald-300"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Mensaje
                          </Link>

                          {canWrite ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingContact(contact);
                                  setFormOpen(true);
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 hover:border-emerald-500/40 hover:text-emerald-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300"
                              >
                                <Info className="h-3.5 w-3.5" />
                                Más info / Editar
                              </button>

                              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs font-medium text-zinc-700 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300">
                                {uploadingId === contact.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Camera className="h-3.5 w-3.5" />
                                )}
                                Foto
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/avif"
                                  onChange={(e) =>
                                    handleAvatarUpload(contact.id, e)
                                  }
                                  className="sr-only"
                                />
                              </label>

                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => {
                                  setError(null);
                                  setDeleteTarget(contact);
                                }}
                                className="ml-auto inline-flex h-8 items-center gap-1 rounded-full border border-red-500/20 px-3 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Eliminar
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Panel derecho: Últimos mensajes */}
        <aside className="xl:col-span-4">
          <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/12 dark:text-emerald-400">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                    Últimos mensajes
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Conversaciones recientes en el Inbox
                  </p>
                </div>
              </div>

              <Link
                href="/chat"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-3 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-400/12 dark:text-emerald-300"
              >
                Ir al chat
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>

            {recentMessages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300/80 bg-[#F7F9F8]/60 p-6 text-center text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-[#090A0A]/60 dark:text-zinc-400">
                Aún no hay conversaciones registradas. Cuando recibas o inicies
                un chat aparecerá aquí con acceso directo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentMessages.map((msg) => (
                  <div
                    key={msg.conversationId}
                    className="rounded-2xl border border-zinc-200/70 bg-[#F7F9F8] p-3.5 dark:border-white/[0.06] dark:bg-[#090A0A]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {msg.contactName}
                      </span>
                      <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-700 dark:text-emerald-300">
                        {msg.channel}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 break-words text-xs text-zinc-600 dark:text-zinc-400">
                      {msg.preview}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between">
                      <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {msg.lastMessageAt
                          ? formatDateTimeInTimezone(
                              msg.lastMessageAt,
                              organizationTimezone
                            )
                          : "Sin fecha"}
                      </span>
                      <Link
                        href={`/chat?conversationId=${msg.conversationId}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                      >
                        Ir al chat
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Modal de creación/edición */}
      {formOpen ? (
        <ContactFormModal
          key={editingContact?.id ?? "new-contact"}
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingContact(null);
          }}
          editingContact={editingContact}
          agents={agents}
          defaultCurrency={defaultCurrency}
        />
      ) : null}

      {/* Modal de historial real */}
      <Modal
        open={Boolean(historyContact)}
        onClose={() => {
          setHistoryContact(null);
          setHistoryError(null);
        }}
        title={
          historyContact
            ? `Historial 360° · ${historyContact.fullName}`
            : "Historial 360°"
        }
        subtitle="Pagos, oportunidades, contratos y visitas registradas"
        maxWidth="xl"
      >
        <div className="space-y-4 text-xs">
          {loadingHistory ? (
            <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando historial del contacto...
            </div>
          ) : historyError ? (
            <InlineAlert variant="error" message={historyError} />
          ) : !historyData ? (
            <p className="text-zinc-500 dark:text-zinc-400">
              Sin datos disponibles.
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <h3 className="font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Movimientos y pagos ({historyData.payments.length})
                </h3>
                {historyData.payments.length === 0 ? (
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Sin pagos registrados.
                  </p>
                ) : (
                  historyData.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F9F8] px-3 py-2 dark:bg-[#090A0A]"
                    >
                      <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">
                        {p.description ??
                          HISTORY_ENTRY_TYPE_LABELS[p.entryType] ??
                          p.entryType}
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMoney(p.amount, p.currency)} (
                        {HISTORY_PAYMENT_STATUS_LABELS[p.status] ?? p.status})
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Oportunidades ({historyData.deals.length})
                </h3>
                {historyData.deals.length === 0 ? (
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Sin oportunidades activas.
                  </p>
                ) : (
                  historyData.deals.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F9F8] px-3 py-2 dark:bg-[#090A0A]"
                    >
                      <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">
                        {d.title}
                      </span>
                      <span className="shrink-0 font-medium text-emerald-700 dark:text-emerald-400">
                        {HISTORY_DEAL_STAGE_LABELS[d.stage] ?? d.stage}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Contratos ({historyData.contracts.length})
                </h3>
                {historyData.contracts.length === 0 ? (
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Sin contratos asociados.
                  </p>
                ) : (
                  historyData.contracts.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F9F8] px-3 py-2 dark:bg-[#090A0A]"
                    >
                      <span className="text-zinc-800 dark:text-zinc-200">
                        {c.startDate} → {c.endDate} (
                        {HISTORY_CONTRACT_STATUS_LABELS[c.status] ?? c.status})
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMoney(c.monthlyRent, c.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Visitas y eventos ({historyData.events.length})
                </h3>
                {historyData.events.length === 0 ? (
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Sin eventos agendados.
                  </p>
                ) : (
                  historyData.events.map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F9F8] px-3 py-2 dark:bg-[#090A0A]"
                    >
                      <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">
                        {e.title}
                      </span>
                      <span className="shrink-0 font-mono text-zinc-500 dark:text-zinc-400">
                        {formatDateTimeInTimezone(
                          e.startAt,
                          organizationTimezone
                        )}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar contacto"
        description={
          deleteTarget
            ? `¿Seguro que deseas archivar el contacto "${deleteTarget.fullName}"? El historial asociado permanecerá resguardado.`
            : ""
        }
        confirmLabel="Eliminar contacto"
        variant="danger"
        isPending={isMutating}
        error={error}
        onClose={() => {
          setError(null);
          setDeleteTarget(null);
        }}
        onConfirm={confirmSoftDelete}
      />
    </div>
  );
}
