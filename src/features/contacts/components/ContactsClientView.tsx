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
  CalendarClock,
  Mail,
  Phone,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserSquare2,
  X,
} from "lucide-react";
import type { ContactRole, Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { shiftIsoDateDays } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  SafeImage,
  SurfaceCard,
  useToast,
  type BadgeVariant,
} from "@/shared/ui";
import {
  getContactHistoryAction,
  quickUpdateContactAction,
  softDeleteContactAction,
  uploadContactAvatarAction,
} from "../actions";
import {
  CONTACT_CATEGORY_LABELS,
  CONTACT_ROLE_LABELS,
  CONTACT_STATUS_LABELS,
  getContactInitials,
  type ContactCategoryFilter,
  type ContactHistoryData,
  type ContactListItem,
  type ContactStatus,
} from "../domain";
import { ContactDetailModal } from "./ContactDetailModal";
import { ContactFormModal } from "./ContactFormModal";

interface ContactsClientViewProps {
  contacts: ContactListItem[];
  agents: Array<{ userId: string; fullName: string }>;
  canWrite: boolean;
  canChatWrite: boolean;
  canUseAi: boolean;
  defaultCurrency: Currency;
  organizationName: string;
  organizationTimezone: string;
  todayIso: string;
}

type SortOption = "newest" | "alpha" | "next_payment";

type OptimisticContactPatch = Partial<
  Pick<
    ContactListItem,
    "status" | "assignedTo" | "assignedAgentName" | "avatarSignedUrl"
  >
>;

const CATEGORY_FILTERS: ContactCategoryFilter[] = [
  "all",
  "purchased",
  "for_sale",
  "rented",
  "for_rent",
];

const ROLE_FILTERS: Array<{ id: "all" | ContactRole; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "lead", label: "Leads" },
  { id: "owner", label: "Propietarios" },
  { id: "tenant", label: "Inquilinos" },
  { id: "buyer", label: "Compradores" },
  { id: "provider", label: "Proveedores" },
];

const STATUS_BADGE_VARIANT: Record<ContactStatus, BadgeVariant> = {
  active: "emerald",
  inactive: "amber",
  archived: "neutral",
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export function ContactsClientView({
  contacts,
  agents,
  canWrite,
  canChatWrite,
  canUseAi,
  defaultCurrency,
  organizationName,
  organizationTimezone,
  todayIso,
}: ContactsClientViewProps) {
  const router = useRouter();
  const toast = useToast();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Filtros y orden (RF-01)
  const [categoryFilter, setCategoryFilter] =
    useState<ContactCategoryFilter>("all");
  const [roleFilter, setRoleFilter] = useState<"all" | ContactRole>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [search, setSearch] = useState("");

  // Estado optimista 0ms (RNF)
  const [optimisticPatches, setOptimisticPatches] = useState<
    Record<string, OptimisticContactPatch>
  >({});
  const [optimisticDeletedIds, setOptimisticDeletedIds] = useState<
    Record<string, true>
  >({});

  // Ventana modal de detalle + historial integrado (RF-02)
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null
  );
  const [historyCache, setHistoryCache] = useState<
    Record<string, ContactHistoryData>
  >({});
  const [historyErrorState, setHistoryErrorState] = useState<{
    contactId: string;
    message: string;
  } | null>(null);
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);

  // Asistente de 3 pasos (RF-03) y confirmaciones
  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactListItem | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<ContactListItem | null>(
    null
  );
  const [uploadingAvatarId, setUploadingAvatarId] = useState<string | null>(
    null
  );
  const [, startMutationTransition] = useTransition();

  const soonThresholdIso = useMemo(
    () => shiftIsoDateDays(todayIso, 7),
    [todayIso]
  );

  // Lista combinada con parches optimistas
  const visibleContacts = useMemo(() => {
    return contacts
      .filter((c) => !optimisticDeletedIds[c.id])
      .map((c) => {
        const patch = optimisticPatches[c.id];
        return patch ? { ...c, ...patch } : c;
      });
  }, [contacts, optimisticPatches, optimisticDeletedIds]);

  // Contadores reales en vivo para Operación y Rol (RF-01)
  const categoryCounts = useMemo(() => {
    const counts: Record<ContactCategoryFilter, number> = {
      all: visibleContacts.length,
      purchased: 0,
      for_sale: 0,
      rented: 0,
      for_rent: 0,
    };
    for (const c of visibleContacts) {
      if (c.categoryTag !== "none") {
        counts[c.categoryTag] += 1;
      }
    }
    return counts;
  }, [visibleContacts]);

  const roleCounts = useMemo(() => {
    const counts: Record<"all" | ContactRole, number> = {
      all: visibleContacts.length,
      lead: 0,
      owner: 0,
      tenant: 0,
      buyer: 0,
      provider: 0,
      other: 0,
    };
    for (const c of visibleContacts) {
      for (const role of c.contactRoles) {
        counts[role] += 1;
      }
    }
    return counts;
  }, [visibleContacts]);

  const hasActiveFilters =
    categoryFilter !== "all" ||
    roleFilter !== "all" ||
    agentFilter !== "all" ||
    sortBy !== "newest" ||
    search.trim().length > 0;

  // Filtrado y ordenamiento en tiempo real
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();

    const filtered = visibleContacts.filter((c) => {
      if (categoryFilter !== "all" && c.categoryTag !== categoryFilter) {
        return false;
      }
      if (roleFilter !== "all" && !c.contactRoles.includes(roleFilter)) {
        return false;
      }
      if (agentFilter === "unassigned" && c.assignedTo !== null) {
        return false;
      }
      if (
        agentFilter !== "all" &&
        agentFilter !== "unassigned" &&
        c.assignedTo !== agentFilter
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          c.fullName,
          c.email,
          c.phone,
          c.nationalId,
          c.instagramHandle,
          c.assignedAgentName,
          ...c.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "newest") return filtered;

    if (sortBy === "alpha") {
      return [...filtered].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, "es", { sensitivity: "base" })
      );
    }

    // "next_payment": quienes tienen próximo pago primero, ordenados por vencimiento más cercano
    return [...filtered].sort((a, b) => {
      const aDue = a.nextDuePayment?.date?.slice(0, 10) ?? null;
      const bDue = b.nextDuePayment?.date?.slice(0, 10) ?? null;
      if (!aDue && !bDue) {
        return a.fullName.localeCompare(b.fullName, "es", {
          sensitivity: "base",
        });
      }
      if (!aDue) return 1;
      if (!bDue) return -1;
      return aDue.localeCompare(bDue);
    });
  }, [
    visibleContacts,
    categoryFilter,
    roleFilter,
    agentFilter,
    search,
    sortBy,
  ]);

  const selectedContact = useMemo(() => {
    if (!selectedContactId) return null;
    return visibleContacts.find((c) => c.id === selectedContactId) ?? null;
  }, [visibleContacts, selectedContactId]);

  const loadContactHistory = useCallback(async (contactId: string) => {
    setLoadingHistoryId(contactId);
    setHistoryErrorState((prev) =>
      prev?.contactId === contactId ? null : prev
    );

    const res = await getContactHistoryAction(contactId);
    setLoadingHistoryId((curr) => (curr === contactId ? null : curr));

    if (!res.ok || !res.data) {
      setHistoryErrorState({
        contactId,
        message: res.error ?? "No se pudo cargar el historial.",
      });
      return;
    }

    const payload = res.data;
    setHistoryCache((prev) => ({ ...prev, [contactId]: payload }));
  }, []);

  function handleOpenContact(contact: ContactListItem) {
    setSelectedContactId(contact.id);
    if (!historyCache[contact.id]) {
      void loadContactHistory(contact.id);
    }
  }

  function clearAllFilters() {
    setCategoryFilter("all");
    setRoleFilter("all");
    setAgentFilter("all");
    setSortBy("newest");
    setSearch("");
  }

  // Atajo `/` para enfocar el buscador local (sin tocar AppShell)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const hasOpenOverlay =
        selectedContactId !== null || formOpen || deleteTarget !== null;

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
  }, [selectedContactId, formOpen, deleteTarget]);

  // Cambio rápido de estado (0ms Optimistic + rollback + Toast)
  function handleQuickStatusChange(
    contact: ContactListItem,
    nextStatus: ContactStatus
  ) {
    if (!canWrite || contact.status === nextStatus) return;

    const prevPatch = optimisticPatches[contact.id];
    setOptimisticPatches((prev) => ({
      ...prev,
      [contact.id]: { ...prev[contact.id], status: nextStatus },
    }));

    startMutationTransition(async () => {
      const res = await quickUpdateContactAction({
        contactId: contact.id,
        status: nextStatus,
      });

      if (!res.ok) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[contact.id] = prevPatch;
          } else {
            delete next[contact.id];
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
        `${contact.fullName} ahora figura como ${CONTACT_STATUS_LABELS[nextStatus]}.`
      );
      router.refresh();
    });
  }

  // Cambio rápido de agente responsable (0ms Optimistic + rollback + Toast)
  function handleQuickAgentChange(
    contact: ContactListItem,
    nextAgentId: string
  ) {
    if (!canWrite) return;
    const normalizedId = nextAgentId.trim() ? nextAgentId : null;
    if (contact.assignedTo === normalizedId) return;

    const prevPatch = optimisticPatches[contact.id];
    const agentName = normalizedId
      ? (agents.find((a) => a.userId === normalizedId)?.fullName ?? null)
      : null;

    setOptimisticPatches((prev) => ({
      ...prev,
      [contact.id]: {
        ...prev[contact.id],
        assignedTo: normalizedId,
        assignedAgentName: agentName,
      },
    }));

    startMutationTransition(async () => {
      const res = await quickUpdateContactAction({
        contactId: contact.id,
        assignedTo: normalizedId,
      });

      if (!res.ok) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[contact.id] = prevPatch;
          } else {
            delete next[contact.id];
          }
          return next;
        });
        toast.error(
          "No se pudo cambiar el responsable",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success(
        "Responsable actualizado",
        agentName
          ? `Asignado a ${agentName}.`
          : "Quedó sin agente asignado (gestión del broker)."
      );
      router.refresh();
    });
  }

  // Subida/cambio de foto de avatar desde la ventana de detalle
  async function handleAvatarUpload(
    contactId: string,
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    if (!canWrite || uploadingAvatarId !== null) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const prevPatch = optimisticPatches[contactId];
    const previewUrl = URL.createObjectURL(file);

    setUploadingAvatarId(contactId);
    setOptimisticPatches((prev) => ({
      ...prev,
      [contactId]: { ...prev[contactId], avatarSignedUrl: previewUrl },
    }));

    try {
      const formData = new FormData();
      formData.append("contactId", contactId);
      formData.append("file", file);
      const res = await uploadContactAvatarAction(formData);

      if (!res.ok) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          if (prevPatch) {
            next[contactId] = prevPatch;
          } else {
            delete next[contactId];
          }
          return next;
        });
        toast.error(
          "No se pudo subir la foto",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      if (res.data?.signedUrl) {
        setOptimisticPatches((prev) => ({
          ...prev,
          [contactId]: {
            ...prev[contactId],
            avatarSignedUrl: res.data?.signedUrl ?? null,
          },
        }));
      }

      toast.success("Foto actualizada");
      router.refresh();
    } finally {
      URL.revokeObjectURL(previewUrl);
      setUploadingAvatarId(null);
    }
  }

  // Soft delete en 0ms optimista con rollback + Toast
  function confirmSoftDeleteContact() {
    if (!canWrite || !deleteTarget) return;

    const target = deleteTarget;
    setDeleteTarget(null);
    if (selectedContactId === target.id) {
      setSelectedContactId(null);
    }
    setOptimisticDeletedIds((prev) => ({ ...prev, [target.id]: true }));

    startMutationTransition(async () => {
      const res = await softDeleteContactAction(target.id);
      if (!res.ok) {
        setOptimisticDeletedIds((prev) => {
          const next = { ...prev };
          delete next[target.id];
          return next;
        });
        toast.error(
          "No se pudo eliminar el contacto",
          res.error ?? "Intenta nuevamente."
        );
        return;
      }

      toast.success("Contacto eliminado", target.fullName);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      {/* Cabecera editorial Gest v2 */}
      <PageHeader
        kicker={`Agenda de clientes · ${organizationName}`}
        title="Contactos"
        subtitle="Propietarios, inquilinos, leads y compradores en un directorio claro, sin duplicados."
        actions={
          <>
            {canUseAi ? (
              <Button
                variant="ai"
                onClick={() =>
                  openGestAiCopilot(
                    "Quiero registrar un nuevo contacto en mi agenda: "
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
                  setEditingContact(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Nuevo contacto
              </Button>
            ) : null}
          </>
        }
      />

      {/* Chips horizontales desplazables en móvil y tablet (<xl) con contadores reales */}
      <div className="space-y-2 xl:hidden">
        <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1">
          {CATEGORY_FILTERS.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]",
                  active
                    ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{CONTACT_CATEGORY_LABELS[cat]}</span>
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    active
                      ? "text-white/85 dark:text-[#090A0A]/80"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  {categoryCounts[cat]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
          {ROLE_FILTERS.map((rf) => {
            const active = roleFilter === rf.id;
            return (
              <button
                key={rf.id}
                type="button"
                onClick={() => setRoleFilter(rf.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-[0.97]",
                  active
                    ? "border border-emerald-500/40 bg-emerald-500/14 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-400/14 dark:text-emerald-300"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{rf.label}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-75">
                  {roleCounts[rf.id]}
                </span>
              </button>
            );
          })}

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <RotateCcw className="h-3 w-3" />
              Limpiar filtros
            </button>
          ) : null}
        </div>
      </div>

      {/* Layout limpio de 2 zonas: Sub-barra compacta + Grilla amplia */}
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        {/* RF-01: Sub-barra lateral de filtros (Desktop xl+) */}
        <aside className="hidden space-y-4 xl:sticky xl:top-6 xl:block xl:w-[224px] xl:shrink-0">
          <SurfaceCard padding="sm" className="space-y-3">
            <div className="flex items-center justify-between px-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Operación
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Limpiar
                </button>
              ) : null}
            </div>

            <nav aria-label="Filtrar por operación" className="space-y-1">
              {CATEGORY_FILTERS.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.98]",
                      active
                        ? "bg-emerald-600 text-white shadow-[var(--accent-glow)] dark:bg-emerald-400 dark:text-[#090A0A]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <span className="truncate">
                      {CONTACT_CATEGORY_LABELS[cat]}
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        active
                          ? "text-white/90 dark:text-[#090A0A]/80"
                          : "text-[var(--text-muted)]"
                      )}
                    >
                      {categoryCounts[cat]}
                    </span>
                  </button>
                );
              })}
            </nav>
          </SurfaceCard>

          <SurfaceCard padding="sm" className="space-y-2.5">
            <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Rol
            </p>
            <nav aria-label="Filtrar por rol" className="space-y-1">
              {ROLE_FILTERS.map((rf) => {
                const active = roleFilter === rf.id;
                return (
                  <button
                    key={rf.id}
                    type="button"
                    onClick={() => setRoleFilter(rf.id)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-2xl px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98]",
                      active
                        ? "bg-emerald-500/14 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <span className="truncate">{rf.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {roleCounts[rf.id]}
                    </span>
                  </button>
                );
              })}
            </nav>
          </SurfaceCard>
        </aside>

        {/* Área principal amplia: Buscador + Filtros operativos + Grilla de contactos */}
        <section className="min-w-0 flex-1 space-y-4">
          <SurfaceCard padding="sm" className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre, teléfono, correo, DNI o etiqueta..."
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
              <span className="hidden items-center text-[var(--text-muted)] sm:inline-flex">
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </span>

              {/* Filtro por agente */}
              <select
                aria-label="Filtrar por agente responsable"
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                className="h-8 max-w-[190px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="all">Todos los agentes</option>
                <option value="unassigned">Sin asignar (broker)</option>
                {agents.map((agent) => (
                  <option key={agent.userId} value={agent.userId}>
                    {agent.fullName}
                  </option>
                ))}
              </select>

              {/* Orden */}
              <select
                aria-label="Ordenar contactos"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 text-[11px] font-medium text-[var(--text-primary)] focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="newest">Más recientes</option>
                <option value="alpha">A – Z</option>
                <option value="next_payment">Con próximo pago</option>
              </select>

              <div className="ml-auto flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {filteredContacts.length} de {visibleContacts.length}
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

          {/* Grilla amplia responsiva de tarjetas compactas (2 a 3 columnas desktop, 1 móvil) */}
          {filteredContacts.length === 0 ? (
            <EmptyState
              icon={<UserSquare2 className="h-5 w-5" />}
              title={
                hasActiveFilters
                  ? "No encontramos contactos con esos filtros"
                  : "Todavía no cargaste contactos"
              }
              description={
                hasActiveFilters
                  ? "Prueba limpiando los filtros o buscando por otro nombre, teléfono o etiqueta."
                  : canWrite
                    ? "Agrega tu primer propietario, inquilino o lead en segundos."
                    : "Cuando se registren clientes en tu inmobiliaria aparecerán aquí."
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
                      setEditingContact(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nuevo contacto
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
              {filteredContacts.map((contact) => {
                const initials = getContactInitials(contact.fullName);
                const due = contact.nextDuePayment;
                const dueIso = due?.date?.slice(0, 10) ?? "";
                const isOverdue =
                  Boolean(due) &&
                  (due!.status === "overdue" ||
                    (Boolean(dueIso) && dueIso < todayIso));
                const isDueSoon =
                  Boolean(due) &&
                  !isOverdue &&
                  Boolean(dueIso) &&
                  dueIso <= soonThresholdIso;

                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => handleOpenContact(contact)}
                    className="group flex min-w-0 flex-col justify-between gap-3.5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-[0_1px_2px_rgba(12,15,14,0.03)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]/45 active:scale-[0.99] dark:shadow-none"
                  >
                    {/* Cabecera de tarjeta: Avatar + Nombre + Estado */}
                    <div className="flex min-w-0 items-start gap-3">
                      <SafeImage
                        src={contact.avatarSignedUrl}
                        alt={contact.fullName}
                        className="h-11 w-11 shrink-0 rounded-2xl object-cover ring-1 ring-inset ring-[var(--border-subtle)]"
                        fallback={
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/12 dark:text-emerald-300">
                            {initials}
                          </div>
                        }
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)] group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                            {contact.fullName}
                          </h3>
                          <Badge
                            variant={STATUS_BADGE_VARIANT[contact.status]}
                            className="shrink-0"
                          >
                            {CONTACT_STATUS_LABELS[contact.status]}
                          </Badge>
                        </div>

                        {/* Pills de rol */}
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {contact.contactRoles.map((role) => (
                            <span
                              key={role}
                              className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300"
                            >
                              {CONTACT_ROLE_LABELS[role]}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Datos de contacto truncados */}
                    <div className="space-y-1 text-xs text-[var(--text-secondary)]">
                      {contact.phone ? (
                        <p className="flex min-w-0 items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate font-mono text-[11px]">
                            {contact.phone}
                          </span>
                        </p>
                      ) : null}

                      {contact.email ? (
                        <p className="flex min-w-0 items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <span className="truncate text-[11px]">
                            {contact.email}
                          </span>
                        </p>
                      ) : null}

                      {!contact.phone && !contact.email ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {contact.assignedAgentName
                            ? `Atiende: ${contact.assignedAgentName}`
                            : "Abrir ficha para ver detalles"}
                        </p>
                      ) : null}
                    </div>

                    {/* Píldora discreta si tiene próximo pago o vencimiento */}
                    {due ? (
                      <div
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-[11px] ring-1 ring-inset",
                          isOverdue
                            ? "bg-red-500/10 text-red-700 ring-red-500/25 dark:text-red-300"
                            : isDueSoon
                              ? "bg-amber-500/10 text-amber-800 ring-amber-500/25 dark:text-amber-300"
                              : "bg-[var(--bg-inset)] text-[var(--text-secondary)] ring-[var(--border-subtle)]"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 font-medium">
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {isOverdue ? "Vencido" : "Próximo pago"} ·{" "}
                            <span className="font-mono tabular-nums">
                              {dueIso || "—"}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums">
                          {formatMoney(due.amount, due.currency)}
                        </span>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Ventana emergente dedicada de Contacto (RF-02) */}
      {selectedContact ? (
        <ContactDetailModal
          key={selectedContact.id}
          contact={selectedContact}
          open={Boolean(selectedContact)}
          preventClose={Boolean(deleteTarget)}
          onClose={() => {
            if (!deleteTarget) {
              setSelectedContactId(null);
            }
          }}
          agents={agents}
          canWrite={canWrite}
          canChatWrite={canChatWrite}
          organizationTimezone={organizationTimezone}
          todayIso={todayIso}
          historyData={historyCache[selectedContact.id] ?? null}
          historyError={
            historyErrorState?.contactId === selectedContact.id
              ? historyErrorState.message
              : null
          }
          loadingHistory={loadingHistoryId === selectedContact.id}
          uploadingAvatar={uploadingAvatarId === selectedContact.id}
          onUploadAvatar={handleAvatarUpload}
          onQuickStatusChange={handleQuickStatusChange}
          onQuickAgentChange={handleQuickAgentChange}
          onEdit={(contactToEdit) => {
            setSelectedContactId(null);
            setEditingContact(contactToEdit);
            setFormOpen(true);
          }}
          onRequestDelete={(contactToDelete) => {
            setDeleteTarget(contactToDelete);
          }}
        />
      ) : null}

      {/* Asistente guiado de 3 pasos (RF-03) */}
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
          canUseAi={canUseAi}
          onSaved={(savedId) => {
            if (savedId) {
              setOptimisticPatches((prev) => {
                if (!prev[savedId]) return prev;
                const next = { ...prev };
                delete next[savedId];
                return next;
              });
              void loadContactHistory(savedId);
            }
          }}
        />
      ) : null}

      {/* Confirmación de eliminación lógica */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmSoftDeleteContact}
        title="¿Eliminar este contacto?"
        description={
          deleteTarget
            ? `“${deleteTarget.fullName}” dejará de figurar en tu directorio activo. Su historial financiero y contratos previos se conservarán.`
            : ""
        }
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        variant="danger"
      />
    </div>
  );
}
