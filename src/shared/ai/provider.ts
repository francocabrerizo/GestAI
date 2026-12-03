import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export type LlmProviderName = "gemini" | "openai";

export interface LlmConfigStatus {
  configured: boolean;
  provider: LlmProviderName;
  model: string;
}

function resolveProviderName(): LlmProviderName {
  const raw = process.env.LLM_PROVIDER?.trim().toLowerCase();
  if (raw === "openai") return "openai";
  return "gemini";
}

function resolveApiKey(provider: LlmProviderName): string | null {
  const genericKey = process.env.LLM_API_KEY?.trim();
  if (genericKey) return genericKey;

  if (provider === "openai") {
    return process.env.OPENAI_API_KEY?.trim() || null;
  }

  return (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    null
  );
}

function resolveModelId(provider: LlmProviderName): string {
  const explicit = process.env.LLM_MODEL?.trim();
  if (explicit) return explicit;
  return provider === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash";
}

/**
 * Devuelve metadata segura de configuración LLM (sin exponer jamás la API key).
 */
export function getLlmConfigStatus(): LlmConfigStatus {
  const provider = resolveProviderName();
  const model = resolveModelId(provider);
  const apiKey = resolveApiKey(provider);

  return {
    configured: Boolean(apiKey),
    provider,
    model,
  };
}

/**
 * Crea el modelo agnóstico vía Vercel AI SDK (exclusivo de servidor).
 * Retorna `null` si no existe `LLM_API_KEY` configurada para degradar con honestidad.
 */
export function resolveLanguageModel(): {
  model: LanguageModel;
  provider: LlmProviderName;
  modelId: string;
} | null {
  const provider = resolveProviderName();
  const apiKey = resolveApiKey(provider);
  if (!apiKey) return null;

  const modelId = resolveModelId(provider);

  if (provider === "openai") {
    const openai = createOpenAI({ apiKey });
    return {
      model: openai(modelId),
      provider,
      modelId,
    };
  }

  const google = createGoogleGenerativeAI({ apiKey });
  return {
    model: google(modelId),
    provider,
    modelId,
  };
}
