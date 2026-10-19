import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// Paths resolve from the repository root, so the working and published copies of this test stay identical.
const TEMPLATE_DIRECTORIES = [
  ".github/ISSUE_TEMPLATE",
  "packages/agent-skills/github/ISSUE_TEMPLATE",
];

const DEFINITION_OF_DONE_HEADING = /^#{1,6}\s*Definition of Done\b/im;
const CHECK_WITH_DEFINITION_OF_DONE = /Check with Definition of Done/i;

function yaawnTemplatesIn(directory: string): string[] {
  return readdirSync(path.resolve(process.cwd(), directory))
    .filter((file) => file.startsWith("yaawn-") && file.endsWith(".md"))
    .map((file) => path.join(directory, file));
}

describe.each(TEMPLATE_DIRECTORIES)("issue templates in %s", (directory) => {
  const templates = yaawnTemplatesIn(directory);

  it("contains at least one yaawn template", () => {
    expect(templates.length).toBeGreaterThan(0);
  });

  it.each(templates)("%s has no Definition of Done heading", (template) => {
    const content = readFileSync(path.resolve(process.cwd(), template), "utf8");
    expect(content).not.toMatch(DEFINITION_OF_DONE_HEADING);
  });

  it.each(templates)("%s has no Check with Definition of Done line", (template) => {
    const content = readFileSync(path.resolve(process.cwd(), template), "utf8");
    expect(content).not.toMatch(CHECK_WITH_DEFINITION_OF_DONE);
  });
});
