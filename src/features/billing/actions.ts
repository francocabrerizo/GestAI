"use server";

import { revalidatePath } from "next/cache";
import {
  assertPermission,
  hasAnyPermission,
  PERMISSIONS,
} from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { FinancialStatus } from "./domain";
import {
  createFinancialEntryRecord,
  getFinancialEntryDocumentSignedUrl,
  updateFinancialEntryStatusRecord,
  uploadFinancialReceiptRecord,
} from "./repository";
import {
  createFinancialEntrySchema,
  updateFinancialEntryStatusSchema,
  type CreateFinancialEntryInput,
} from "./schema";

export interface BillingMutationResult {
  ok: boolean;
  entryId?: string;
  error?: string;
}

export async function createFinancialEntryAction(
  input: CreateFinancialEntryInput
): Promise<BillingMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.BILLING_WRITE);

  const parsed = createFinancialEntrySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos del movimiento financiero.",
    };
  }

  try {
    const entryId = await createFinancialEntryRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      entryType: parsed.data.entryType,
      direction: parsed.data.direction,
      status: parsed.data.status,
      periodMonth: parsed.data.periodMonth || undefined,
      dueDate: parsed.data.dueDate || undefined,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      paymentMethod: parsed.data.paymentMethod || undefined,
      description: parsed.data.description,
      propertyId: parsed.data.propertyId,
      contactId: parsed.data.contactId,
      contractId: parsed.data.contractId,
    });

    revalidatePath("/billing");
    revalidatePath("/leases");
    revalidatePath("/");
    return { ok: true, entryId };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar el movimiento.",
    };
  }
}

export async function updateFinancialEntryStatusAction(input: {
  entryId: string;
  status: FinancialStatus;
  paymentMethod?: string;
}): Promise<BillingMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.BILLING_WRITE);

  const parsed = updateFinancialEntryStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Parámetros inválidos." };
  }

  try {
    await updateFinancialEntryStatusRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      entryId: parsed.data.entryId,
      status: parsed.data.status,
      paymentMethod: parsed.data.paymentMethod || undefined,
    });

    revalidatePath("/billing");
    revalidatePath("/leases");
    revalidatePath("/maintenance");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado.",
    };
  }
}

const ALLOWED_RECEIPT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "application/pdf",
]);

function resolveAllowedReceiptMime(file: File): string | null {
  const cleanMime = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleanMime && cleanMime !== "application/octet-stream") {
    return ALLOWED_RECEIPT_MIMES.has(cleanMime) ? cleanMime : null;
  }
  const ext = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "avif") return "image/avif";
  if (ext === "pdf") return "application/pdf";
  return null;
}

export async function uploadFinancialReceiptAction(
  formData: FormData
): Promise<BillingMutationResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.BILLING_WRITE);

  const entryId = String(formData.get("entryId") ?? "").trim();
  const file = formData.get("file");

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      entryId
    )
  ) {
    return { ok: false, error: "Identificador de movimiento inválido." };
  }

  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Adjunta un comprobante válido (PDF o imagen)." };
  }

  if (file.size > 10 * 1024 * 1024) {
    return { ok: false, error: "El comprobante no puede superar los 10 MB." };
  }

  const resolvedMime = resolveAllowedReceiptMime(file);
  if (!resolvedMime) {
    return {
      ok: false,
      error: "Formato de comprobante no admitido. Sube PDF, JPG, PNG, WEBP o AVIF.",
    };
  }

  try {
    await uploadFinancialReceiptRecord({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      entryId,
      file,
      contentType: resolvedMime,
    });

    revalidatePath("/billing");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo subir el comprobante.",
    };
  }
}

export async function getFinancialEntryDocumentUrlAction(input: {
  entryId: string;
  kind: "receipt" | "settlement_pdf";
}): Promise<{ ok: boolean; url?: string; error?: string }> {
  const ctx = await getAuthContext();
  if (
    !hasAnyPermission(ctx, [PERMISSIONS.BILLING_READ, PERMISSIONS.BILLING_WRITE])
  ) {
    return {
      ok: false,
      error: "No tienes permisos para ver documentos de facturación.",
    };
  }

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.entryId
    )
  ) {
    return { ok: false, error: "Identificador de movimiento inválido." };
  }

  if (input.kind !== "receipt" && input.kind !== "settlement_pdf") {
    return { ok: false, error: "Tipo de documento inválido." };
  }

  try {
    const url = await getFinancialEntryDocumentSignedUrl({
      organizationId: ctx.organization.id,
      entryId: input.entryId,
      kind: input.kind,
    });
    return { ok: true, url };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo abrir el documento privado.",
    };
  }
}
