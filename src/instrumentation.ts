export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) return;

  const { LangfuseSpanProcessor } = await import("@langfuse/otel");
  const { NodeTracerProvider } = await import("@opentelemetry/sdk-trace-node");
  const { registerTelemetry } = await import("ai");
  const { OpenTelemetry } = await import("@ai-sdk/otel");

  const langfuseSpanProcessor = new LangfuseSpanProcessor({
    exportMode: process.env.VERCEL ? "immediate" : "batched",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  });
  (globalThis as { langfuseSpanProcessor?: unknown }).langfuseSpanProcessor = langfuseSpanProcessor;

  const provider = new NodeTracerProvider({ spanProcessors: [langfuseSpanProcessor] });
  provider.register();
  registerTelemetry(new OpenTelemetry());
}
