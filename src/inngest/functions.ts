import { eq } from "drizzle-orm";
import { inngest } from "./client";
import { db } from "@/lib/db";
import { chunks } from "@/lib/db/schema";
import { EMBED_BATCH_SIZE, embedAndStore, loadDocument, planChunks, setStatus, summarize } from "@/lib/rag/ingest";

export const ingestDocument = inngest.createFunction(
  {
    id: "ingest-document",
    triggers: [{ event: "document/uploaded" }],
    retries: 4,
    concurrency: [{ key: "event.data.userId", limit: 1 }, { limit: 3 }],
    throttle: { limit: 20, period: "1m" },
    onFailure: async ({ event, error }) => {
      const documentId = (event.data.event.data as { documentId: string }).documentId;
      await setStatus(documentId, { status: "failed", error: error.message });
    },
  },
  async ({ event, step }) => {
    const { documentId } = event.data as { documentId: string; userId: string };

    await step.run("mark-processing", () => setStatus(documentId, { status: "processing", progress: 5, error: null }));

    const summary = await step.run("summarize", async () => summarize(await loadDocument(documentId)));

    const total = await step.run("reset-chunks", async () => {
      const doc = await loadDocument(documentId);
      await db.delete(chunks).where(eq(chunks.documentId, documentId));
      const planned = planChunks(doc, summary);
      if (!planned.length) throw new Error("No extractable text found in this file");
      return planned.length;
    });

    for (let start = 0; start < total; start += EMBED_BATCH_SIZE) {
      await step.run(`embed-batch-${start}`, async () => {
        const doc = await loadDocument(documentId);
        const batch = planChunks(doc, summary).slice(start, start + EMBED_BATCH_SIZE);
        await embedAndStore(doc, batch);
        const done = Math.min(start + EMBED_BATCH_SIZE, total);
        await setStatus(documentId, { progress: Math.round(10 + (85 * done) / total) });
      });
    }

    await step.run("mark-ready", () =>
      setStatus(documentId, { status: "ready", progress: 100, chunkCount: total, summary }),
    );
    return { documentId, chunks: total };
  },
);

export const functions = [ingestDocument];
