import { rerank } from "ai";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { chunks, documents } from "@/lib/db/schema";
import { embedQuery } from "@/lib/ai/embeddings";
import { rerankingModel } from "@/lib/ai/models";

export type SearchHit = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  page: number | null;
  headingPath: string | null;
  content: string;
  score: number;
};

export type SearchOptions = {
  userId: string;
  query: string;
  documentIds?: string[];
  limit?: number;
  candidates?: number;
};

export function reciprocalRankFusion(lists: string[][], k = 60) {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id, score]) => ({ id, score }));
}

function scope(userId: string, documentIds?: string[]) {
  const conditions = [eq(chunks.userId, userId), eq(chunks.flagged, false), eq(documents.status, "ready")];
  if (documentIds?.length) conditions.push(inArray(chunks.documentId, documentIds));
  return and(...conditions);
}

export async function vectorSearch(userId: string, embedding: number[], candidates: number, documentIds?: string[]) {
  const vector = `[${embedding.join(",")}]`;
  const rows = await db
    .select({ id: chunks.id })
    .from(chunks)
    .innerJoin(documents, eq(documents.id, chunks.documentId))
    .where(scope(userId, documentIds))
    .orderBy(sql`${chunks.embedding} <=> ${vector}::vector`)
    .limit(candidates);
  return rows.map((r) => r.id);
}

export function toOrQuery(query: string) {
  const terms = [...new Set((query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1))];
  return terms.slice(0, 16).join(" | ");
}

export async function keywordSearch(userId: string, query: string, candidates: number, documentIds?: string[]) {
  const orQuery = toOrQuery(query);
  if (!orQuery) return [];
  const tsquery = sql`to_tsquery('english', ${orQuery})`;
  const rows = await db
    .select({ id: chunks.id })
    .from(chunks)
    .innerJoin(documents, eq(documents.id, chunks.documentId))
    .where(and(scope(userId, documentIds), sql`${chunks.tsv} @@ ${tsquery}`))
    .orderBy(sql`ts_rank_cd(${chunks.tsv}, ${tsquery}) desc`)
    .limit(candidates);
  return rows.map((r) => r.id);
}

export function diversify<T extends { documentId: string }>(ranked: T[], limit: number, maxPerDocument = 3) {
  const picked: T[] = [];
  const overflow: T[] = [];
  const perDocument = new Map<string, number>();
  for (const hit of ranked) {
    const used = perDocument.get(hit.documentId) ?? 0;
    if (used < maxPerDocument) {
      picked.push(hit);
      perDocument.set(hit.documentId, used + 1);
    } else {
      overflow.push(hit);
    }
    if (picked.length === limit) return picked;
  }
  return [...picked, ...overflow].slice(0, limit);
}

async function loadHits(ids: string[]) {
  if (!ids.length) return new Map<string, Omit<SearchHit, "score">>();
  const rows = await db
    .select({
      chunkId: chunks.id,
      documentId: chunks.documentId,
      documentTitle: documents.title,
      page: chunks.page,
      headingPath: chunks.headingPath,
      content: chunks.content,
    })
    .from(chunks)
    .innerJoin(documents, eq(documents.id, chunks.documentId))
    .where(inArray(chunks.id, ids));
  return new Map(rows.map((r) => [r.chunkId, r]));
}

export async function hybridSearch(options: SearchOptions): Promise<SearchHit[]> {
  const limit = options.limit ?? 5;
  const candidates = options.candidates ?? 20;
  const embedding = await embedQuery(options.query);
  const [vectorIds, keywordIds] = await Promise.all([
    vectorSearch(options.userId, embedding, candidates, options.documentIds),
    keywordSearch(options.userId, options.query, candidates, options.documentIds),
  ]);
  const fused = reciprocalRankFusion([vectorIds, keywordIds]).slice(0, candidates);
  const byId = await loadHits(fused.map((f) => f.id));
  const hits = fused
    .map((f) => {
      const hit = byId.get(f.id);
      return hit ? { ...hit, score: f.score } : null;
    })
    .filter((h): h is SearchHit => h !== null);

    const model = rerankingModel();
  if (!model) return diversify(hits, limit);
  try {
    const { ranking } = await rerank({
      model,
      query: options.query,
      documents: hits.map((h) => `${h.documentTitle}\n${h.headingPath ?? ""}\n${h.content}`),
      topN: hits.length,
      maxRetries: 1,
    });
    return diversify(
      ranking.map((r) => ({ ...hits[r.originalIndex], score: r.score })),
      limit,
    );
  } catch {
    return diversify(hits, limit);
  }
}
