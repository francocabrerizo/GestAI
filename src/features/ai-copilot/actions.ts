"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, PERMISSIONS } from "@/shared/auth/permissions";
import { getAuthContext } from "@/shared/auth/session";
import type { AiActionProposalRow } from "@/shared/db/types";
import {
  approveAndExecuteAiProposal,
  createScheduleProposalFromPrompt,
  rejectAiActionProposal,
} from "./repository";
import { createAiProposalSchema, reviewAiProposalSchema } from "./schema";

export interface ProposalActionResult {
  ok: boolean;
  proposal?: AiActionProposalRow;
  message?: string;
  error?: string;
}

export async function createAiProposalAction(input: {
  prompt: string;
  pathname: string;
}): Promise<ProposalActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.AI_USE);
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = createAiProposalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Instrucción inválida para Gest AI.",
    };
  }

  try {
    const proposal = await createScheduleProposalFromPrompt({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      prompt: parsed.data.prompt,
      pathname: parsed.data.pathname,
    });

    revalidatePath("/", "layout");

    return {
      ok: true,
      proposal,
      message: proposal.reasoning ?? "Propuesta lista para tu confirmación.",
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo generar la propuesta de agenda.",
    };
  }
}

export async function approveAiProposalAction(
  proposalId: string
): Promise<ProposalActionResult> {
  const ctx = await getAuthContext();
  assertPermission(ctx, PERMISSIONS.AI_USE);
  assertPermission(ctx, PERMISSIONS.CALENDAR_WRITE);

  const parsed = reviewAiProposalSchema.safeParse({ proposalId });
  if (!parsed.success) {
    return { ok: false, error: "Identificador de propuesta inválido." };
  }

  try {
    const result = await approveAndExecuteAiProposal({
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      proposalId: parsed.data.proposalId,
    });

    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/calendar");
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
