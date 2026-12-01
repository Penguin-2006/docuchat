import { convertToModelMessages, isStepCount, type UIMessage } from "ai";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { chatModel, type FallbackState } from "@/lib/ai/models";
import { env } from "@/lib/env";
import { SourceRegistry } from "./citations";
import { buildInstructions } from "./prompt";
import { createTools } from "./tools";
import { compactOlderToolResults, loadMemories, summarizeIfNeeded } from "./memory";

export const MAX_STEPS = 6;

export type AgentRunInput = {
  userId: string;
  userName: string;
  chat: { id: string; summary: string | null; summarizedCount: number };
  messages: UIMessage[];
};

export async function prepareAgentRun(input: AgentRunInput) {
  const sources = new SourceRegistry();
  const searches = { count: 0 };
  const fallback: FallbackState = { used: false };
  const tools = createTools({ userId: input.userId, sources, searches });

  const [library, memoryFacts, compaction] = await Promise.all([
    db
      .select({ id: documents.id, title: documents.title, status: documents.status })
      .from(documents)
      .where(eq(documents.userId, input.userId))
      .orderBy(desc(documents.createdAt))
      .limit(40),
    loadMemories(input.userId),
    summarizeIfNeeded({
      chatId: input.chat.id,
      messages: input.messages,
      summary: input.chat.summary,
      summarizedCount: input.chat.summarizedCount,
    }),
  ]);

  const window = compactOlderToolResults(input.messages.slice(compaction.start));
  const messages = await convertToModelMessages(window, { tools, ignoreIncompleteToolCalls: true });

  const instructions = buildInstructions({
    userName: input.userName,
    documents: library,
    memories: memoryFacts,
    conversationSummary: compaction.summary,
    today: new Date().toISOString().slice(0, 10),
  });

  const settings = {
    model: chatModel(fallback),
    instructions,
    messages,
    tools,
    toolApproval: { deleteDocument: "user-approval" as const },
    experimental_toolApprovalSecret: env().TOOL_APPROVAL_SECRET,
    stopWhen: isStepCount(MAX_STEPS),
    prepareStep: ({ stepNumber }: { stepNumber: number }) =>
      stepNumber >= MAX_STEPS - 1 ? { toolChoice: "none" as const } : {},
    maxRetries: 2,
    providerOptions: { groq: { reasoningEffort: "low" } },
  };

  return { settings, sources, searches, fallback, modelId: env().CHAT_MODEL };
}
