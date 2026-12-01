import { generateText, isTextUIPart, type UIMessage } from "ai";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { chats, memories } from "@/lib/db/schema";
import { fastModel } from "@/lib/ai/models";

export const KEEP_RECENT_MESSAGES = 8;
const SUMMARIZE_BATCH = 4;

export async function loadMemories(userId: string) {
  const rows = await db
    .select({ content: memories.content })
    .from(memories)
    .where(eq(memories.userId, userId))
    .orderBy(desc(memories.createdAt))
    .limit(20);
  return rows.map((r) => r.content);
}

function messageText(message: UIMessage) {
  return message.parts
    .filter(isTextUIPart)
    .map((p) => p.text)
    .join(" ")
    .trim();
}

export function compactOlderToolResults(messages: UIMessage[]): UIMessage[] {
  const lastIndex = messages.length - 1;
  return messages.map((message, index) => {
    if (index === lastIndex || message.role !== "assistant") return message;
    return { ...message, parts: message.parts.filter((part) => part.type === "text") };
  });
}

export function recentWindow(messages: UIMessage[], keep = KEEP_RECENT_MESSAGES) {
  let start = Math.max(0, messages.length - keep);
  while (start > 0 && messages[start].role !== "user") start -= 1;
  return { start, recent: messages.slice(start) };
}

export async function summarizeIfNeeded(params: {
  chatId: string;
  messages: UIMessage[];
  summary: string | null;
  summarizedCount: number;
}) {
  const { start } = recentWindow(params.messages);
  if (start - params.summarizedCount < SUMMARIZE_BATCH || !process.env.GROQ_API_KEY) {
    return { summary: params.summary, start: params.summarizedCount };
  }
  const toSummarize = params.messages
    .slice(params.summarizedCount, start)
    .map((m) => `${m.role}: ${messageText(m)}`)
    .join("\n")
    .slice(0, 8000);
  try {
    const { text } = await generateText({
      model: fastModel(),
      instructions:
        "Update the running summary of a conversation between a user and a document Q&A assistant. Keep facts the user stated, questions asked, answers given with their document names, and open threads. Max 150 words. Output only the summary.",
      prompt: `Current summary:\n${params.summary ?? "(none)"}\n\nNew messages:\n${toSummarize}`,
      maxRetries: 2,
      telemetry: { functionId: "conversation-compaction" },
    });
    await db.update(chats).set({ summary: text.trim(), summarizedCount: start }).where(eq(chats.id, params.chatId));
    return { summary: text.trim(), start };
  } catch {
    return { summary: params.summary, start };
  }
}
