import { describe, expect, it } from "vitest";
import { chunkSections, contextualize } from "@/lib/rag/chunk";

const doc = `# Handbook

## Leave

Employees get 24 days of annual leave.

Unused days can be carried over.

## Travel

Economy class is standard for short flights.`;

describe("chunkSections", () => {
  it("keeps heading paths on chunks", () => {
    const chunks = chunkSections([{ page: null, text: doc }], { maxChars: 1400, overlapChars: 200, minChars: 20 });
    expect(chunks.map((c) => c.headingPath)).toEqual(["Handbook > Leave", "Handbook > Travel"]);
    expect(chunks[0].content).toContain("24 days");
    expect(chunks[0].content).toContain("carried over");
  });

  it("merges tiny sections but keeps their headings in the text", () => {
    const chunks = chunkSections([{ page: null, text: doc }]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].headingPath).toBe("Handbook");
    expect(chunks[0].content).toContain("Leave\nEmployees get 24 days");
    expect(chunks[0].content).toContain("Travel\nEconomy class");
  });

  it("splits long text under the size limit with overlap", () => {
    const sentence = "The drone flies for forty one minutes in calm air. ";
    const text = sentence.repeat(80);
    const chunks = chunkSections([{ page: 3, text }], { maxChars: 500, overlapChars: 100, minChars: 50 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(700);
      expect(chunk.page).toBe(3);
    }
    expect(chunks[1].content.startsWith("The drone")).toBe(true);
  });

  it("does not merge chunks across pages", () => {
    const chunks = chunkSections([
      { page: 1, text: "First page text that is long enough to stand alone as a chunk of content for testing purposes here." },
      { page: 2, text: "Second page text that is long enough to stand alone as a chunk of content for testing purposes here." },
    ]);
    expect(chunks.map((c) => c.page)).toEqual([1, 2]);
  });

  it("numbers positions sequentially", () => {
    const chunks = chunkSections([{ page: null, text: doc }]);
    expect(chunks.map((c) => c.position)).toEqual(chunks.map((_, i) => i));
  });
});

describe("contextualize", () => {
  it("prefixes title, section and page", () => {
    const text = contextualize({ title: "Manual.pdf", summary: null, headingPath: "Safety", page: 4, content: "Body" });
    expect(text).toBe("Document: Manual.pdf\nSection: Safety\nPage: 4\n\nBody");
  });
});
