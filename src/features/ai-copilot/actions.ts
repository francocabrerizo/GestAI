"use server";

import { revalidatePath } from "next/cache";
import { runGestAiCopilotTurn } from "@/shared/ai/tools";
import { assertPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { AiActionProposalRow } from "@/shared/db/types";
import {
  approveAndExecuteAiProposal,
  getPendingProposalById,
  rejectAiActionProposal,
} from "./repository";
import { createAiProposalSchema, reviewAiProposalSchema } from "./schema";

export interface ProposalActionResult {
  ok: boolean;
  proposal?: AiActionProposalRow;
  proposals?: AiActionProposalRow[];
  message?: string;
  usedLlm?: boolean;
  provider?: string;
  model?: string;
  error?: string;
}

export async function createAiProposalAction(input: {
  prompt: string;
  pathname: string;
}): Promise<ProposalActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.AI_USE);

  const parsed = createAiProposalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Instrucción inválida para Gest AI.",
    };
  }

  try {
    const turn = await runGestAiCopilotTurn({
      organizationId: ctx.organization.id,
      organizationName: ctx.organization.name,
      timezone: ctx.organization.timezone,
      userId: ctx.user.id,
      userName: ctx.user.fullName,
      permissionSubject: {
        permissions: ctx.permissions,
        role: { isSystemOwner: ctx.role.isSystemOwner },
      },
      pathname: parsed.data.pathname,
      prompt: parsed.data.prompt,
    });

    if (turn.createdProposals.length > 0) {
      revalidatePath("/", "layout");
      revalidatePath("/ai");
    }

    return {
      ok: true,
      proposal: turn.createdProposals[0],
      proposals: turn.createdProposals,
      message: turn.answer,
      usedLlm: turn.usedLlm,
      provider: turn.provider,
      model: turn.model,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo procesar tu solicitud con Gest AI.",
    };
  }
}

export async function approveAiProposalAction(
  proposalId: string
): Promise<ProposalActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.AI_USE);

  const parsed = reviewAiProposalSchema.safeParse({ proposalId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propuesta inválido." };
  }

  try {
    const existing = await getPendingProposalById(
      ctx.organization.id,
      parsed.data.proposalId
    );

    // Validación granular RBAC en servidor según el tipo de acción a ejecutar
    switch (existing.action_type) {
      case "create_calendar_event":
        assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);
        break;
      case "create_property":
        assertPermission(ctx, PERMISSIONS.PROPERTIES_WRITE);
        break;
      case "create_contact":
        assertPermission(ctx, PERMISSIONS.CONTACTS_WRITE);
        break;
      case "enable_human_takeover":
        assertPermission(ctx, PERMISSIONS.CHAT_WRITE);
        break;
      default:
        assertPermission(ctx, PERMISSIONS.DASHBOARD_READ);
        break;
    }

    const result = await approveAndExecuteAiProposal({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      existing,
      timezone: ctx.organization.timezone,
    });

    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/calendar");
    revalidatePath("/properties");
    revalidatePath("/contacts");
    revalidatePath("/chat");
    revalidatePath("/pipeline");
    revalidatePath("/ai");

    return {
      ok: true,
      proposal: result.proposal,
      message: result.summary,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo ejecutar la propuesta.",
    };
  }
}

export async function rejectAiProposalAction(
  proposalId: string
): Promise<ProposalActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.AI_USE);

  const parsed = reviewAiProposalSchema.safeParse({ proposalId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propuesta inválido." };
  }

  try {
    const proposal = await rejectAiActionProposal({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      proposalId: parsed.data.proposalId,
    });

    revalidatePath("/", "layout");
    revalidatePath("/ai");

    return {
      ok: true,
      proposal,
      message: "Propuesta rechazada y registrada en auditoría.",
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo rechazar la propuesta.",
    };
  }
}
