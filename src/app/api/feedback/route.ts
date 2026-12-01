import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { chats, feedback, messages } from "@/lib/db/schema";
import { flushTracing, scoreTrace } from "@/lib/tracing";
import type { ChatMetadata } from "@/lib/types";

const schema = z.object({
  messageId: z.string().min(1),
  value: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(500).optional(),
});

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { messageId, value, comment } = parsed.data;

  const [row] = await db
    .select({ metadata: messages.metadata })
    .from(messages)
    .innerJoin(chats, eq(chats.id, messages.chatId))
    .where(and(eq(messages.id, messageId), eq(chats.userId, user.id)));
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });

  await db
    .insert(feedback)
    .values({ userId: user.id, messageId, value, comment })
    .onConflictDoUpdate({ target: [feedback.userId, feedback.messageId], set: { value, comment } });

  scoreTrace((row.metadata as ChatMetadata | null)?.traceId, "user_feedback", value, comment);
  await flushTracing();
  return Response.json({ ok: true });
}
