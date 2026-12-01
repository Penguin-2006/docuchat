import type { Section } from "@/lib/db/schema";

export const SUPPORTED_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/markdown": "md",
  "text/plain": "txt",
};

export function detectType(fileName: string, mimeType: string) {
  if (SUPPORTED_TYPES[mimeType]) return SUPPORTED_TYPES[mimeType];
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (["pdf", "docx", "md", "txt", "markdown"].includes(ext)) return ext === "markdown" ? "md" : ext;
  return null;
}

function clean(text: string) {
  return text
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

export function htmlToMarkdown(html: string) {
  return html
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, text: string) => `\n\n${"#".repeat(Number(level))} ${text}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<\/(p|ul|ol|table|tr)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z#0-9]+;/gi, (entity) => ENTITIES[entity] ?? " ");
}

export async function extractSections(buffer: Buffer, kind: string): Promise<Section[]> {
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    return text.map((pageText, i) => ({ page: i + 1, text: clean(pageText) })).filter((s) => s.text.length > 0);
  }
  if (kind === "docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.convertToHtml({ buffer });
    return [{ page: null, text: clean(htmlToMarkdown(value)) }];
  }
  return [{ page: null, text: clean(buffer.toString("utf8")) }];
}
