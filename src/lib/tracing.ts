import { LangfuseClient } from "@langfuse/client";

export const tracingEnabled = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);

let client: LangfuseClient | null = null;

export function langfuse() {
  if (!tracingEnabled) return null;
  if (!client) client = new LangfuseClient();
  return client;
}

export async function flushTracing() {
  if (!tracingEnabled) return;
  const processor = (globalThis as { langfuseSpanProcessor?: { forceFlush: () => Promise<void> } }).langfuseSpanProcessor;
  await Promise.allSettled([processor?.forceFlush(), langfuse()?.flush()]);
}

export function scoreTrace(traceId: string | undefined, name: string, value: number, comment?: string) {
  if (!traceId) return;
  langfuse()?.score.create({ traceId, name, value, comment });
}
