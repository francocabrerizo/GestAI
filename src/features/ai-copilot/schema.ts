import { z } from "zod";

export const createAiProposalSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(3, "Escribe una instrucción de al menos 3 caracteres.")
    .max(500, "La instrucción no puede superar los 500 caracteres."),
  pathname: z.string().trim().min(1).default("/"),
});

export const reviewAiProposalSchema = z.object({
  proposalId: z.string().uuid("Identificador de propuesta inválido."),
});

export type CreateAiProposalInput = z.infer<typeof createAiProposalSchema>;
export type ReviewAiProposalInput = z.infer<typeof reviewAiProposalSchema>;
