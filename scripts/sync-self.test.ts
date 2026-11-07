import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findDrift, payloadDir, selfDir, syncPayload } from "./sync-self.mjs";

describe(".yaawn/ copy of the agent payload", () => {
  it("is byte-identical to packages/workflow/agents/ (run `npm run sync:self` to fix)", () => {
    expect(findDrift(payloadDir, selfDir)).toEqual([]);
  });
});

describe("syncPayload", () => {
  let root = "";
  let source = "";
  let target = "";

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "yaawn-sync-self-"));
    source = path.join(root, "agents");
    target = path.join(root, ".yaawn");
    fs.mkdirSync(path.join(source, "skills", "yaawn-a"), { recursive: true });
    fs.writeFileSync(
      path.join(source, "skills", "yaawn-a", "SKILL.md"),
      "new\n",
    );
    fs.writeFileSync(path.join(source, "yaawn-glossary.md"), "glossary\n");
    fs.mkdirSync(path.join(target, "skills", "yaawn-gone"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(target, "skills", "yaawn-a"), { recursive: true });
    fs.writeFileSync(
      path.join(target, "skills", "yaawn-a", "SKILL.md"),
      "old\n",
    );
    fs.writeFileSync(
      path.join(target, "skills", "yaawn-gone", "SKILL.md"),
      "gone\n",
    );
    fs.mkdirSync(path.join(target, "plans"), { recursive: true });
    fs.writeFileSync(path.join(target, "plans", "yaawn-1-plan.md"), "plan\n");
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("names every differing, missing and extra payload file", () => {
    expect(findDrift(source, target)).toEqual([
      "differs: skills/yaawn-a/SKILL.md",
      "extra: skills/yaawn-gone/SKILL.md",
      "missing: yaawn-glossary.md",
    ]);
  });

  it("makes the copy identical and leaves the team state alone", () => {
    syncPayload(source, target);

    expect(findDrift(source, target)).toEqual([]);
    expect(
      fs.readFileSync(path.join(target, "plans", "yaawn-1-plan.md"), "utf8"),
    ).toBe("plan\n");
  });

  it("refuses a payload entry that would overwrite team state", () => {
    fs.mkdirSync(path.join(source, "plans"));

    expect(() => syncPayload(source, target)).toThrow(/plans/);
  });
});
