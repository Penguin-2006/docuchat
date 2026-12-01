import type { UIMessage } from "ai";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { chats, messages } from "@/lib/db/schema";

export async function createChat(userId: string) {
  const [empty] = await db
    .select({ id: chats.id })
    .from(chats)
    .where(
      and(
        eq(chats.userId, userId),
        sql`not exists (select 1 from ${messages} where ${messages.chatId} = ${chats.id})`,
      ),
    )
    .orderBy(desc(chats.createdAt))
    .limit(1);
  if (empty) return empty.id;
  const [chat] = await db.insert(chats).values({ userId }).returning({ id: chats.id });
  return chat.id;
}

export async function getChat(userId: string, chatId: string) {
  const [chat] = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)));
  return chat ?? null;
}

export async function listChats(userId: string) {
  return db
    .select({ id: chats.id, title: chats.title, updatedAt: chats.updatedAt })
    .from(chats)
    .where(eq(chats.userId, userId))
    .orderBy(desc(chats.updatedAt))
    .limit(30);
}

export async function loadMessages(chatId: string): Promise<UIMessage[]> {
  const rows = await db.select().from(messages).where(eq(messages.chatId, chatId)).orderBy(asc(messages.createdAt));
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: row.parts as UIMessage["parts"],
    ...(row.metadata ? { metadata: row.metadata } : {}),
  }));
}

export function mergeIncoming(previous: UIMessage[], incoming: UIMessage) {
  const index = previous.findIndex((m) => m.id === incoming.id);
  if (index === -1) return [...previous, incoming];
  return [...previous.slice(0, index), incoming, ...previous.slice(index + 1)];
}

export async function saveMessages(chatId: string, all: UIMessage[]) {
  if (!all.length) return;
  const base = Date.now() - all.length;
  await db
    .insert(messages)
    .values(
      all.map((m, i) => ({
        id: m.id,
        chatId,
        role: m.role,
        parts: m.parts as unknown[],
        metadata: (m.metadata as object | undefined) ?? null,
        createdAt: new Date(base + i),
      })),
    )
    .onConflictDoUpdate({
      target: messages.id,
      set: { parts: sql`excluded.parts`, metadata: sql`excluded.metadata` },
      setWhere: sql`${messages.chatId} = ${chatId}`,
    });
  await db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, chatId));
}

export async function setTitleIfNew(chatId: string, firstUserText: string) {
  const title = firstUserText.replace(/\s+/g, " ").trim().slice(0, 60) || "New chat";
  await db
    .update(chats)
    .set({ title })
    .where(and(eq(chats.id, chatId), eq(chats.title, "New chat")));
}
