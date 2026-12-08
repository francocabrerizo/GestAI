import { recordAuditLog } from "@/shared/audit";
import { createServerSupabaseClient } from "@/shared/db/supabase-server";
import { assertOrganizationReferences } from "@/shared/db/tenant-guards";
import {
  normalizeCurrency,
  normalizeRegion,
  type Currency,
  type PropertyOperationType,
} from "@/shared/db/types";
import {
  assertRelativeStoragePath,
  createSignedUploadAssetUrl,
  deleteAsset,
  getSignedAssetUrl,
  uploadAsset,
  type SignedUploadUrlResult,
} from "@/shared/storage";
import {
  normalizeAreaUnit,
  normalizePropertyCategory,
  normalizePropertyStatus,
  normalizePropertyType,
  PROPERTY_AUDIT_ACTION_LABELS,
  PROPERTY_STATUS_LABELS,
  VALID_STATUSES_BY_OPERATION,
  type PropertyActiveLeaseInfo,
  type PropertyAuditItem,
  type PropertyDetailData,
  type PropertyFormOptions,
  type PropertyListItem,
  type PropertyMediaItem,
  type PropertyPaymentHistoryItem,
} from "./domain";
import type {
  CreatePropertyInput,
  QuickUpdatePropertyInput,
  UpdatePropertyInput,
} from "./schema";

const ALLOWED_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "application/pdf",
]);
const MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB

async function safeSignStoragePath(
  path: string,
  organizationId: string
): Promise<string | null> {
  try {
    return await getSignedAssetUrl(path, {
      expiresInSeconds: 60 * 30,
      organizationId,
    });
  } catch {
    return null;
  }
}

export async function listPropertyFormOptions(
  organizationId: string
): Promise<PropertyFormOptions> {
  const supabase = await createServerSupabaseClient();

  const [membersRes, contactsRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", organizationId)
      .eq("is_active", true),
    supabase
      .from("contacts")
      .select("id, full_name, phone, contact_roles")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true })
      .limit(200),
  ]);

  const userIds = (membersRes.data ?? []).map((m) => m.user_id);
  const usersRes =
    userIds.length > 0
      ? await supabase
          .from("users")
          .select("id, full_name")
          .in("id", userIds)
          .order("full_name", { ascending: true })
      : { data: [] };

  return {
    agents: (usersRes.data ?? []).map((u) => ({
      userId: u.id,
      fullName: u.full_name,
    })),
    owners: (contactsRes.data ?? []).map((c) => ({
      contactId: c.id,
      fullName: c.full_name,
      phone: c.phone,
    })),
  };
}

export async function listOrganizationProperties(
  organizationId: string
): Promise<PropertyListItem[]> {
  const supabase = await createServerSupabaseClient();

  const [propsRes, mediaRes, contractsRes] = await Promise.all([
    supabase
      .from("properties")
      .select("*")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("property_media")
      .select("id, property_id, storage_path, is_cover, sort_order, media_type")
      .eq("organization_id", organizationId)
      .order("is_cover", { ascending: false })
      .order("sort_order", { ascending: true }),
    supabase
      .from("contracts")
      .select(
        "id, property_id, status, monthly_rent, currency, start_date, end_date, tenant_contact_id"
      )
      .eq("organization_id", organizationId)
      .in("status", ["active", "expiring"])
      .is("deleted_at", null),
  ]);

  if (propsRes.error) {
    throw new Error(
      `No se pudieron cargar las propiedades: ${propsRes.error.message}`
    );
  }

  const properties = propsRes.data ?? [];
  const ownerIds = properties
    .map((p) => p.owner_contact_id)
    .filter((id): id is string => Boolean(id));
  const tenantIds = (contractsRes.data ?? []).map((c) => c.tenant_contact_id);
  const contactIds = Array.from(new Set([...ownerIds, ...tenantIds]));
  const agentIds = Array.from(
    new Set(
      properties
        .map((p) => p.assigned_agent_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [contactsRes, usersRes] = await Promise.all([
    contactIds.length > 0
      ? supabase
          .from("contacts")
          .select("id, full_name, phone, email")
          .eq("organization_id", organizationId)
          .in("id", contactIds)
      : Promise.resolve({ data: [] }),
    agentIds.length > 0
      ? supabase.from("users").select("id, full_name").in("id", agentIds)
      : Promise.resolve({ data: [] }),
  ]);

  const contactsMap = new Map(
    (contactsRes.data ?? []).map((c) => [c.id, c])
  );
  const usersMap = new Map((usersRes.data ?? []).map((u) => [u.id, u]));

  const mediaByProperty = new Map<
    string,
    { coverPath: string | null; count: number; imageCount: number }
  >();
  for (const row of mediaRes.data ?? []) {
    const entry = mediaByProperty.get(row.property_id) ?? {
      coverPath: null,
      count: 0,
      imageCount: 0,
    };
    entry.count += 1;
    if (row.media_type === "image") {
      entry.imageCount += 1;
      if (!entry.coverPath) {
        entry.coverPath = row.storage_path;
      }
    }
    mediaByProperty.set(row.property_id, entry);
  }

  const activeLeaseByProperty = new Map<string, PropertyActiveLeaseInfo>();
  for (const c of contractsRes.data ?? []) {
    if (activeLeaseByProperty.has(c.property_id)) continue;
    const tenant = contactsMap.get(c.tenant_contact_id);
    activeLeaseByProperty.set(c.property_id, {
      contractId: c.id,
      status: c.status,
      monthlyRent: Number(c.monthly_rent),
      currency: normalizeCurrency(c.currency),
      startDate: c.start_date,
      endDate: c.end_date,
      tenantContactId: c.tenant_contact_id,
      tenantName: tenant?.full_name ?? "Inquilino",
      tenantPhone: tenant?.phone ?? null,
      tenantEmail: tenant?.email ?? null,
    });
  }

  const signedCoverUrls = await Promise.all(
    properties.map(async (p) => {
      const coverPath = mediaByProperty.get(p.id)?.coverPath ?? null;
      return coverPath ? safeSignStoragePath(coverPath, organizationId) : null;
    })
  );

  return properties.map((p, index) => {
    const owner = p.owner_contact_id
      ? contactsMap.get(p.owner_contact_id)
      : null;
    const agent = p.assigned_agent_id
      ? usersMap.get(p.assigned_agent_id)
      : null;

    return {
      id: p.id,
      code: p.code,
      title: p.title,
      description: p.description,
      propertyType: normalizePropertyType(p.property_type),
      operationType: (p.operation_type === "rent"
        ? "rent"
        : "sale") as PropertyOperationType,
      status: normalizePropertyStatus(p.status),
      category: normalizePropertyCategory(p.category),
      addressLine: p.address_line,
      neighborhood: p.neighborhood,
      city: p.city,
      stateProvince: p.state_province,
      country: normalizeRegion(p.country),
      price: p.price !== null ? Number(p.price) : null,
      expensesAmount:
        p.expenses_amount !== null ? Number(p.expenses_amount) : null,
      currency: normalizeCurrency(p.currency),
      rooms: p.rooms,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      totalArea: p.total_area !== null ? Number(p.total_area) : null,
      coveredArea: p.covered_area !== null ? Number(p.covered_area) : null,
      areaUnit: normalizeAreaUnit(p.area_unit),
      ownerContactId: p.owner_contact_id,
      ownerName: owner?.full_name ?? null,
      ownerPhone: owner?.phone ?? null,
      assignedAgentId: p.assigned_agent_id,
      assignedAgentName: agent?.full_name ?? null,
      coverSignedUrl: signedCoverUrls[index] ?? null,
      mediaCount: mediaByProperty.get(p.id)?.count ?? 0,
      imageCount: mediaByProperty.get(p.id)?.imageCount ?? 0,
      activeLease: activeLeaseByProperty.get(p.id) ?? null,
      createdAt: p.created_at,
    };
  });
}

export async function getPropertyPanelDetail(
  organizationId: string,
  propertyId: string
): Promise<PropertyDetailData> {
  const supabase = await createServerSupabaseClient();

  const [mediaRes, contractRes, paymentsRes, propAuditRes, mediaAuditRes] =
    await Promise.all([
      supabase
        .from("property_media")
        .select(
          "id, storage_path, media_type, mime_type, is_cover, sort_order, created_at"
        )
        .eq("organization_id", organizationId)
        .eq("property_id", propertyId)
        .order("is_cover", { ascending: false })
        .order("sort_order", { ascending: true }),
      supabase
        .from("contracts")
        .select(
          "id, status, monthly_rent, currency, start_date, end_date, tenant_contact_id"
        )
        .eq("organization_id", organizationId)
        .eq("property_id", propertyId)
        .in("status", ["active", "expiring"])
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("financial_entries")
        .select(
          "id, entry_type, status, amount, currency, period_month, due_date, paid_at, description"
        )
        .eq("organization_id", organizationId)
        .eq("property_id", propertyId)
        .order("created_at", { ascending: false })
        .limit(12),
      supabase
        .from("audit_logs")
        .select("id, action, actor_type, created_at, metadata")
        .eq("organization_id", organizationId)
        .eq("entity_type", "property")
        .eq("entity_id", propertyId)
        .order("created_at", { ascending: false })
        .limit(12),
      supabase
        .from("audit_logs")
        .select("id, action, actor_type, created_at, metadata")
        .eq("organization_id", organizationId)
        .eq("entity_type", "property_media")
        .contains("metadata", { property_id: propertyId })
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

  const mediaRows = mediaRes.data ?? [];
  const media: PropertyMediaItem[] = await Promise.all(
    mediaRows.map(async (row) => ({
      id: row.id,
      storagePath: row.storage_path,
      signedUrl: await safeSignStoragePath(row.storage_path, organizationId),
      mediaType: (row.media_type === "document"
        ? "document"
        : row.media_type === "floorplan"
          ? "floorplan"
          : "image") as PropertyMediaItem["mediaType"],
      mimeType: row.mime_type,
      isCover: row.is_cover,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
    }))
  );

  let activeLease: PropertyActiveLeaseInfo | null = null;
  if (contractRes.data) {
    const { data: tenant } = await supabase
      .from("contacts")
      .select("id, full_name, phone, email")
      .eq("organization_id", organizationId)
      .eq("id", contractRes.data.tenant_contact_id)
      .maybeSingle();

    activeLease = {
      contractId: contractRes.data.id,
      status: contractRes.data.status,
      monthlyRent: Number(contractRes.data.monthly_rent),
      currency: normalizeCurrency(contractRes.data.currency),
      startDate: contractRes.data.start_date,
      endDate: contractRes.data.end_date,
      tenantContactId: contractRes.data.tenant_contact_id,
      tenantName: tenant?.full_name ?? "Inquilino",
      tenantPhone: tenant?.phone ?? null,
      tenantEmail: tenant?.email ?? null,
    };
  }

  const payments: PropertyPaymentHistoryItem[] = (paymentsRes.data ?? []).map(
    (entry) => ({
      id: entry.id,
      entryType: entry.entry_type,
      status: entry.status,
      amount: Number(entry.amount),
      currency: normalizeCurrency(entry.currency) as Currency,
      periodMonth: entry.period_month,
      dueDate: entry.due_date,
      paidAt: entry.paid_at,
      description: entry.description,
    })
  );

  const rawAuditRows = [
    ...(propAuditRes.data ?? []),
    ...(mediaAuditRes.data ?? []),
  ];
  const seenAuditIds = new Set<string>();
  const auditLogs: PropertyAuditItem[] = rawAuditRows
    .filter((row) => {
      if (seenAuditIds.has(row.id)) return false;
      seenAuditIds.add(row.id);
      return true;
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 12)
    .map((row) => {
      const meta =
        row.metadata &&
        typeof row.metadata === "object" &&
        !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null;

      let detail: string | null = null;
      if (row.action === "property.status_changed" && typeof meta?.status === "string") {
        const nextStatus = normalizePropertyStatus(meta.status);
        detail = `Estado: ${PROPERTY_STATUS_LABELS[nextStatus]}`;
      } else if (row.action === "property.agent_assigned") {
        detail =
          typeof meta?.assigned_agent_name === "string" &&
          meta.assigned_agent_name.trim()
            ? `Responsable: ${meta.assigned_agent_name}`
            : "Sin responsable asignado";
      } else if (
        row.action === "property_media.uploaded" &&
        typeof meta?.media_type === "string"
      ) {
        detail = meta.media_type === "document" ? "Documento PDF" : "Foto de galería";
      }

      return {
        id: row.id,
        action: row.action,
        label: PROPERTY_AUDIT_ACTION_LABELS[row.action] ?? "Movimiento registrado",
        actorType: row.actor_type,
        createdAt: row.created_at,
        detail,
      };
    });

  return { media, activeLease, payments, auditLogs };
}

export async function createOrganizationProperty(params: {
  organizationId: string;
  actorUserId: string;
  input: CreatePropertyInput;
}): Promise<{ id: string }> {
  const supabase = await createServerSupabaseClient();
  const d = params.input;

  await assertOrganizationReferences(supabase, params.organizationId, {
    contactIds: [d.ownerContactId || null],
    assignedUserId: d.assignedAgentId || null,
  });

  const { data, error } = await supabase
    .from("properties")
    .insert({
      organization_id: params.organizationId,
      title: d.title,
      code: d.code || null,
      description: d.description || null,
      property_type: d.propertyType,
      operation_type: d.operationType,
      status: d.status,
      owner_contact_id: d.ownerContactId || null,
      assigned_agent_id: d.assignedAgentId || null,
      address_line: d.addressLine || null,
      neighborhood: d.neighborhood || null,
      city: d.city || null,
      state_province: d.stateProvince || null,
      country: d.country,
      price: d.price ?? null,
      expenses_amount: d.expensesAmount ?? null,
      currency: d.currency,
      rooms: d.rooms ?? null,
      bedrooms: d.bedrooms ?? null,
      bathrooms: d.bathrooms ?? null,
      total_area: d.totalArea ?? null,
      covered_area: d.coveredArea ?? null,
      area_unit: d.areaUnit,
    })
    .select("id, title, operation_type, status, category")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo crear la propiedad: ${error?.message ?? "sin datos"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property.created",
      entityType: "property",
      entityId: data.id,
      metadata: {
        title: data.title,
        operation_type: data.operation_type,
        status: data.status,
        category: data.category,
      },
    },
    supabase
  );

  return { id: data.id };
}

export async function updateOrganizationProperty(params: {
  organizationId: string;
  actorUserId: string;
  input: UpdatePropertyInput;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();
  const d = params.input;

  await assertOrganizationReferences(supabase, params.organizationId, {
    contactIds: [d.ownerContactId || null],
    assignedUserId: d.assignedAgentId || null,
  });

  const { data, error } = await supabase
    .from("properties")
    .update({
      title: d.title,
      code: d.code || null,
      description: d.description || null,
      property_type: d.propertyType,
      operation_type: d.operationType,
      status: d.status,
      owner_contact_id: d.ownerContactId || null,
      assigned_agent_id: d.assignedAgentId || null,
      address_line: d.addressLine || null,
      neighborhood: d.neighborhood || null,
      city: d.city || null,
      state_province: d.stateProvince || null,
      country: d.country,
      price: d.price ?? null,
      expenses_amount: d.expensesAmount ?? null,
      currency: d.currency,
      rooms: d.rooms ?? null,
      bedrooms: d.bedrooms ?? null,
      bathrooms: d.bathrooms ?? null,
      total_area: d.totalArea ?? null,
      covered_area: d.coveredArea ?? null,
      area_unit: d.areaUnit,
    })
    .eq("id", d.propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, title, status, category")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo actualizar la propiedad: ${error?.message ?? "no encontrada"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property.updated",
      entityType: "property",
      entityId: data.id,
      metadata: {
        title: data.title,
        status: data.status,
        category: data.category,
      },
    },
    supabase
  );
}

export async function quickUpdateOrganizationProperty(params: {
  organizationId: string;
  actorUserId: string;
  input: QuickUpdatePropertyInput;
}): Promise<{
  status: PropertyListItem["status"];
  category: PropertyListItem["category"];
  assignedAgentId: string | null;
}> {
  const supabase = await createServerSupabaseClient();
  const { propertyId, status, assignedAgentId } = params.input;

  const { data: existing, error: fetchError } = await supabase
    .from("properties")
    .select("id, title, operation_type, status, assigned_agent_id")
    .eq("id", propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchError || !existing) {
    throw new Error("No encontramos esta propiedad en tu cartera.");
  }

  const operationType: PropertyOperationType =
    existing.operation_type === "rent" ? "rent" : "sale";

  if (
    status !== undefined &&
    !VALID_STATUSES_BY_OPERATION[operationType].includes(status)
  ) {
    throw new Error(
      operationType === "rent"
        ? "Ese estado no corresponde a una propiedad en alquiler."
        : "Ese estado no corresponde a una propiedad en venta o comprada."
    );
  }

  const patch: {
    status?: PropertyListItem["status"];
    assigned_agent_id?: string | null;
  } = {};
  if (status !== undefined) {
    patch.status = status;
  }
  if (assignedAgentId !== undefined) {
    if (assignedAgentId) {
      await assertOrganizationReferences(supabase, params.organizationId, {
        assignedUserId: assignedAgentId,
      });
    }
    patch.assigned_agent_id = assignedAgentId;
  }

  const { data: updated, error: updateError } = await supabase
    .from("properties")
    .update(patch)
    .eq("id", propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, title, status, category, assigned_agent_id")
    .single();

  if (updateError || !updated) {
    throw new Error(
      `No se pudo guardar el cambio: ${updateError?.message ?? "error inesperado"}`
    );
  }

  let agentName: string | null = null;
  if (assignedAgentId !== undefined && updated.assigned_agent_id) {
    const { data: agentRow } = await supabase
      .from("users")
      .select("full_name")
      .eq("id", updated.assigned_agent_id)
      .maybeSingle();
    agentName = agentRow?.full_name ?? null;
  }

  const action =
    status !== undefined && status !== existing.status
      ? "property.status_changed"
      : "property.agent_assigned";

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action,
      entityType: "property",
      entityId: updated.id,
      metadata: {
        title: updated.title,
        status: updated.status,
        category: updated.category,
        assigned_agent_id: updated.assigned_agent_id,
        assigned_agent_name: agentName,
      },
    },
    supabase
  );

  return {
    status: normalizePropertyStatus(updated.status),
    category: normalizePropertyCategory(updated.category),
    assignedAgentId: updated.assigned_agent_id,
  };
}

export async function softDeleteOrganizationProperty(params: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("properties")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", params.propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .select("id, title")
    .single();

  if (error || !data) {
    throw new Error(
      `No se pudo eliminar la propiedad: ${error?.message ?? "no encontrada"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property.soft_deleted",
      entityType: "property",
      entityId: data.id,
      metadata: { title: data.title },
    },
    supabase
  );
}

export async function preparePropertyMediaUpload(params: {
  organizationId: string;
  propertyId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
}): Promise<SignedUploadUrlResult> {
  if (!ALLOWED_MEDIA_MIMES.has(params.mimeType)) {
    throw new Error(
      "Formato no admitido. Sube imágenes (JPG, PNG, WEBP, AVIF) o PDF."
    );
  }

  if (params.fileSizeBytes <= 0 || params.fileSizeBytes > MAX_MEDIA_BYTES) {
    throw new Error("El archivo supera el límite de 15 MB.");
  }

  const supabase = await createServerSupabaseClient();
  const { data: prop } = await supabase
    .from("properties")
    .select("id")
    .eq("id", params.propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!prop) {
    throw new Error("Propiedad no encontrada en tu organización.");
  }

  return createSignedUploadAssetUrl({
    organizationId: params.organizationId,
    folder: `properties/${params.propertyId}`,
    fileName: params.fileName,
  });
}

export async function finalizePropertyMediaUpload(params: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  isCover?: boolean;
}): Promise<PropertyMediaItem> {
  if (!ALLOWED_MEDIA_MIMES.has(params.mimeType)) {
    throw new Error(
      "Formato no admitido. Sube imágenes (JPG, PNG, WEBP, AVIF) o PDF."
    );
  }

  if (params.fileSizeBytes <= 0 || params.fileSizeBytes > MAX_MEDIA_BYTES) {
    throw new Error("El archivo supera el límite de 15 MB.");
  }

  const relativePath = assertRelativeStoragePath(params.storagePath);
  const expectedPrefix = `${params.organizationId.toLowerCase()}/properties/${params.propertyId.toLowerCase()}/`;
  if (!relativePath.toLowerCase().startsWith(expectedPrefix)) {
    throw new Error("La ruta del archivo no corresponde a esta propiedad.");
  }

  const supabase = await createServerSupabaseClient();
  const { data: prop } = await supabase
    .from("properties")
    .select("id")
    .eq("id", params.propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!prop) {
    throw new Error("Propiedad no encontrada en tu organización.");
  }

  const [{ count: existingCount }, { count: existingImageCount }] =
    await Promise.all([
      supabase
        .from("property_media")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", params.organizationId)
        .eq("property_id", params.propertyId),
      supabase
        .from("property_media")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", params.organizationId)
        .eq("property_id", params.propertyId)
        .eq("media_type", "image"),
    ]);

  const mediaType =
    params.mimeType === "application/pdf" ? "document" : "image";
  const shouldBeCover =
    mediaType === "image" &&
    (Boolean(params.isCover) || (existingImageCount ?? 0) === 0);

  if (shouldBeCover && (existingImageCount ?? 0) > 0) {
    await supabase
      .from("property_media")
      .update({ is_cover: false })
      .eq("organization_id", params.organizationId)
      .eq("property_id", params.propertyId);
  }

  const { data: row, error } = await supabase
    .from("property_media")
    .insert({
      organization_id: params.organizationId,
      property_id: params.propertyId,
      storage_path: relativePath,
      media_type: mediaType,
      mime_type: params.mimeType,
      file_size_bytes: params.fileSizeBytes,
      is_cover: shouldBeCover,
      sort_order: existingCount ?? 0,
      uploaded_by: params.actorUserId,
    })
    .select(
      "id, storage_path, media_type, mime_type, is_cover, sort_order, created_at"
    )
    .single();

  if (error || !row) {
    await deleteAsset(relativePath, {
      organizationId: params.organizationId,
    }).catch(() => {});
    throw new Error(
      `Archivo subido pero falló el registro en DB: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property_media.uploaded",
      entityType: "property_media",
      entityId: row.id,
      metadata: {
        property_id: params.propertyId,
        storage_path: row.storage_path,
        media_type: row.media_type,
      },
    },
    supabase
  );

  return {
    id: row.id,
    storagePath: row.storage_path,
    signedUrl: await safeSignStoragePath(row.storage_path, params.organizationId),
    mediaType,
    mimeType: row.mime_type,
    isCover: row.is_cover,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export async function uploadPropertyMediaAsset(params: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
  file: File;
  isCover?: boolean;
}): Promise<PropertyMediaItem> {
  if (!ALLOWED_MEDIA_MIMES.has(params.file.type)) {
    throw new Error(
      "Formato no admitido. Sube imágenes (JPG, PNG, WEBP, AVIF) o PDF."
    );
  }

  if (params.file.size > MAX_MEDIA_BYTES) {
    throw new Error("El archivo supera el límite de 15 MB.");
  }

  const supabase = await createServerSupabaseClient();
  const { data: prop } = await supabase
    .from("properties")
    .select("id")
    .eq("id", params.propertyId)
    .eq("organization_id", params.organizationId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!prop) {
    throw new Error("Propiedad no encontrada en tu organización.");
  }

  const [{ count: existingCount }, { count: existingImageCount }] =
    await Promise.all([
      supabase
        .from("property_media")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", params.organizationId)
        .eq("property_id", params.propertyId),
      supabase
        .from("property_media")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", params.organizationId)
        .eq("property_id", params.propertyId)
        .eq("media_type", "image"),
    ]);

  const uploaded = await uploadAsset({
    organizationId: params.organizationId,
    folder: `properties/${params.propertyId}`,
    fileName: params.file.name,
    fileBody: new Uint8Array(await params.file.arrayBuffer()),
    contentType: params.file.type,
  });

  const mediaType =
    params.file.type === "application/pdf" ? "document" : "image";
  const shouldBeCover =
    mediaType === "image" &&
    (Boolean(params.isCover) || (existingImageCount ?? 0) === 0);

  if (shouldBeCover && (existingImageCount ?? 0) > 0) {
    await supabase
      .from("property_media")
      .update({ is_cover: false })
      .eq("organization_id", params.organizationId)
      .eq("property_id", params.propertyId);
  }

  const { data: row, error } = await supabase
    .from("property_media")
    .insert({
      organization_id: params.organizationId,
      property_id: params.propertyId,
      storage_path: uploaded.storagePath,
      media_type: mediaType,
      mime_type: params.file.type,
      file_size_bytes: params.file.size,
      is_cover: shouldBeCover,
      sort_order: existingCount ?? 0,
      uploaded_by: params.actorUserId,
    })
    .select(
      "id, storage_path, media_type, mime_type, is_cover, sort_order, created_at"
    )
    .single();

  if (error || !row) {
    await deleteAsset(uploaded.storagePath, {
      organizationId: params.organizationId,
    }).catch(() => {});
    throw new Error(
      `Archivo subido pero falló el registro en DB: ${error?.message ?? "error"}`
    );
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property_media.uploaded",
      entityType: "property_media",
      entityId: row.id,
      metadata: {
        property_id: params.propertyId,
        storage_path: row.storage_path,
        media_type: row.media_type,
      },
    },
    supabase
  );

  return {
    id: row.id,
    storagePath: row.storage_path,
    signedUrl: await safeSignStoragePath(row.storage_path, params.organizationId),
    mediaType,
    mimeType: row.mime_type,
    isCover: row.is_cover,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export async function setPropertyCoverAsset(params: {
  organizationId: string;
  actorUserId?: string;
  propertyId: string;
  mediaId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: targetMedia, error: lookupError } = await supabase
    .from("property_media")
    .select("id")
    .eq("id", params.mediaId)
    .eq("organization_id", params.organizationId)
    .eq("property_id", params.propertyId)
    .maybeSingle();

  if (lookupError || !targetMedia) {
    throw new Error("No encontramos la imagen seleccionada para esta propiedad.");
  }

  await supabase
    .from("property_media")
    .update({ is_cover: false })
    .eq("organization_id", params.organizationId)
    .eq("property_id", params.propertyId);

  const { error } = await supabase
    .from("property_media")
    .update({ is_cover: true })
    .eq("id", params.mediaId)
    .eq("organization_id", params.organizationId)
    .eq("property_id", params.propertyId);

  if (error) {
    throw new Error(`No se pudo definir la portada: ${error.message}`);
  }

  if (params.actorUserId) {
    await recordAuditLog(
      {
        organizationId: params.organizationId,
        actorType: "user",
        actorId: params.actorUserId,
        action: "property_media.cover_updated",
        entityType: "property",
        entityId: params.propertyId,
        metadata: { media_id: params.mediaId },
      },
      supabase
    );
  }
}

export async function deletePropertyMediaAsset(params: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
  mediaId: string;
}): Promise<void> {
  const supabase = await createServerSupabaseClient();

  const { data: media, error: lookupError } = await supabase
    .from("property_media")
    .select("id, storage_path, is_cover")
    .eq("id", params.mediaId)
    .eq("organization_id", params.organizationId)
    .eq("property_id", params.propertyId)
    .maybeSingle();

  if (lookupError || !media) {
    throw new Error("No encontramos el archivo indicado.");
  }

  await deleteAsset(media.storage_path, {
    organizationId: params.organizationId,
  });

  const { error: deleteError } = await supabase
    .from("property_media")
    .delete()
    .eq("id", media.id)
    .eq("organization_id", params.organizationId);

  if (deleteError) {
    throw new Error(`No se pudo eliminar el registro de media: ${deleteError.message}`);
  }

  if (media.is_cover) {
    const { data: nextImage } = await supabase
      .from("property_media")
      .select("id")
      .eq("organization_id", params.organizationId)
      .eq("property_id", params.propertyId)
      .eq("media_type", "image")
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (nextImage) {
      await supabase
        .from("property_media")
        .update({ is_cover: true })
        .eq("id", nextImage.id)
        .eq("organization_id", params.organizationId);
    }
  }

  await recordAuditLog(
    {
      organizationId: params.organizationId,
      actorType: "user",
      actorId: params.actorUserId,
      action: "property_media.deleted",
      entityType: "property_media",
      entityId: media.id,
      metadata: {
        property_id: params.propertyId,
        storage_path: media.storage_path,
      },
    },
    supabase
  );
}
