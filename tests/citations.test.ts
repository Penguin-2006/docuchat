import { describe, expect, it } from "vitest";
import { SourceRegistry, checkCitations, extractCitations, stripInvalidCitations } from "@/lib/agent/citations";

const source = (chunkId: string) => ({
  chunkId,
  documentId: "d1",
  documentTitle: "Doc",
  page: null,
  section: null,
  text: "text",
});

describe("SourceRegistry", () => {
  it("assigns sequential refs and deduplicates chunks", () => {
    const registry = new SourceRegistry();
    expect(registry.register(source("a")).ref).toBe("S1");
    expect(registry.register(source("b")).ref).toBe("S2");
    expect(registry.register(source("a")).ref).toBe("S1");
    expect(registry.size).toBe(2);
  });
});

describe("citations", () => {
  it("extracts unique refs", () => {
    expect(extractCitations("A [S1]. B [S2][S1].")).toEqual(["S1", "S2"]);
  });

  it("flags refs that were never retrieved", () => {
    const known = new Set(["S1"]);
    const check = checkCitations("Fact [S1]. Other [S9].", (r) => known.has(r), true);
    expect(check.invalid).toEqual(["S9"]);
    expect(check.supported).toBe(true);
  });

  it("treats an uncited answer after search as unsupported", () => {
    const check = checkCitations("The answer is 42.", () => false, true);
    expect(check.supported).toBe(false);
  });

  it("accepts a not-found answer without citations", () => {
    const check = checkCitations("I couldn't find that in your documents.", () => false, true);
    expect(check.saysNotFound).toBe(true);
    expect(check.supported).toBe(true);
  });

  it("strips invalid refs", () => {
    expect(stripInvalidCitations("A [S1][S9].", ["S9"])).toBe("A [S1].");
  });
});
