import { and, count, eq, gte } from "drizzle-orm";
import { db } from "@/lib/db";
import { guardrailEvents, usageEvents } from "@/lib/db/schema";
import { env } from "@/lib/env";

export type GuardrailKind = (typeof guardrailEvents.$inferInsert)["kind"];

export async function recordGuardrail(userId: string, chatId: string | null, kind: GuardrailKind, detail?: unknown) {
  try {
    await db.insert(guardrailEvents).values({ userId, chatId, kind, detail: detail ?? null });
  } catch (error) {
    console.error("guardrail event failed", error);
  }
}

export async function recordUsage(event: typeof usageEvents.$inferInsert) {
  try {
    await db.insert(usageEvents).values(event);
  } catch (error) {
    console.error("usage event failed", error);
  }
}

export async function checkDailyLimit(userId: string) {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const [{ total }] = await db
    .select({ total: count() })
    .from(usageEvents)
    .where(and(eq(usageEvents.userId, userId), eq(usageEvents.kind, "chat"), gte(usageEvents.createdAt, since)));
  const limit = env().DAILY_MESSAGE_LIMIT;
  return { allowed: total < limit, used: total, limit };
}
