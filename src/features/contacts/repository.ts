import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { normalizeCurrency } from "@/shared/db/types";
import {
  deleteAsset,
  getSignedAssetUrl,
  uploadAsset,
} from "@/shared/storage";
import {
  computeAgeFromBirthDate,
  normalizeContactRoles,
  type ContactHistoryData,
  type ContactListItem,
  type ContactPaymentSnapshot,
  type RecentContactMessage,
} from "./domain";
import type { CreateContactInput, UpdateContactInput } from "./schema";

const ALLOWED_AVATAR_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

async function safeSignAvatar(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    return await getSignedAssetUrl(path, { expiresInSeconds: 60 * 30 });
  } catch {
    return null;
  }
}

export async function listContactAgents(
  organizationId: string
): Promise<Array<{ userId: string; fullName: string }>> {
  const supabase = await createServerSupabaseClient();
  const { data: members } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("is_active", true);

  const ids = (members ?? []).map((m) => m.user_id);
  if (ids.length === 0) return [];

  const { data: users } = await supabase
    .from("users")
    .select("id, full_name")
    .in("id", ids)
    .order("full_name", { ascending: true });

  return (users ?? []).map((u) => ({ userId: u.id, fullName: u.full_name }));
}

export async function listOrganizationContacts(
  organizationId: string
): Promise<ContactListItem[]> {
  const supabase = await createServerSupabaseClient();

  const [contactsRes, financialRes, conversationsRes] = await Promise.all([
    supabase
      .from("contacts")
      .select("*")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("financial_entries")
      .select(
        "contact_id, status, amount, currency, due_date, paid_at, period_month"
      )
      .eq("organization_id", organizationId)
      .not("contact_id", "is", null)
      .order("due_date", { ascending: true }),
    supabase
      .from("conversations")
      .select("id, contact_id, last_message_at")
      .eq("organization_id", organizationId)
      .order("last_message_at", { ascending: false, nullsFirst: false }),
  ]);

  if (contactsRes.error) {
    throw new Error(
      `No se pudieron cargar los contactos: ${contactsRes.error.message}`
    );
  }

  const contacts = contactsRes.data ?? [];
  const agentIds = Array.from(
    new Set(
      contacts
        .map((c) => c.assigned_to)
        .filter((id): id is string => Boolean(id))
    )
  );

  const usersRes =
    agentIds.length > 0
      ? await supabase.from("users").select("id, full_name").in("id", agentIds)
      : { data: [] };

  const agentMap = new Map((usersRes.data ?? []).map((u) => [u.id, u.full_name]));

  const lastPaidByContact = new Map<string, ContactPaymentSnapshot>();
  const nextDueByContact = new Map<string, ContactPaymentSnapshot>();

  for (const row of financialRes.data ?? []) {
    if (!row.contact_id) continue;
    if (row.status === "paid") {
      const paidDate = row.paid_at ?? row.due_date ?? row.period_month ?? "";
      const prev = lastPaidByContact.get(row.contact_id);
      if (!prev || paidDate > prev.date) {
        lastPaidByContact.set(row.contact_id, {
          amount: Number(row.amount),
          currency: normalizeCurrency(row.currency),
          date: paidDate,
          status: row.status,
        });
      }
    } else if (row.status === "pending" || row.status === "overdue") {
      const dueDate = row.due_date ?? row.period_month ?? "";
      if (!nextDueByContact.has(row.contact_id)) {
        nextDueByContact.set(row.contact_id, {
          amount: Number(row.amount),
          currency: normalizeCurrency(row.currency),
          date: dueDate,
          status: row.status,
        });
      }
    }
  }

  const convByContact = new Map<string, string>();
  for (const conv of conversationsRes.data ?? []) {
    if (!convByContact.has(conv.contact_id)) {
      convByContact.set(conv.contact_id, conv.id);
    }
  }

  const signedAvatars = await Promise.all(
    contacts.map((c) => safeSignAvatar(c.avatar_storage_path))
  );

  return contacts.map((c, idx) => ({
    id: c.id,
    fullName: c.full_name,
    email: c.email,
    phone: c.phone,
    whatsappId: c.whatsapp_id,
    instagramHandle: c.instagram_handle,
    nationalId: c.national_id,
    birthDate: c.birth_date,
    age: computeAgeFromBirthDate(c.birth_date),
    avatarSignedUrl: signedAvatars[idx] ?? null,
    contactRoles: normalizeContactRoles(c.contact_roles),
    categoryTag: (c.category_tag === "purchased" ||
    c.category_tag === "for_sale" ||
    c.category_tag === "rented" ||
    c.category_tag === "for_rent"
      ? c.category_tag
      : "none") as ContactListItem["categoryTag"],
    status: (c.status === "inactive" || c.status === "archived"
      ? c.status
      : "active") as ContactListItem["status"],
    sourceChannel: c.source_channel,
    assignedTo: c.assigned_to,
    assignedAgentName: c.assigned_to ? (agentMap.get(c.assigned_to) ?? null) : null,
    budgetMin: c.budget_min !== null ? Number(c.budget_min) : null,
    budgetMax: c.budget_max !== null ? Number(c.budget_max) : null,
    currency: normalizeCurrency(c.currency),
    tags: c.tags ?? [],
    notes: c.notes,
    lastPaidPayment: lastPaidByContact.get(c.id) ?? null,
    nextDuePayment: nextDueByContact.get(c.id) ?? null,
    conversationId: convByContact.get(c.id) ?? null,
    createdAt: c.created_at,
  }));
}

export async function listRecentContactMessages(
  organizationId: string,
  limit = 12
): Promise<RecentContactMessage[]> {
  const supabase = await createServerSupabaseClient();

  const { data: conversations, error } = await supabase
    .from("conversations")
    .select(
      "id, contact_id, channel, ai_mode, last_message_preview, last_message_at, unread_count"
    )
    .eq("organization_id", organizationId)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);

  if (error || !conversations || conversations.length === 0) {
    return [];
  }

  const contactIds = Array.from(new Set(conversations.map((c) => c.contact_id)));
  const { data: contacts } = await supabase
    .from("contacts")
    .select("id, full_name")
    .eq("organization_id", organizationId)
    .in("id", contactIds);

  const namesMap = new Map((contacts ?? []).map((c) => [c.id, c.full_name]));

  return conversations.map((c) => ({
    conversationId: c.id,
    contactId: c.contact_id,
    contactName: namesMap.get(c.contact_id) ?? "Contacto",
    channel: c.channel,
    aiMode: c.ai_mode,
    preview: c.last_message_preview ?? "Conversación iniciada",
    lastMessageAt: c.last_message_at,
    unreadCount: c.unread_count,
  }));
}

export async function getContactHistoryDetail(
  organizationId: string,
  contactId: string
): Promise<ContactHistoryData> {
  const supabase = await createServerSupabaseClient();

  const [paymentsRes, dealsRes, contractsRes, eventsRes] = await Promise.all([
    supabase
      .from("financial_entries")
      .select(
        "id, entry_type, status, amount, currency, paid_at, due_date, description"
      )
      .eq("organization_id", organizationId)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("deals")
      .select("id, title, stage, status, created_at")
      .eq("organization_id", organizationId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("contracts")
      .select("id, status, monthly_rent, currency, start_date, end_date")
      .eq("organization_id", organizationId)
      .or(`tenant_contact_id.eq.${contactId},owner_contact_id.eq.${contactId}`)
      .is("deleted_at", null)
      .order("start_date", { ascending: false })
      .limit(10),
    supabase
      .from("calendar_events")
      .select("id, title, event_type, start_at, status")
      .eq("organization_id", organizationId)
      .eq("contact_id", contactId)
      .order("start_at", { ascending: false })
      .limit(10),
  ]);

  return {
    payments: (paymentsRes.data ?? []).map((p) => ({
      id: p.id,
      entryType: p.entry_type,
      status: p.status,
      amount: Number(p.amount),
      currency: normalizeCurrency(p.currency),
      date: p.paid_at ?? p.due_date,
      description: p.description,
    })),
    deals: (dealsRes.data ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      stage: d.stage,
      status: d.status,
      createdAt: d.created_at,
    })),
    contracts: (contractsRes.data ?? []).map((c) => ({
      id: c.id,
      status: c.status,
      monthlyRent: Number(c.monthly_rent),
      currency: normalizeCurrency(c.currency),
      startDate: c.start_date,
      endDate: c.end_date,
    })),
    events: (eventsRes.data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      eventType: e.event_type,
      startAt: e.start_at,
      status: e.status,
    })),
  };
}

export async function createOrganizationContact(params: {
  organizationId: string;
  actorUserId: string;
  input: CreateContactInput;
}): Promise<{ id: string }> {
  const supabase = await createServerSupabaseClient();
  const d = params.input;

  const { data, error } = await supabase
    .from("contacts")
    .insert({
      organization_id: params.organizationId,
      full_name: d.fullName,
      email: d.email || null,
      phone: d.phone || null,
      whatsapp_id: d.whatsappId || null,
      instagram_handle: d.instagramHandle || null,
      national_id: d.nationalId || null,
      birth_date: d.birthDate || null,
      contact_roles: Array.from(new Set(d.contactRoles)),
      category_tag: d.categoryTag,
      status: d.status,
      source_channel: d.sourceChannel,
      assigned_to: d.assignedTo || null,
      budget_min: d.budgetMin ?? null,
      budget_max: d.budgetMax ?? null,
      currency: d.currency,
      tags: d.tags,
      notes: d.notes || null,
    })
    .select("id, full_name, contact_roles")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear el contacto: ${error?.message ?? "sin datos"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contact.created",
      entityType: "contact",
      entityId: data.id,
      metadata: {
        full_name: data.full_name,
        contact_roles: data.contact_roles,
      },
    },
    supabase
  );

  return { id: data.id };
}

export async function updateOrganizationContact(params: {
  organizationId: string;
  actorUserId: string;
  input: UpdateContactInput;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();
  const d = params.input;

  const { data, error } = await supabase
    .from("contacts")
    .update({
      full_name: d.fullName,
      email: d.email || null,
      phone: d.phone || null,
      whatsapp_id: d.whatsappId || null,
      instagram_handle: d.instagramHandle || null,
      national_id: d.nationalId || null,
      birth_date: d.birthDate || null,
      contact_roles: Array.from(new Set(d.contactRoles)),
      category_tag: d.categoryTag,
      status: d.status,
      source_channel: d.sourceChannel,
      assigned_to: d.assignedTo || null,
      budget_min: d.budgetMin ?? null,
      budget_max: d.budgetMax ?? null,
      currency: d.currency,
      tags: d.tags,
      notes: d.notes || null,
    })
    .eq("id", d.contactId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, full_name")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el contacto: ${error?.message ?? "no encontrado"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contact.updated",
      entityType: "contact",
      entityId: data.id,
      metadata: { full_name: data.full_name },
    },
    supabase
  );
}

export async function uploadContactAvatarAsset(params: {
  organizationId: string;
  actorUserId: string;
  contactId: string;
  file: File;
}): Promise<string | null> {
  if (!ALLOWED_AVATAR_MIMES.has(params.file.type)) {
    throw new Error("Formato inválido. Usa JPG, PNG, WEBP o AVIF.");
  }
  if (params.file.size > MAX_AVATAR_BYTES) {
    throw new Error("La imagen supera el límite de 5 MB.");
  }

  const supabase = await createServerSupabaseClient();
  const { data: existing } = await supabase
    .from("contacts")
    .select("id, avatar_storage_path")
    .eq("id", params.contactId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!existing) {
    throw new Error("Contacto no encontrado.");
  }

  const uploaded = await uploadAsset({
    organizationId: params.organizationId,
    folder: `contacts/${params.contactId}`,
    fileName: params.file.name,
    fileBody: new Uint8Array(await params.file.arrayBuffer()),
    contentType: params.file.type,
  });

  const { error } = await supabase
    .from("contacts")
    .update({ avatar_storage_path: uploaded.storagePath })
    .eq("id", params.contactId)
    .eq("organization_id", params.organizationId);

  if (error) {
    await deleteAsset(uploaded.storagePath).catch(() => {});
    throw new Error(`Error al guardar la foto del contacto: ${error.message}`);
  }

  if (existing.avatar_storage_path) {
    await deleteAsset(existing.avatar_storage_path).catch(() => {});
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contact.avatar_updated",
      entityType: "contact",
      entityId: params.contactId,
      metadata: { storage_path: uploaded.storagePath },
    },
    supabase
  );

  return safeSignAvatar(uploaded.storagePath);
}

export async function softDeleteOrganizationContact(params: {
  organizationId: string;
  actorUserId: string;
  contactId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("contacts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", params.contactId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, full_name")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo eliminar el contacto: ${error?.message ?? "no encontrado"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "contact.soft_deleted",
      entityType: "contact",
      entityId: data.id,
      metadata: { full_name: data.full_name },
    },
    supabase
  );
}
