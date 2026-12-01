import type { Section } from "@/lib/db/schema";

export type ChunkDraft = {
  position: number;
  page: number | null;
  headingPath: string | null;
  content: string;
  tokenEstimate: number;
};

export type ChunkOptions = { maxChars: number; overlapChars: number; minChars: number };

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { maxChars: 1400, overlapChars: 200, minChars: 120 };

export function estimateTokens(text: string) {
  return Math.ceil(text.length / 4);
}

type Block = { page: number | null; headingPath: string | null; text: string };

const HEADING = /^(#{1,6})\s+(.+)$/;

function toBlocks(sections: Section[]): Block[] {
  const blocks: Block[] = [];
  const headings: string[] = [];
  for (const section of sections) {
    const paragraphs = section.text.split(/\n\s*\n/);
    for (const raw of paragraphs) {
      const paragraph = raw.trim();
      if (!paragraph) continue;
      const firstLine = paragraph.split("\n")[0];
      const match = HEADING.exec(firstLine);
      if (match) {
        const level = match[1].length;
        headings.splice(level - 1);
        headings[level - 1] = match[2].trim();
        const rest = paragraph.slice(firstLine.length).trim();
        if (!rest) continue;
        blocks.push({ page: section.page, headingPath: headings.filter(Boolean).join(" > "), text: rest });
        continue;
      }
      blocks.push({
        page: section.page,
        headingPath: headings.length ? headings.filter(Boolean).join(" > ") : null,
        text: paragraph,
      });
    }
  }
  return blocks;
}

function splitLong(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const sentences = text.match(/[^.!?\n]+[.!?]*[\s\n]*|\S+/g) ?? [text];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) parts.push(current.trim());
      current = "";
      for (let i = 0; i < sentence.length; i += maxChars) parts.push(sentence.slice(i, i + maxChars).trim());
      continue;
    }
    if ((current + sentence).length > maxChars) {
      parts.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}

function commonHeading(a: string | null, b: string | null) {
  if (!a || !b) return a ?? b;
  const left = a.split(" > ");
  const right = b.split(" > ");
  const shared: string[] = [];
  for (let i = 0; i < Math.min(left.length, right.length) && left[i] === right[i]; i++) shared.push(left[i]);
  return shared.length ? shared.join(" > ") : a;
}

function tail(text: string, chars: number) {
  if (chars <= 0 || text.length <= chars) return chars <= 0 ? "" : text;
  const slice = text.slice(-chars);
  const boundary = slice.search(/[.!?]\s/);
  return boundary >= 0 ? slice.slice(boundary + 2) : slice;
}

export function chunkSections(sections: Section[], options: ChunkOptions = DEFAULT_CHUNK_OPTIONS): ChunkDraft[] {
  const blocks = toBlocks(sections).flatMap((b) =>
    splitLong(b.text, options.maxChars).map((text) => ({ ...b, text })),
  );
  const drafts: ChunkDraft[] = [];
  let buffer: Block | null = null;

  const flush = () => {
    if (!buffer) return;
    const content = buffer.text.trim();
    if (content) {
      drafts.push({
        position: drafts.length,
        page: buffer.page,
        headingPath: buffer.headingPath,
        content,
        tokenEstimate: estimateTokens(content),
      });
    }
  };

  for (const block of blocks) {
    if (!buffer) {
      buffer = { ...block };
      continue;
    }
    const sameContext: boolean = buffer.headingPath === block.headingPath && buffer.page === block.page;
    const fits: boolean = buffer.text.length + block.text.length + 2 <= options.maxChars;
    if (sameContext && fits) {
      buffer.text = `${buffer.text}\n\n${block.text}`;
      continue;
    }
    if (buffer.text.length < options.minChars && fits && buffer.page === block.page) {
      const heading: string | undefined = block.headingPath?.split(" > ").pop();
      const intro: string | undefined = buffer.headingPath?.split(" > ").pop();
      const left: string = intro && !buffer.text.startsWith(intro) ? `${intro}\n${buffer.text}` : buffer.text;
      const right: string = heading ? `${heading}\n${block.text}` : block.text;
      buffer = {
        page: buffer.page,
        headingPath: commonHeading(buffer.headingPath, block.headingPath),
        text: `${left}\n\n${right}`,
      };
      continue;
    }
    const overlap: string = sameContext ? tail(buffer.text, options.overlapChars) : "";
    flush();
    buffer = { ...block, text: overlap ? `${overlap}\n\n${block.text}` : block.text };
  }
  flush();
  return drafts;
}

export function contextualize(params: { title: string; summary?: string | null; headingPath: string | null; page: number | null; content: string }) {
  const header = [
    `Document: ${params.title}`,
    params.summary ? `Document summary: ${params.summary}` : null,
    params.headingPath ? `Section: ${params.headingPath}` : null,
    params.page ? `Page: ${params.page}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return `${header}\n\n${params.content}`;
}
