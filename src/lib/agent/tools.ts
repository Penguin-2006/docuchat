import { tool } from "ai";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { startObservation } from "@langfuse/tracing";
import { db } from "@/lib/db";
import { documents, memories } from "@/lib/db/schema";
import { hybridSearch } from "@/lib/rag/search";
import type { SourceRegistry } from "./citations";

const MAX_RESULT_CHARS = 1100;
const MAX_MEMORIES = 50;

export type ToolDeps = { userId: string; sources: SourceRegistry; searches: { count: number } };

export function createTools(deps: ToolDeps) {
  return {
    searchDocuments: tool({
      description:
        "Hybrid keyword + semantic search over the user's uploaded documents. Returns up to 5 passages, each with a ref like S1 to cite. Use specific keywords from the question. Searches every document unless documentIds is given.",
      inputSchema: z.object({
        query: z.string().min(2).max(300).describe("A focused search query, not the full conversation"),
        documentIds: z.array(z.string()).max(10).optional().describe("Only when the user explicitly names a document. Leave empty to search all documents."),
      }),
      execute: async ({ query, documentIds }) => {
        deps.searches.count += 1;
        const observation = startObservation("hybrid-search", { input: { query, documentIds } }, { asType: "retriever" });
        try {
          const hits = await hybridSearch({ userId: deps.userId, query, documentIds, limit: 5 });
          const results = hits.map((hit) => {
            const source = deps.sources.register({
              chunkId: hit.chunkId,
              documentId: hit.documentId,
              documentTitle: hit.documentTitle,
              page: hit.page,
              section: hit.headingPath,
              text: hit.content.length > MAX_RESULT_CHARS ? `${hit.content.slice(0, MAX_RESULT_CHARS)}…` : hit.content,
            });
            return { ...source, score: Number(hit.score.toFixed(4)) };
          });
          observation.update({ output: results.map((r) => ({ ref: r.ref, doc: r.documentTitle, chunkId: r.chunkId })) });
          return results.length
            ? { results }
            : { results, note: "No matching passages. Try different keywords or tell the user the documents do not cover this." };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          observation.update({ level: "ERROR", statusMessage: message });
          return { results: [], error: `Search failed: ${message}. Tell the user search is temporarily unavailable.` };
        } finally {
          observation.end();
        }
      },
    }),

    listDocuments: tool({
      description: "List the user's documents with their status, chunk count and one-line summary.",
      inputSchema: z.object({}),
      execute: async () => {
        const rows = await db
          .select({
            id: documents.id,
            title: documents.title,
            status: documents.status,
            chunkCount: documents.chunkCount,
            summary: documents.summary,
          })
          .from(documents)
          .where(eq(documents.userId, deps.userId))
          .orderBy(desc(documents.createdAt))
          .limit(50);
        return { documents: rows };
      },
    }),

    saveMemory: tool({
      description:
        "Save one short durable fact or preference the user explicitly asked you to remember, for future conversations.",
      inputSchema: z.object({ fact: z.string().min(3).max(300) }),
      execute: async ({ fact }) => {
        const [{ total }] = await db.select({ total: count() }).from(memories).where(eq(memories.userId, deps.userId));
        if (total >= MAX_MEMORIES) return { saved: false, reason: "Memory is full" };
        await db.insert(memories).values({ userId: deps.userId, content: fact.trim() }).onConflictDoNothing();
        return { saved: true };
      },
    }),

    deleteDocument: tool({
      description: "Permanently delete one of the user's documents and its index. Requires the user's approval.",
      inputSchema: z.object({
        documentId: z.string().describe("Id from the library list"),
          reason: z.string().max(200).describe("Short reason taken from the user's request, e.g. \"user asked to delete it\""),
      }),
      execute: async ({ documentId }) => {
        const deleted = await db
          .delete(documents)
          .where(and(eq(documents.id, documentId), eq(documents.userId, deps.userId)))
          .returning({ title: documents.title });
        return deleted.length ? { deleted: true, title: deleted[0].title } : { deleted: false, reason: "Document not found" };
      },
    }),
  };
}

export type AgentTools = ReturnType<typeof createTools>;
