"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { ContactHistoryData, ContactStatus } from "./domain";
import {
  createOrganizationContact,
  getContactHistoryDetail,
  quickUpdateOrganizationContact,
  softDeleteOrganizationContact,
  updateOrganizationContact,
  uploadContactAvatarAsset,
} from "./repository";
import {
  contactIdSchema,
  createContactSchema,
  quickUpdateContactSchema,
  updateContactSchema,
  type CreateContactInput,
  type QuickUpdateContactInput,
  type UpdateContactInput,
} from "./schema";

export interface ContactActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function createContactAction(
  input: CreateContactInput
): Promise<ContactActionResult<{ id: string }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);

  const parsed = createContactSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del contacto.",
    };
  }

  try {
    const created = await createOrganizationContact({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/contacts");
    revalidatePath("/properties");
    return { ok: true, data: created };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No se pudo crear el contacto.",
    };
  }
}

export async function updateContactAction(
  input: UpdateContactInput
): Promise<ContactActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);

  const parsed = updateContactSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del contacto.",
    };
  }

  try {
    await updateOrganizationContact({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/contacts");
    revalidatePath("/properties");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el contacto.",
    };
  }
}

export async function quickUpdateContactAction(
  input: QuickUpdateContactInput
): Promise<
  ContactActionResult<{ status: ContactStatus; assignedTo: string | null }>
> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);

  const parsed = quickUpdateContactSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "No se pudo aplicar el cambio.",
    };
  }

  try {
    const updated = await quickUpdateOrganizationContact({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      input: parsed.data,
    });
    revalidatePath("/contacts");
    return { ok: true, data: updated };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el contacto.",
    };
  }
}

export async function uploadContactAvatarAction(
  formData: FormData
): Promise<ContactActionResult<{ signedUrl: string | null }>> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);

  const contactId = String(formData.get("contactId") ?? "");
  const file = formData.get("file");

  const parsed = contactIdSchema.safeParse({ contactId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de contacto inválido." };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecciona una foto válida." };
  }

  try {
    const signedUrl = await uploadContactAvatarAsset({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      contactId: parsed.data.contactId,
      file,
    });
    revalidatePath("/contacts");
    return { ok: true, data: { signedUrl } };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo subir la foto del contacto.",
    };
  }
}

export async function softDeleteContactAction(
  contactId: string
): Promise<ContactActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);

  const parsed = contactIdSchema.safeParse({ contactId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de contacto inválido." };
  }

  try {
    await softDeleteOrganizationContact({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      contactId: parsed.data.contactId,
    });
    revalidatePath("/contacts");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo eliminar el contacto.",
    };
  }
}

export async function getContactHistoryAction(
  contactId: string
): Promise<ContactActionResult<ContactHistoryData>> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [
      PERMISSIONS.CONTACTS_READ,
      PERMISSIONS.CONTACTS_WRITE,
    ])
  ) {
    assertPermission(ctx, PERMISSIONS.CONTACTS_READ);
  }

  const parsed = contactIdSchema.safeParse({ contactId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de contacto inválido." };
  }

  try {
    const history = await getContactHistoryDetail(
      ctx.organization.id,
      parsed.data.contactId
    );
    return { ok: true, data: history };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cargar el historial del contacto.",
    };
  }
}
