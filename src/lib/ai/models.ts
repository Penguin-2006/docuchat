import { createGroq } from "@ai-sdk/groq";
import { createGoogle } from "@ai-sdk/google";
import { createCohere } from "@ai-sdk/cohere";
import { APICallError, wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { env } from "@/lib/env";

const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
const google = createGoogle({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY });

export function isRetryableProviderError(error: unknown) {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? 0;
    return status === 429 || status >= 500 || error.isRetryable;
  }
  return error instanceof Error && /rate limit|overloaded|timeout|ECONNRESET/i.test(error.message);
}

export type FallbackState = { used: boolean };

function fallbackMiddleware(state: FallbackState): LanguageModelMiddleware {
  const fallback = groq(env().FALLBACK_MODEL);
  return {
    wrapGenerate: async ({ doGenerate, params }) => {
      try {
        return await doGenerate();
      } catch (error) {
        if (!isRetryableProviderError(error)) throw error;
        state.used = true;
        return fallback.doGenerate(params);
      }
    },
    wrapStream: async ({ doStream, params }) => {
      try {
        return await doStream();
      } catch (error) {
        if (!isRetryableProviderError(error)) throw error;
        state.used = true;
        return fallback.doStream(params);
      }
    },
  };
}

export function chatModel(state: FallbackState = { used: false }) {
  return wrapLanguageModel({ model: groq(env().CHAT_MODEL), middleware: fallbackMiddleware(state) });
}

export function fastModel() {
  return groq(env().FAST_MODEL);
}

export function guardModel() {
  return groq(env().GUARD_MODEL);
}

export function embeddingModel() {
  return google.embedding(env().EMBEDDING_MODEL);
}

export function rerankingModel() {
  if (!process.env.COHERE_API_KEY) return null;
  return createCohere({ apiKey: process.env.COHERE_API_KEY }).reranking("rerank-v3.5");
}

const PRICING_USD_PER_MILLION: Record<string, { input: number; output: number }> = {
  "openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
  "openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "qwen/qwen3.8-27b": { input: 0.8, output: 4.0 },
};

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number) {
  const price = PRICING_USD_PER_MILLION[model] ?? { input: 0.15, output: 0.6 };
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
