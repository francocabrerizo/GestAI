"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import type { ContactRole, Currency } from "@/shared/db/types";
import { InlineAlert, Modal } from "@/shared/ui";
import { createContactAction, updateContactAction } from "../actions";
import { CONTACT_ROLE_LABELS, type ContactListItem } from "../domain";

interface ContactFormModalProps {
  open: boolean;
  onClose: () => void;
  editingContact: ContactListItem | null;
  agents: Array<{ userId: string; fullName: string }>;
  defaultCurrency: Currency;
}

const ALL_ROLES: ContactRole[] = [
  "lead",
  "owner",
  "tenant",
  "buyer",
  "provider",
  "other",
];

function toNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function ContactFormModal({
  open,
  onClose,
  editingContact,
  agents,
  defaultCurrency,
}: ContactFormModalProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState(editingContact?.fullName ?? "");
  const [email, setEmail] = useState(editingContact?.email ?? "");
  const [phone, setPhone] = useState(editingContact?.phone ?? "");
  const [whatsappId, setWhatsappId] = useState(
    editingContact?.whatsappId ?? ""
  );
  const [instagramHandle, setInstagramHandle] = useState(
    editingContact?.instagramHandle ?? ""
  );
  const [nationalId, setNationalId] = useState(
    editingContact?.nationalId ?? ""
  );
  const [birthDate, setBirthDate] = useState(editingContact?.birthDate ?? "");
  const [contactRoles, setContactRoles] = useState<ContactRole[]>(
    editingContact?.contactRoles ?? ["lead"]
  );
  const [categoryTag, setCategoryTag] = useState<ContactListItem["categoryTag"]>(
    editingContact?.categoryTag ?? "none"
  );
  const [status, setStatus] = useState<ContactListItem["status"]>(
    editingContact?.status ?? "active"
  );
  const [assignedTo, setAssignedTo] = useState(
    editingContact?.assignedTo ?? ""
  );
  const [budgetMin, setBudgetMin] = useState(
    editingContact?.budgetMin !== null && editingContact?.budgetMin !== undefined
      ? String(editingContact.budgetMin)
      : ""
  );
  const [budgetMax, setBudgetMax] = useState(
    editingContact?.budgetMax !== null && editingContact?.budgetMax !== undefined
      ? String(editingContact.budgetMax)
      : ""
  );
  const [currency, setCurrency] = useState<Currency>(
    editingContact?.currency ?? defaultCurrency
  );
  const [tagsRaw, setTagsRaw] = useState(
    (editingContact?.tags ?? []).join(", ")
  );
  const [notes, setNotes] = useState(editingContact?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) return null;

  function toggleRole(role: ContactRole) {
    setContactRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    setError(null);

    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      fullName,
      email: email || undefined,
      phone: phone || undefined,
      whatsappId: whatsappId || undefined,
      instagramHandle: instagramHandle || undefined,
      nationalId: nationalId || undefined,
      birthDate: birthDate || undefined,
      contactRoles,
      categoryTag,
      status,
      sourceChannel: "manual" as const,
      assignedTo: assignedTo || null,
      budgetMin: toNullableNumber(budgetMin),
      budgetMax: toNullableNumber(budgetMax),
      currency,
      tags,
      notes: notes || undefined,
    };

    startTransition(async () => {
      const res = editingContact
        ? await updateContactAction({
            ...payload,
            contactId: editingContact.id,
          })
        : await createContactAction(payload);

      if (!res.ok) {
        setError(res.error ?? "No se pudo guardar el contacto.");
        return;
      }

      router.refresh();
      onClose();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingContact ? "Editar contacto" : "Nuevo contacto 360°"}
      subtitle="Una misma persona puede combinar múltiples roles sin duplicarse."
      maxWidth="2xl"
      preventClose={isPending}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <InlineAlert
            variant="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Nombre completo
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={isPending}
                placeholder="Ej. Carolina Méndez"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Correo electrónico
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isPending}
                placeholder="carolina@correo.com"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Roles múltiples ({contactRoles.length} seleccionados)
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_ROLES.map((role) => {
                const active = contactRoles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    disabled={isPending}
                    onClick={() => toggleRole(role)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                      active
                        ? "bg-emerald-500 font-semibold text-zinc-950"
                        : "border border-zinc-200/80 bg-[#F7F9F8] text-zinc-600 hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-300"
                    }`}
                  >
                    {CONTACT_ROLE_LABELS[role]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Teléfono / WhatsApp
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={isPending}
                placeholder="+54 9 11 5555-1234"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                DNI / ID Nacional
              </label>
              <input
                type="text"
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                disabled={isPending}
                placeholder="34.123.456"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Fecha de nacimiento
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 font-mono text-xs text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Categoría de operación
              </label>
              <select
                value={categoryTag}
                onChange={(e) =>
                  setCategoryTag(
                    e.target.value as ContactListItem["categoryTag"]
                  )
                }
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="none">General</option>
                <option value="purchased">Compradas</option>
                <option value="for_sale">En venta</option>
                <option value="rented">Alquiladas</option>
                <option value="for_rent">En alquiler</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Estado
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as ContactListItem["status"])
                }
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="active">Activo</option>
                <option value="inactive">Inactivo</option>
                <option value="archived">Archivado</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Agente asignado
              </label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="">Sin asignar</option>
                {agents.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Presupuesto mín.
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Presupuesto máx.
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                disabled={isPending}
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              >
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                WhatsApp ID
              </label>
              <input
                type="text"
                value={whatsappId}
                onChange={(e) => setWhatsappId(e.target.value)}
                disabled={isPending}
                placeholder="5491155551234"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 font-mono text-xs text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Instagram
              </label>
              <input
                type="text"
                value={instagramHandle}
                onChange={(e) => setInstagramHandle(e.target.value)}
                disabled={isPending}
                placeholder="@usuario"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Etiquetas (separadas por coma)
              </label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                disabled={isPending}
                placeholder="VIP, Crédito, Palermo"
                className="h-10 w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] px-3.5 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Notas
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isPending}
              placeholder="Preferencias, horarios de contacto, garantías..."
              className="w-full rounded-2xl border border-zinc-200/80 bg-[#F7F9F8] p-3 text-sm text-zinc-950 focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.08] dark:bg-[#090A0A] dark:text-zinc-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-200/70 pt-4 dark:border-white/[0.06]">
            <button
              type="button"
              disabled={isPending}
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-full border border-zinc-200/80 px-4 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.06]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || contactRoles.length === 0}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-emerald-500 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {isPending
                ? "Guardando..."
                : editingContact
                  ? "Guardar cambios"
                  : "Crear contacto"}
            </button>
          </div>
        </form>
    </Modal>
  );
}
