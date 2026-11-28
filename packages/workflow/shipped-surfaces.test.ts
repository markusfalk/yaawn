import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// Guards that no shipped or user-facing surface of the package names the
// retired GitHub Copilot agent. Lives at the package root, outside every
// scanned folder, so its own pattern is never scanned; paths resolve from the
// repository root. History keeps its mentions on purpose: research/, ADRs,
// .agents/skills/ and the index.html changelog are not scanned here (the
// changelog is checked in review).
const SHIPPED_FOLDERS = [
  "packages/workflow/agents",
  "packages/workflow/cli/src",
  "packages/workflow/config",
  "packages/workflow/github",
  "packages/workflow/yaawn",
];

const SHIPPED_FILES = ["packages/workflow/package.json", "packages/workflow/README.md"];

const RETIRED_AGENT = /copilot/i;

// Tests that prove copilot is rejected must name it. Only these files may.
const REJECTION_TESTS = [
  "packages/workflow/cli/src/cli/run-install.test.ts",
  "packages/workflow/cli/src/cli/run.test.ts",
  "packages/workflow/cli/src/config/config.test.ts",
];

function filesIn(folder: string): string[] {
  return readdirSync(path.resolve(process.cwd(), folder), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(process.cwd(), path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    );
}

function mentionsRetiredAgent(file: string): boolean {
  return RETIRED_AGENT.test(readFileSync(path.resolve(process.cwd(), file), "utf8"));
}

const scannedFiles = [...SHIPPED_FOLDERS.flatMap(filesIn), ...SHIPPED_FILES];

describe("shipped surfaces", () => {
  it("scans every shipped folder and file", () => {
    expect(scannedFiles).toEqual(expect.arrayContaining(SHIPPED_FILES));
    expect(scannedFiles.length).toBeGreaterThan(SHIPPED_FILES.length);
  });

  it("mention no copilot outside the tests that prove it is rejected", () => {
    const mentioning = scannedFiles
      .filter((file) => !REJECTION_TESTS.includes(file))
      .filter(mentionsRetiredAgent);
    expect(mentioning).toEqual([]);
  });

  it("allow only rejection tests that still mention copilot", () => {
    expect(REJECTION_TESTS.filter((file) => !mentionsRetiredAgent(file))).toEqual([]);
  });
});
