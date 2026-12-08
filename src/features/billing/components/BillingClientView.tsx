"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import type { Currency } from "@/shared/db/types";
import { cn } from "@/shared/lib/cn";
import { openGestAiCopilot } from "@/shared/lib/copilot-events";
import { formatDateTimeInTimezone } from "@/shared/lib/dates";
import { formatMoney } from "@/shared/lib/format";
import { sanitizeExternalHttpUrl } from "@/shared/lib/safe-links";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  Modal,
} from "@/shared/ui";
import {
  createFinancialEntryAction,
  getFinancialEntryDocumentUrlAction,
  updateFinancialEntryStatusAction,
  uploadFinancialReceiptAction,
} from "../actions";
import {
  ENTRY_TYPE_DEFAULT_DIRECTION,
  ENTRY_TYPE_LABELS,
  FINANCIAL_STATUS_META,
  summarizeBillingByCurrency,
  type BillingWorkspaceData,
  type FinancialDirection,
  type FinancialEntryType,
  type FinancialStatus,
} from "../domain";

interface BillingClientViewProps {
  data: BillingWorkspaceData;
  canUseAi: boolean;
}

export function BillingClientView({ data, canUseAi }: BillingClientViewProps) {
  const router = useRouter();
  const [currencyFilter, setCurrencyFilter] = useState<Currency | "all">("all");
  const [statusFilter, setStatusFilter] = useState<FinancialStatus | "all">(
    "all"
  );
  const [typeFilter, setTypeFilter] = useState<FinancialEntryType | "all">(
    "all"
  );
  const [monthFilter, setMonthFilter] = useState("");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openingDocKey, setOpeningDocKey] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Create form state
  const [entryType, setEntryType] = useState<FinancialEntryType>("rent_income");
  const [direction, setDirection] = useState<FinancialDirection>("inflow");
  const [status, setStatus] = useState<FinancialStatus>("paid");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>(data.defaultCurrency);
  const [periodMonth, setPeriodMonth] = useState(() => data.currentMonthIso);
  const [dueDate, setDueDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Transferencia");
  const [description, setDescription] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [contactId, setContactId] = useState("");

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.entries.filter((entry) => {
      if (currencyFilter !== "all" && entry.currency !== currencyFilter) {
        return false;
      }
      if (statusFilter !== "all" && entry.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && entry.entryType !== typeFilter) {
        return false;
      }
      if (monthFilter) {
        const refMonth = (entry.periodMonth ?? entry.createdAt).slice(0, 7);
        if (refMonth !== monthFilter) return false;
      }
      if (q) {
        const hay = [
          entry.description,
          entry.propertyTitle,
          entry.contactName,
          entry.paymentMethod,
          ENTRY_TYPE_LABELS[entry.entryType],
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    data.entries,
    currencyFilter,
    statusFilter,
    typeFilter,
    monthFilter,
    search,
  ]);

  const hasActiveFilters = Boolean(
    currencyFilter !== "all" ||
      statusFilter !== "all" ||
      typeFilter !== "all" ||
      monthFilter ||
      search.trim()
  );

  const totals = useMemo(
    () =>
      hasActiveFilters
        ? summarizeBillingByCurrency(filteredEntries)
        : data.totalsByCurrency,
    [hasActiveFilters, filteredEntries, data.totalsByCurrency]
  );

  async function handleOpenDocument(
    entryId: string,
    kind: "receipt" | "settlement_pdf"
  ) {
    const key = `${entryId}:${kind}`;
    if (openingDocKey) return;
    setError(null);
    setOpeningDocKey(key);
    try {
      const res = await getFinancialEntryDocumentUrlAction({ entryId, kind });
      const safeUrl = sanitizeExternalHttpUrl(res.url);
      if (!res.ok || !safeUrl) {
        setError(res.error ?? "No se pudo abrir el documento.");
        return;
      }
      window.open(safeUrl, "_blank", "noopener,noreferrer");
    } catch {
      setError("No se pudo abrir el documento privado.");
    } finally {
      setOpeningDocKey(null);
    }
  }

  function handleEntryTypeChange(nextType: FinancialEntryType) {
    setEntryType(nextType);
    setDirection(ENTRY_TYPE_DEFAULT_DIRECTION[nextType]);
  }

  function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending) return;
    setError(null);

    startTransition(async () => {
      const res = await createFinancialEntryAction({
        entryType,
        direction,
        status,
        amount,
        currency,
        periodMonth: periodMonth || undefined,
        dueDate: dueDate || undefined,
        paymentMethod: paymentMethod || undefined,
        description,
        propertyId: propertyId || undefined,
        contactId: contactId || undefined,
      });

      if (!res.ok) {
        setError(res.error ?? "No se pudo registrar el movimiento.");
        return;
      }

      setAmount("");
      setDescription("");
      setModalOpen(false);
      router.refresh();
    });
  }

  function handleStatusChange(entryId: string, nextStatus: FinancialStatus) {
    if (isPending) return;
    setError(null);
    startTransition(async () => {
      const res = await updateFinancialEntryStatusAction({
        entryId,
        status: nextStatus,
      });
      if (!res.ok) {
        setError(res.error ?? "No se pudo actualizar el estado.");
        return;
      }
      setCancelTarget(null);
      router.refresh();
    });
  }

  function handleReceiptUpload(entryId: string, file: File | null) {
    if (!file || isPending) return;
    setError(null);
    const fd = new FormData();
    fd.append("entryId", entryId);
    fd.append("file", file);

    startTransition(async () => {
      const res = await uploadFinancialReceiptAction(fd);
      if (!res.ok) {
        setError(res.error ?? "No se pudo subir el comprobante.");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Facturación y Caja
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Libro centralizado de ingresos, comisiones, liquidaciones a
            propietarios, costos de mantenimiento y comprobantes privados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUseAi ? (
            <Button
              variant="ai"
              onClick={() =>
                openGestAiCopilot(
                  "Analiza el estado actual de facturación, ingresos/egresos por moneda y cobros pendientes."
                )
              }
            >
              <Sparkles className="h-3.5 w-3.5" />
              Gestionar facturación con Gest AI
            </Button>
          ) : null}

          {data.canWrite ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setModalOpen(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Nuevo movimiento
            </button>
          ) : null}
        </div>
      </header>

      {/* Currency-separated KPIs (never mixing USD & ARS) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Ingresos cobrados (USD)
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
            {formatMoney(totals.USD.inflowPaid, "USD")}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Egresos USD: {formatMoney(totals.USD.outflowPaid, "USD")}
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Ingresos cobrados (ARS)
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
            {formatMoney(totals.ARS.inflowPaid, "ARS")}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Egresos ARS: {formatMoney(totals.ARS.outflowPaid, "ARS")}
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Balance neto cobrado
          </p>
          <p className="mt-2 font-mono text-lg font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
            {formatMoney(totals.USD.netBalance, "USD")}
          </p>
          <p className="mt-0.5 font-mono text-sm text-zinc-600 tabular-nums dark:text-zinc-300">
            {formatMoney(totals.ARS.netBalance, "ARS")}
          </p>
        </div>

        <div className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
          <p className="text-xs font-medium text-zinc-500">
            Pendientes / Vencidos
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-amber-600 tabular-nums dark:text-amber-400">
            {totals.USD.pendingCount + totals.ARS.pendingCount}
          </p>
          <p className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatMoney(totals.USD.pendingAmount, "USD")} ·{" "}
            {formatMoney(totals.ARS.pendingAmount, "ARS")}
          </p>
        </div>
      </div>

      {/* Filters */}
      <section className="flex flex-wrap items-center gap-2 rounded-3xl border border-zinc-200/70 bg-white p-4 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar concepto, propiedad o contacto..."
            className="h-9 w-full rounded-full border border-zinc-200/80 bg-[#F7F9F8] pl-8 pr-3 text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
          />
        </div>

        <select
          aria-label="Filtrar moneda"
          value={currencyFilter}
          onChange={(e) =>
            setCurrencyFilter(e.target.value as Currency | "all")
          }
          className="h-9 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
        >
          <option value="all">Todas las monedas</option>
          <option value="USD">USD</option>
          <option value="ARS">ARS</option>
        </select>

        <select
          aria-label="Filtrar estado"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as FinancialStatus | "all")
          }
          className="h-9 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
        >
          <option value="all">Todos los estados</option>
          <option value="paid">Pagado</option>
          <option value="pending">Pendiente</option>
          <option value="overdue">Vencido</option>
          <option value="canceled">Anulado</option>
        </select>

        <select
          aria-label="Filtrar tipo"
          value={typeFilter}
          onChange={(e) =>
            setTypeFilter(e.target.value as FinancialEntryType | "all")
          }
          className="h-9 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
        >
          <option value="all">Todos los tipos</option>
          {(Object.keys(ENTRY_TYPE_LABELS) as FinancialEntryType[]).map((k) => (
            <option key={k} value={k}>
              {ENTRY_TYPE_LABELS[k]}
            </option>
          ))}
        </select>

        <input
          type="month"
          aria-label="Filtrar mes"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="h-9 rounded-full border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-700 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-200"
        />
      </section>

      {error && !modalOpen && !cancelTarget ? (
        <InlineAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      {/* Ledger list (responsive cards, zero horizontal table scroll!) */}
      <section className="rounded-3xl border border-zinc-200/70 bg-white p-5 dark:border-white/[0.06] dark:bg-[#111313]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
            Movimientos registrados ({filteredEntries.length}
            {!hasActiveFilters && data.totalEntriesCount > data.entries.length
              ? ` de ${data.totalEntriesCount}`
              : ""}
            )
          </h2>
        </div>

        {filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-5 w-5" />}
            title="Sin movimientos con los filtros actuales"
            description="Registra un cobro, gasto o genera una liquidación mensual desde Alquileres."
          />
        ) : (
          <div className="space-y-2.5">
            {filteredEntries.map((entry) => {
              const statusMeta = FINANCIAL_STATUS_META[entry.status];
              const isInflow = entry.direction === "inflow";
              const displayAmount =
                entry.entryType === "owner_settlement" &&
                entry.netAmount !== null
                  ? entry.netAmount
                  : entry.amount;

              return (
                <article
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-200/70 bg-[#F7F9F8]/70 p-4 dark:border-white/[0.06] dark:bg-[#090A0A]/70"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div
                      className={cn(
                        "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl",
                        isInflow
                          ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                          : "bg-zinc-200/80 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300"
                      )}
                    >
                      {isInflow ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                          {entry.description ||
                            ENTRY_TYPE_LABELS[entry.entryType]}
                        </span>
                        <span className="rounded-full border border-zinc-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300">
                          {ENTRY_TYPE_LABELS[entry.entryType]}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            statusMeta.badgeClass
                          )}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        {entry.propertyTitle ? (
                          <span>Propiedad: {entry.propertyTitle}</span>
                        ) : null}
                        {entry.contactName ? (
                          <span>Contacto: {entry.contactName}</span>
                        ) : null}
                        {entry.periodMonth ? (
                          <span className="font-mono">
                            Período: {entry.periodMonth.slice(0, 7)}
                          </span>
                        ) : null}
                        {entry.paymentMethod ? (
                          <span>Medio: {entry.paymentMethod}</span>
                        ) : null}
                        <span className="font-mono text-[11px]">
                          {formatDateTimeInTimezone(
                            entry.createdAt,
                            data.organizationTimezone
                          )}
                        </span>
                      </div>

                      {entry.entryType === "owner_settlement" ? (
                        <p className="mt-1 font-mono text-[11px] text-zinc-500">
                          Bruto {formatMoney(entry.amount, entry.currency)} −
                          Comisión{" "}
                          {formatMoney(
                            entry.commissionAmount ?? 0,
                            entry.currency
                          )}{" "}
                          − Gastos{" "}
                          {formatMoney(
                            entry.deductionsAmount ?? 0,
                            entry.currency
                          )}{" "}
                          = Neto {formatMoney(displayAmount, entry.currency)}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Right amount & actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "font-mono text-base font-semibold tabular-nums",
                        isInflow
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-zinc-900 dark:text-zinc-100"
                      )}
                    >
                      {isInflow ? "+" : "-"}
                      {formatMoney(displayAmount, entry.currency)}
                    </span>

                    {entry.hasSettlementPdf ? (
                      <button
                        type="button"
                        disabled={openingDocKey !== null}
                        onClick={() =>
                          handleOpenDocument(entry.id, "settlement_pdf")
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                      >
                        {openingDocKey === `${entry.id}:settlement_pdf` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        PDF Liquidación
                      </button>
                    ) : null}

                    {entry.hasReceipt ? (
                      <button
                        type="button"
                        disabled={openingDocKey !== null}
                        onClick={() => handleOpenDocument(entry.id, "receipt")}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-3 text-[11px] font-medium text-zinc-700 hover:border-emerald-500/40 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-200"
                      >
                        {openingDocKey === `${entry.id}:receipt` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        Comprobante
                      </button>
                    ) : data.canWrite ? (
                      <label
                        className={cn(
                          "inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-3 text-[11px] font-medium text-zinc-600 transition-colors hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#111313] dark:text-zinc-300",
                          isPending && "pointer-events-none opacity-50"
                        )}
                      >
                        <Upload className="h-3 w-3" />
                        Adjuntar
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          disabled={isPending}
                          className="hidden"
                          onChange={(e) => {
                            const selected = e.target.files?.[0] ?? null;
                            e.target.value = "";
                            handleReceiptUpload(entry.id, selected);
                          }}
                        />
                      </label>
                    ) : null}

                    {data.canWrite &&
                    (entry.status === "pending" ||
                      entry.status === "overdue") ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleStatusChange(entry.id, "paid")}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500 px-3 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Marcar pagado
                      </button>
                    ) : null}

                    {data.canWrite && entry.status !== "canceled" ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          setError(null);
                          setCancelTarget({
                            id: entry.id,
                            label:
                              entry.description ||
                              ENTRY_TYPE_LABELS[entry.entryType],
                          });
                        }}
                        aria-label="Anular movimiento"
                        title="Anular movimiento"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-500/20 text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Nuevo movimiento */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setError(null);
          setModalOpen(false);
        }}
        title="Registrar movimiento financiero"
        maxWidth="xl"
        preventClose={isPending}
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          {error ? (
            <InlineAlert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Tipo de movimiento
              </label>
              <select
                value={entryType}
                onChange={(e) =>
                  handleEntryTypeChange(e.target.value as FinancialEntryType)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                {(
                  Object.keys(ENTRY_TYPE_LABELS) as FinancialEntryType[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {ENTRY_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Estado
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as FinancialStatus)
                }
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="paid">Pagado</option>
                <option value="pending">Pendiente</option>
                <option value="overdue">Vencido</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Monto *
              </label>
              <input
                type="number"
                required
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Ej. 450000"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Período (mes)
              </label>
              <input
                type="month"
                value={periodMonth}
                onChange={(e) => setPeriodMonth(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-2.5 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Concepto / Descripción *
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Honorarios reserva Depto Belgrano"
              className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Propiedad (opcional)
              </label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Ninguna</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Contacto (opcional)
              </label>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Ninguno</option>
                {data.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Medio de pago
              </label>
              <input
                type="text"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                placeholder="Transferencia, Efectivo, Cheque..."
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Vencimiento (opcional)
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                setError(null);
                setModalOpen(false);
              }}
              className="h-10 rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || !amount || description.trim().length < 2}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              {isPending ? "Guardando..." : "Guardar movimiento"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Anular movimiento financiero"
        description={
          cancelTarget
            ? `¿Seguro que deseas anular "${cancelTarget.label}"? El registro permanecerá en el historial contable como Anulado y dejará de sumar en el balance.`
            : ""
        }
        confirmLabel="Anular movimiento"
        variant="danger"
        isPending={isPending}
        error={error}
        onClose={() => {
          setError(null);
          setCancelTarget(null);
        }}
        onConfirm={() => {
          if (cancelTarget) {
            handleStatusChange(cancelTarget.id, "canceled");
          }
        }}
      />
    </div>
  );
}
