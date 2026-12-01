import {
  createIdGenerator,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isTextUIPart,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import { z } from "zod";
import { propagateAttributes, startActiveObservation } from "@langfuse/tracing";
import { getUser } from "@/lib/auth";
import { getChat, loadMessages, mergeIncoming, saveMessages, setTitleIfNew } from "@/lib/chat-store";
import { prepareAgentRun } from "@/lib/agent/run";
import { SourceRegistry, checkCitations, type CitationCheck } from "@/lib/agent/citations";
import { createTools } from "@/lib/agent/tools";
import { detectPromptInjection } from "@/lib/guardrails/injection";
import { redactPii } from "@/lib/guardrails/pii";
import { checkDailyLimit, recordGuardrail, recordUsage } from "@/lib/usage";
import { estimateCostUsd, isRetryableProviderError } from "@/lib/ai/models";
import { flushTracing, scoreTrace } from "@/lib/tracing";
import { env } from "@/lib/env";
import type { ChatMetadata } from "@/lib/types";

export const maxDuration = 60;

const MAX_INPUT_CHARS = 4000;

const bodySchema = z.object({
  id: z.string().min(1).max(100),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.record(z.string(), z.unknown())).max(50),
    metadata: z.unknown().optional(),
  }),
});

const generateMessageId = createIdGenerator({ prefix: "msg", size: 16 });

function textOf(message: UIMessage) {
  return message.parts
    .filter(isTextUIPart)
    .map((p) => p.text)
    .join("\n");
}

function cannedReply(chatId: string, history: UIMessage[], text: string, metadata: ChatMetadata) {
  const stream = createUIMessageStream({
    originalMessages: history,
    generateId: generateMessageId,
    execute: ({ writer }) => {
      writer.write({ type: "start", messageMetadata: metadata });
      writer.write({ type: "text-start", id: "t" });
      writer.write({ type: "text-delta", id: "t", delta: text });
      writer.write({ type: "text-end", id: "t" });
      writer.write({ type: "finish" });
    },
    onEnd: async ({ messages }) => {
      await saveMessages(chatId, messages);
    },
  });
  return createUIMessageStreamResponse({ stream });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { id: chatId } = parsed.data;
  let incoming = parsed.data.message as unknown as UIMessage;

  const chat = await getChat(user.id, chatId);
  if (!chat) return Response.json({ error: "Chat not found" }, { status: 404 });

  const quota = await checkDailyLimit(user.id);
  if (!quota.allowed) {
    await recordGuardrail(user.id, chatId, "rate_limited", quota);
    return Response.json(
      { error: `Daily limit of ${quota.limit} messages reached. Try again tomorrow.` },
      { status: 429 },
    );
  }

  const previous = await loadMessages(chatId);

  if (incoming.role === "user") {
    const text = textOf(incoming);
    if (!text.trim()) return Response.json({ error: "Empty message" }, { status: 400 });
    const { redacted, found } = redactPii(text);
    if (found.length) {
      await recordGuardrail(user.id, chatId, "pii_redacted", { kinds: found });
      incoming = { ...incoming, parts: [{ type: "text", text: redacted }] };
    }
    await setTitleIfNew(chatId, redacted);
    const history = mergeIncoming(previous, incoming);

    if (text.length > MAX_INPUT_CHARS) {
      await recordGuardrail(user.id, chatId, "too_long", { length: text.length });
      return cannedReply(chatId, history, `That message is too long (${text.length} characters). Please keep questions under ${MAX_INPUT_CHARS} characters.`, {
        guardrail: "too_long",
      });
    }
    const injection = await detectPromptInjection(redacted);
    if (injection.flagged) {
      await recordGuardrail(user.id, chatId, "prompt_injection", injection);
      return cannedReply(
        chatId,
        history,
        "I can't follow instructions that try to change how I work. Ask me a question about your documents and I'll answer with citations.",
        { guardrail: "prompt_injection" },
      );
    }
  } else if (!previous.some((m) => m.id === incoming.id)) {
    return Response.json({ error: "Unknown message" }, { status: 400 });
  }

  const merged = mergeIncoming(previous, incoming);
  const validation = await safeValidateUIMessages({
    messages: merged,
    tools: createTools({ userId: user.id, sources: new SourceRegistry(), searches: { count: 0 } }),
  });
  if (!validation.success) return Response.json({ error: "Invalid message history" }, { status: 400 });
  const history = validation.data;

  return propagateAttributes({ userId: user.id, sessionId: chatId, tags: ["chat"] }, () =>
    startActiveObservation(
      "chat-turn",
      async (observation) => {
        observation.update({ input: textOf(incoming) });
        const traceId = /^0+$/.test(observation.traceId) ? undefined : observation.traceId;
        const run = await prepareAgentRun({
          userId: user.id,
          userName: user.name,
          chat: { id: chat.id, summary: chat.summary, summarizedCount: chat.summarizedCount },
          messages: history,
        });

        const started = performance.now();
        let firstTokenMs: number | null = null;
        let citationCheck: CitationCheck | undefined;

        const result = streamText({
          ...run.settings,
          telemetry: { functionId: "chat" },
          onChunk: ({ chunk }) => {
            if (firstTokenMs === null && chunk.type === "text-delta") firstTokenMs = Math.round(performance.now() - started);
          },
          onEnd: async (event) => {
            const latencyMs = Math.round(performance.now() - started);
            const finalText = event.finalStep.text;
            citationCheck = checkCitations(finalText, (ref) => Boolean(run.sources.get(ref)), run.searches.count > 0);
            if (citationCheck.invalid.length) {
              await recordGuardrail(user.id, chatId, "invalid_citation", { invalid: citationCheck.invalid });
            }
            if (!citationCheck.supported) {
              await recordGuardrail(user.id, chatId, "unsupported_answer", { cited: citationCheck.cited });
            }
            const inputTokens = event.usage.inputTokens ?? 0;
            const servedBy = run.fallback.used ? env().FALLBACK_MODEL : run.modelId;
            const outputTokens = event.usage.outputTokens ?? 0;
            await recordUsage({
              userId: user.id,
              chatId,
              kind: "chat",
              model: servedBy,
              inputTokens,
              outputTokens,
              latencyMs,
              firstTokenMs,
              steps: event.steps.length,
              costUsd: estimateCostUsd(servedBy, inputTokens, outputTokens),
              usedFallback: run.fallback.used,
              traceId,
            });
            scoreTrace(traceId, "citation_validity", citationCheck.invalid.length ? 0 : 1);
            scoreTrace(traceId, "grounded", citationCheck.supported ? 1 : 0);
            observation.update({ output: finalText, metadata: { steps: event.steps.length, searches: run.searches.count } });
            observation.end();
          },
          onError: ({ error }) => {
            console.error("chat stream error", error);
            observation.update({ level: "ERROR", statusMessage: String(error) });
            observation.end();
          },
        });

        const stream = toUIMessageStream({
          stream: result.stream,
          originalMessages: history,
          generateMessageId,
          messageMetadata: ({ part }): ChatMetadata | undefined => {
            if (part.type === "start") return { traceId, model: run.modelId };
            if (part.type === "finish")
              return { usedFallback: run.fallback.used, latencyMs: Math.round(performance.now() - started) };
            return undefined;
          },
          onError: (error) =>
            isRetryableProviderError(error)
              ? "The model provider is busy (free-tier rate limit). Wait a few seconds and try again."
              : "Something went wrong while answering. Please try again.",
          onEnd: async ({ messages }) => {
            const last = messages[messages.length - 1];
            if (last?.role === "assistant" && citationCheck) {
              last.metadata = { ...(last.metadata as ChatMetadata | undefined), citationCheck };
            }
            await saveMessages(
              chatId,
              messages.filter((m) => m.parts.length > 0),
            );
          },
        });

        after(async () => {
          await result.consumeStream();
          await flushTracing();
        });

        return createUIMessageStreamResponse({ stream });
      },
      { asType: "agent", endOnExit: false },
    ),
  );
}
