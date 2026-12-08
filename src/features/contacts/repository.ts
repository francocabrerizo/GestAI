import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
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
  type ContactLinkedProperty,
  type ContactListItem,
  type ContactPaymentSnapshot,
  type ContactStatus,
} from "./domain";
import type {
  CreateContactInput,
  QuickUpdateContactInput,
  UpdateContactInput,
} from "./schema";

const ALLOWED_AVATAR_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

async function safeSignAvatar(
  path: string | null,
  organizationId: string
): Promise<string | null> {
  if (!path) return null;
  try {
    return await getSignedAssetUrl(path, {
      expiresInSeconds: 60 * 30,
      organizationId,
    });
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

  const [
    contactsRes,
    financialRes,
    conversationsRes,
    propertiesRes,
    activeContractsRes,
  ] = await Promise.all([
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
    supabase
      .from("properties")
      .select("id, title, address_line, neighborhood, owner_contact_id")
      .eq("organization_id", organizationId)
      .is("deleted_at", null),
    supabase
      .from("contracts")
      .select("property_id, tenant_contact_id, owner_contact_id, status")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .in("status", ["active", "expiring"]),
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

  const agentMap = new Map(
    (usersRes.data ?? []).map((u) => [u.id, u.full_name])
  );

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

  // Índice de direcciones vinculadas (propietario + inquilino activo) para búsqueda directa
  const propLabelById = new Map<string, string>();
  const linkedAddressesByContact = new Map<string, Set<string>>();

  function addAddressToContact(contactId: string | null, label: string | null) {
    if (!contactId || !label) return;
    const trimmed = label.trim();
    if (!trimmed) return;
    const set = linkedAddressesByContact.get(contactId) ?? new Set<string>();
    set.add(trimmed);
    linkedAddressesByContact.set(contactId, set);
  }

  for (const prop of propertiesRes.data ?? []) {
    const label = [prop.address_line, prop.neighborhood, prop.title]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(" · ");
    if (label) {
      propLabelById.set(prop.id, label);
      addAddressToContact(prop.owner_contact_id, label);
    }
  }

  for (const contract of activeContractsRes.data ?? []) {
    const label = propLabelById.get(contract.property_id) ?? null;
    if (!label) continue;
    addAddressToContact(contract.tenant_contact_id, label);
    addAddressToContact(contract.owner_contact_id, label);
  }

  const signedAvatars = await Promise.all(
    contacts.map((c) => safeSignAvatar(c.avatar_storage_path, organizationId))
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
    assignedAgentName: c.assigned_to
      ? (agentMap.get(c.assigned_to) ?? null)
      : null,
    budgetMin: c.budget_min !== null ? Number(c.budget_min) : null,
    budgetMax: c.budget_max !== null ? Number(c.budget_max) : null,
    currency: normalizeCurrency(c.currency),
    tags: c.tags ?? [],
    notes: c.notes,
    lastPaidPayment: lastPaidByContact.get(c.id) ?? null,
    nextDuePayment: nextDueByContact.get(c.id) ?? null,
    conversationId: convByContact.get(c.id) ?? null,
    linkedPropertyAddresses: Array.from(
      linkedAddressesByContact.get(c.id) ?? []
    ),
    createdAt: c.created_at,
  }));
}

export async function getContactHistoryDetail(
  organizationId: string,
  contactId: string
): Promise<ContactHistoryData> {
  const supabase = await createServerSupabaseClient();

  const [ownedPropsRes, paymentsRes, dealsRes, contractsRes, eventsRes] =
    await Promise.all([
      supabase
        .from("properties")
        .select("id, title, category, status, address_line, neighborhood")
        .eq("organization_id", organizationId)
        .eq("owner_contact_id", contactId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(10),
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
        .select(
          "id, property_id, tenant_contact_id, owner_contact_id, status, monthly_rent, currency, start_date, end_date"
        )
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

  const ownedProperties = ownedPropsRes.data ?? [];
  const contractsRows = contractsRes.data ?? [];

  const propertyMap = new Map<
    string,
    {
      id: string;
      title: string;
      category: string | null;
      status: string;
      address_line: string | null;
      neighborhood: string | null;
    }
  >();

  for (const prop of ownedProperties) {
    propertyMap.set(prop.id, prop);
  }

  const missingPropertyIds = Array.from(
    new Set(
      contractsRows
        .map((c) => c.property_id)
        .filter((pid) => Boolean(pid) && !propertyMap.has(pid))
    )
  );

  if (missingPropertyIds.length > 0) {
    const { data: extraProps } = await supabase
      .from("properties")
      .select("id, title, category, status, address_line, neighborhood")
      .eq("organization_id", organizationId)
      .in("id", missingPropertyIds)
      .is("deleted_at", null);

    for (const prop of extraProps ?? []) {
      propertyMap.set(prop.id, prop);
    }
  }

  const linkedProperties: ContactLinkedProperty[] = [];
  const seenPropIds = new Set<string>();

  for (const prop of ownedProperties) {
    seenPropIds.add(prop.id);
    linkedProperties.push({
      id: prop.id,
      title: prop.title,
      category: prop.category ?? "for_sale",
      status: prop.status,
      addressLine: prop.address_line,
      neighborhood: prop.neighborhood,
      relation: "owner",
    });
  }

  for (const contract of contractsRows) {
    if (seenPropIds.has(contract.property_id)) continue;
    const prop = propertyMap.get(contract.property_id);
    if (!prop) continue;
    seenPropIds.add(prop.id);
    linkedProperties.push({
      id: prop.id,
      title: prop.title,
      category: prop.category ?? "for_rent",
      status: prop.status,
      addressLine: prop.address_line,
      neighborhood: prop.neighborhood,
      relation: contract.tenant_contact_id === contactId ? "tenant" : "owner",
    });
  }

  return {
    properties: linkedProperties,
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
    contracts: contractsRows.map((c) => ({
      id: c.id,
      propertyId: c.property_id,
      propertyTitle: propertyMap.get(c.property_id)?.title ?? null,
      relation: c.tenant_contact_id === contactId ? "tenant" : "owner",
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

  if (d.assignedTo) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      assignedUserId: d.assignedTo,
    });
  }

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

  if (d.assignedTo) {
    await assertOrganizationReferences(supabase, params.organizationId, {
      assignedUserId: d.assignedTo,
    });
  }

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

export async function quickUpdateOrganizationContact(params: {
  organizationId: string;
  actorUserId: string;
  input: QuickUpdateContactInput;
}): Promise<{ status: ContactStatus; assignedTo: string | null }> {
  const supabase = await createServerSupabaseClient();
  const { contactId, status, assignedTo } = params.input;

  const patch: {
    status?: ContactStatus;
    assigned_to?: string | null;
  } = {};

  if (status !== undefined) {
    patch.status = status;
  }
  if (assignedTo !== undefined) {
    if (assignedTo) {
      await assertOrganizationReferences(supabase, params.organizationId, {
        assignedUserId: assignedTo,
      });
    }
    patch.assigned_to = assignedTo;
  }

  const { data, error } = await supabase
    .from("contacts")
    .update(patch)
    .eq("id", contactId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, full_name, status, assigned_to")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar el contacto: ${error?.message ?? "no encontrado"}`
    );
  }

  const normalizedStatus: ContactStatus =
    data.status === "inactive" || data.status === "archived"
      ? data.status
      : "active";

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action:
        status !== undefined
          ? "contact.status_changed"
          : "contact.agent_assigned",
      entityType: "contact",
      entityId: data.id,
      metadata: {
        full_name: data.full_name,
        status: normalizedStatus,
        assigned_to: data.assigned_to,
      },
    },
    supabase
  );

  return {
    status: normalizedStatus,
    assignedTo: data.assigned_to,
  };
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
    await deleteAsset(uploaded.storagePath, {
      organizationId: params.organizationId,
    }).catch(() => {});
    throw new Error(`Error al guardar la foto del contacto: ${error.message}`);
  }

  if (existing.avatar_storage_path) {
    await deleteAsset(existing.avatar_storage_path, {
      organizationId: params.organizationId,
    }).catch(() => {});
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

  return safeSignAvatar(uploaded.storagePath, params.organizationId);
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
