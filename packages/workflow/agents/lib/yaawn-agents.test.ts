import { describe, it, expect } from "vitest";
import { agentNames, agentOfBinary, checkedAgentNames } from "./yaawn-agents.js";

const notAList = /must be a non-empty list of agent names/;
const badName = (position: number): RegExp =>
  new RegExp(`agent ${position} is not 1 to 32 lower-case letters, digits, or dashes`);

// The error of <run>, so a test can check what it leaves out.
const errorOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected an error");
};

describe("agentNames", () => {
  it("loads the shipped list", () => {
    expect(agentNames).toEqual(["claude", "vibe", "codex", "antigravity"]);
  });
});

describe("checkedAgentNames", () => {
  it("returns the names of a valid list", () => {
    expect(checkedAgentNames(["claude", "vibe", "codex"])).toEqual([
      "claude",
      "vibe",
      "codex",
    ]);
  });

  it("returns the names frozen", () => {
    expect(Object.isFrozen(checkedAgentNames(["claude", "vibe", "codex"]))).toBe(true);
  });

  it("returns a copy, not the given list", () => {
    const list = ["claude", "vibe", "codex"];
    expect(checkedAgentNames(list)).not.toBe(list);
  });

  it("accepts a name of exactly 32 characters", () => {
    const name = `a${"b".repeat(31)}`;
    expect(checkedAgentNames([name])).toEqual([name]);
  });

  it.each([
    ["an object", { claude: true }],
    ["a string", "claude"],
    ["null", null],
  ])("rejects %s instead of a list", (_label, value) => {
    expect(() => checkedAgentNames(value)).toThrow(notAList);
  });

  it("rejects an empty list", () => {
    expect(() => checkedAgentNames([])).toThrow(notAList);
  });

  it("rejects an entry that is not a string", () => {
    expect(() => checkedAgentNames(["claude", 42])).toThrow(badName(2));
  });

  it("rejects a name with an upper-case letter", () => {
    expect(() => checkedAgentNames(["Claude"])).toThrow(badName(1));
  });

  it.each(["claude/vibe", "../vibe"])("rejects the path-like name %s", (name) => {
    expect(() => checkedAgentNames(["claude", name])).toThrow(badName(2));
  });

  it("rejects a name of 33 characters", () => {
    expect(() => checkedAgentNames([`a${"b".repeat(32)}`])).toThrow(badName(1));
  });

  it("rejects a duplicate name", () => {
    expect(() => checkedAgentNames(["claude", "vibe", "claude"])).toThrow(
      /agent 3 is a duplicate/,
    );
  });

  it("never echoes a rejected name in the error", () => {
    expect(errorOf(() => checkedAgentNames(["claude", "../Evil-Agent"]))).not.toMatch(
      /Evil/,
    );
  });

  it("never echoes a duplicate name in the error", () => {
    expect(errorOf(() => checkedAgentNames(["claude", "codex", "codex"]))).not.toMatch(
      /codex/,
    );
  });
});

describe("agentOfBinary", () => {
  it("maps a renamed binary to its agent", () => {
    expect(agentOfBinary("agy")).toBe("antigravity");
  });

  it("finds no agent by the registry name of an agent whose binary is renamed", () => {
    expect(agentOfBinary("antigravity")).toBeUndefined();
  });

  it("reads any other binary as its own agent name", () => {
    expect(agentOfBinary("claude")).toBe("claude");
  });
});
