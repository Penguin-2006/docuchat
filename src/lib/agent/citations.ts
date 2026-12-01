export type SourceRef = {
  ref: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  page: number | null;
  section: string | null;
  text: string;
};

export class SourceRegistry {
  private byRef = new Map<string, SourceRef>();
  private byChunk = new Map<string, string>();

  register(source: Omit<SourceRef, "ref">): SourceRef {
    const existing = this.byChunk.get(source.chunkId);
    if (existing) return this.byRef.get(existing)!;
    const ref = `S${this.byRef.size + 1}`;
    const entry = { ...source, ref };
    this.byRef.set(ref, entry);
    this.byChunk.set(source.chunkId, ref);
    return entry;
  }

  get(ref: string) {
    return this.byRef.get(ref);
  }

  all() {
    return [...this.byRef.values()];
  }

  get size() {
    return this.byRef.size;
  }
}
const CITATION = /[\[【]\s*(S\d+)(?:†[^\]】]*)?\s*[\]】]/g;


export function extractCitations(text: string) {
  return [...new Set([...text.matchAll(CITATION)].map((m) => m[1]))];
}

const NOT_FOUND =
  /(could not|couldn't|can't|cannot|unable to|did not|didn't|was not able to|wasn't able to|not able to)\s+(find|locate)|(do|does|did) not (contain|include|mention|cover)|(don't|doesn't|didn't) (contain|include|mention|cover)|not\s+(mentioned|covered|found|included)|no (relevant )?(information|mention)/i;

export type CitationCheck = {
  cited: string[];
  invalid: string[];
  supported: boolean;
  saysNotFound: boolean;
};

export function checkCitations(text: string, known: (ref: string) => boolean, searched: boolean): CitationCheck {
  const cited = extractCitations(text);
  const invalid = cited.filter((ref) => !known(ref));
  const saysNotFound = NOT_FOUND.test(text.replace(/[\u2018\u2019]/g, "'"));
  const supported = cited.length > invalid.length || saysNotFound || !searched;
  return { cited, invalid, supported, saysNotFound };
}

export function stripInvalidCitations(text: string, invalid: string[]) {
  if (!invalid.length) return text;
  return text.replace(CITATION, (match, ref: string) => (invalid.includes(ref) ? "" : match));
}
