import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { checkedPerspectives, reviewPerspectives } from "./yaawn-review-perspectives.js";

const personasDir = new URL("../personas/", import.meta.url);
const personaPath = (file: string): URL => new URL(file, personasDir);
const personasInstruction = new URL(
  "../instructions/yaawn-personas.instructions.md",
  import.meta.url,
);

const entry = (id: string, persona = `yaawn-reviewer-${id}.md`) => ({
  id,
  name: "Some perspective",
  onDemand: false,
  persona,
});

describe("reviewPerspectives", () => {
  it("accepts the shipped list", () => {
    expect(reviewPerspectives().map(({ id }) => id)).toEqual([
      "correctness",
      "security",
      "api",
      "performance",
      "accessibility",
      "maintainability",
    ]);
  });

  it("rejects an id that is not lower-case letters", () => {
    expect(() => checkedPerspectives([entry("Bad-Id")])).toThrow(
      /review perspective 1 has an id/,
    );
  });

  it("rejects a duplicate id", () => {
    expect(() => checkedPerspectives([entry("security"), entry("security")])).toThrow(
      /review perspective 2 \(security\) repeats an earlier id/,
    );
  });

  it("rejects a persona name with a path separator", () => {
    expect(() =>
      checkedPerspectives([entry("security", "../yaawn-reviewer-security.md")]),
    ).toThrow(/review perspective 1 \(security\) has a persona/);
  });
});

describe("review personas", () => {
  it("ships every persona file the list names", () => {
    const missing = reviewPerspectives()
      .map(({ persona }) => persona)
      .filter((persona) => !existsSync(personaPath(persona)));
    expect(missing).toEqual([]);
  });

  it("ships the Verifier and no longer the general Reviewer", () => {
    expect(existsSync(personaPath("yaawn-verifier.md"))).toBe(true);
    expect(existsSync(personaPath("yaawn-reviewer.md"))).toBe(false);
  });

  it("names all seven files in the personas instruction", () => {
    const instruction = readFileSync(personasInstruction, "utf-8");
    const files = [
      ...reviewPerspectives().map(({ persona }) => persona),
      "yaawn-verifier.md",
    ];
    expect(files.filter((file) => !instruction.includes(file))).toEqual([]);
  });
});
