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


describe("citation formats", () => {
  it("accepts full-width brackets and line-range suffixes from gpt-oss", () => {
    expect(extractCitations("Stop using it【S1】 and call support【S2†L3-L5】.")).toEqual(["S1", "S2"]);
  });
});

describe("not-found detection", () => {
  it("handles curly apostrophes", () => {
    expect(checkCitations("I couldn’t find any mention of that.", () => false, true).saysNotFound).toBe(true);
  });
});

describe("model phrasing variants", () => {
  it("accepts spaces inside citation brackets", () => {
    expect(extractCitations("Paged at 09:58 [ S1 ].")).toEqual(["S1"]);
  });

  it("detects other ways of saying not found", () => {
    const say = (t: string) => checkCitations(t, () => false, true).saysNotFound;
    expect(say("The uploaded documents do not contain a statement identifying the CEO.")).toBe(true);
    expect(say("I wasn’t able to find that information.")).toBe(true);
    expect(say("The handbook doesn't mention pets.")).toBe(true);
    expect(say("Employees get 24 days of leave [S1].")).toBe(false);
  });
});
