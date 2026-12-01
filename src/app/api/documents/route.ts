import { count, desc, eq } from "drizzle-orm";
import { after } from "next/server";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { detectType, extractSections } from "@/lib/rag/extract";
import { ingestDocumentInline } from "@/lib/rag/ingest";
import { inngest } from "@/inngest/client";

export const maxDuration = 60;

export async function GET() {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await db
    .select({
      id: documents.id,
      title: documents.title,
      status: documents.status,
      progress: documents.progress,
      chunkCount: documents.chunkCount,
      error: documents.error,
      createdAt: documents.createdAt,
    })
    .from(documents)
    .where(eq(documents.userId, user.id))
    .orderBy(desc(documents.createdAt));
  return Response.json({ documents: rows });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file uploaded" }, { status: 400 });

  const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes) return Response.json({ error: `File is larger than ${env().MAX_UPLOAD_MB} MB` }, { status: 413 });

  const kind = detectType(file.name, file.type);
  if (!kind) return Response.json({ error: "Supported formats: PDF, DOCX, Markdown, TXT" }, { status: 415 });

  const [{ total }] = await db.select({ total: count() }).from(documents).where(eq(documents.userId, user.id));
  if (total >= env().MAX_DOCUMENTS_PER_USER) {
    return Response.json({ error: `You can keep at most ${env().MAX_DOCUMENTS_PER_USER} documents` }, { status: 409 });
  }

  let sections;
  try {
    sections = await extractSections(Buffer.from(await file.arrayBuffer()), kind);
  } catch {
    return Response.json({ error: "Could not read this file. Is it password-protected or scanned?" }, { status: 422 });
  }
  if (!sections.some((s) => s.text.length > 20)) {
    return Response.json({ error: "No text found. Scanned PDFs need OCR first." }, { status: 422 });
  }

  const [doc] = await db
    .insert(documents)
    .values({
      userId: user.id,
      title: file.name.slice(0, 200),
      mimeType: file.type || kind,
      sizeBytes: file.size,
      sections,
    })
    .returning({ id: documents.id, title: documents.title, status: documents.status });

  if (env().INGEST_MODE === "inline") {
    after(() => ingestDocumentInline(doc.id).catch((error) => console.error("ingest failed", error)));
  } else {
    await inngest.send({ name: "document/uploaded", data: { documentId: doc.id, userId: user.id } });
  }

  return Response.json({ document: doc }, { status: 201 });
}
