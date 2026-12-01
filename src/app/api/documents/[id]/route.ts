import { and, eq } from "drizzle-orm";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const deleted = await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, user.id)))
    .returning({ id: documents.id });
  if (!deleted.length) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(null, { status: 204 });
}
