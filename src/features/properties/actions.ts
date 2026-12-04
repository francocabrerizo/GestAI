"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type {
  PropertyDetailData,
  PropertyListItem,
  PropertyMediaItem,
} from "./domain";
import {
  createOrganizationProperty,
  deletePropertyMediaAsset,
  getPropertyPanelDetail,
  quickUpdateOrganizationProperty,
  setPropertyCoverAsset,
  softDeleteOrganizationProperty,
  updateOrganizationProperty,
  uploadPropertyMediaAsset,
} from "./repository";
import {
  createPropertySchema,
  propertyIdSchema,
  propertyMediaIdSchema,
  quickUpdatePropertySchema,
  updatePropertySchema,
  type CreatePropertyInput,
  type QuickUpdatePropertyInput,
  type UpdatePropertyInput,
} from "./schema";

export interface PropertyActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function createPropertyAction(
  input: CreatePropertyInput
): Promise<PropertyActionResult<{ id: string }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = createPropertySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la propiedad.",
    };
  }

  try {
    const created = await createOrganizationProperty({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/properties");
    return { ok: true, data: created };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo crear la propiedad.",
    };
  }
}

export async function updatePropertyAction(
  input: UpdatePropertyInput
): Promise<PropertyActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = updatePropertySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la propiedad.",
    };
  }

  try {
    await updateOrganizationProperty({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/properties");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la propiedad.",
    };
  }
}

export async function quickUpdatePropertyAction(
  input: QuickUpdatePropertyInput
): Promise<
  PropertyActionResult<{
    status: PropertyListItem["status"];
    category: PropertyListItem["category"];
    assignedAgentId: string | null;
  }>
> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = quickUpdatePropertySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "No se pudo aplicar el cambio.",
    };
  }

  try {
    const updated = await quickUpdateOrganizationProperty({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/properties");
    return { ok: true, data: updated };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la propiedad.",
    };
  }
}

export async function softDeletePropertyAction(
  propertyId: string
): Promise<PropertyActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = propertyIdSchema.safeParse({ propertyId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propiedad inválido." };
  }

  try {
    await softDeleteOrganizationProperty({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
    });
    revalidatePath("/properties");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo archivar la propiedad.",
    };
  }
}

export async function getPropertyDetailAction(
  propertyId: string
): Promise<PropertyActionResult<PropertyDetailData>> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [
      PERMISSIONS.PROPERTIES_READ,
      PERMISSIONS.PROPERTIES_WRITE,
    ])
  ) {
    assertPermission(ctx, PERMISSIONS.PROPERTIES_READ);
  }

  const parsed = propertyIdSchema.safeParse({ propertyId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propiedad inválido." };
  }

  try {
    const detail = await getPropertyPanelDetail(
      ctx.organization.id,
      parsed.data.propertyId
    );
    return { ok: true, data: detail };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cargar el detalle de la propiedad.",
    };
  }
}

export async function uploadPropertyMediaAction(
  formData: FormData
): Promise<PropertyActionResult<PropertyMediaItem>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const propertyId = String(formData.get("propertyId") ?? "");
  const file = formData.get("file");

  const parsed = propertyIdSchema.safeParse({ propertyId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propiedad inválido." };
  }

  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecciona una imagen o PDF válido." };
  }

  try {
    const media = await uploadPropertyMediaAsset({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
      file,
    });
    revalidatePath("/properties");
    return { ok: true, data: media };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo subir el archivo.",
    };
  }
}

export async function setPropertyCoverAction(input: {
  propertyId: string;
  mediaId: string;
}): Promise<PropertyActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = propertyMediaIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos para definir portada." };
  }

  try {
    await setPropertyCoverAsset({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
      mediaId: parsed.data.mediaId,
    });
    revalidatePath("/properties");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la portada.",
    };
  }
}

export async function deletePropertyMediaAction(input: {
  propertyId: string;
  mediaId: string;
}): Promise<PropertyActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);

  const parsed = propertyMediaIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos para eliminar archivo." };
  }

  try {
    await deletePropertyMediaAsset({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      propertyId: parsed.data.propertyId,
      mediaId: parsed.data.mediaId,
    });
    revalidatePath("/properties");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo eliminar el archivo.",
    };
  }
}
