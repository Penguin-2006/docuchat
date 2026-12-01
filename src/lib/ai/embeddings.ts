import { embed, embedMany } from "ai";
import { embeddingModel } from "./models";
import { env } from "@/lib/env";

function options(taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") {
  return { google: { outputDimensionality: env().EMBEDDING_DIMENSIONS, taskType } };
}

export function normalize(vector: number[]) {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

export async function embedDocuments(values: string[]) {
  const { embeddings, usage } = await embedMany({
    model: embeddingModel(),
    values,
    maxParallelCalls: 2,
    maxRetries: 4,
    providerOptions: options("RETRIEVAL_DOCUMENT"),
  });
  return { embeddings: embeddings.map(normalize), tokens: usage.tokens };
}

export async function embedQuery(value: string) {
  const { embedding } = await embed({
    model: embeddingModel(),
    value,
    maxRetries: 3,
    providerOptions: options("RETRIEVAL_QUERY"),
  });
  return normalize(embedding);
}
