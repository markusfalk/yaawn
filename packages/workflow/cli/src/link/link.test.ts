import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_CLAUDE, AGENT_COPILOT, AGENT_VIBE, agents, PathEscapeError, UnknownAgentError } from "../config/index.js";
import {
  findInstalledLinks,
  hasLinkFailure,
  KIND_IMPORTS,
  KIND_SYMLINK,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_SKIPPED,
  linkAgent,
  type LinkResult,
  type LinkStatus,
  removeLink,
  UnmanagedFileError,
  UnmanagedLinkError,
} from "./index.js";
import { isSafeName } from "./names.js";

const PREFIX = "yaawn-";
const CLAUDE_MEMORY = ".claude/CLAUDE.md";
const VIBE_MEMORY = "AGENTS.md";
const BLOCK_START = "<!-- yaawn:instructions:start -->";
const BLOCK_END = "<!-- yaawn:instructions:end -->";
const VIBE_INTRO =
  "Before editing a file, read each yaawn instruction file below whose `applyTo` matches it and follow it.";
const VIBE_TARGET = ".agents/instructions";
const LINKED_INSTRUCTIONS = ["team.instructions.md", "yaawn-x.instructions.md", "yaawn-y.ts.instructions.md"];

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-link-")));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function write(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function symlink(target: string, file: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.symlink(target, file);
}

async function newProject(): Promise<string> {
  const root = await makeTempDir();
  const files: Record<string, string> = {
    ".agents/skills/yaawn-a/SKILL.md": "a",
    ".agents/skills/yaawn-b/SKILL.md": "b",
    ".agents/skills/mine/SKILL.md": "mine",
    ".agents/instructions/yaawn-x.instructions.md": "x",
    ".agents/instructions/team.instructions.md": "team",
    ".agents/instructions/notes.md": "notes",
    ".agents/instructions/yaawn-y.ts.instructions.md": "y",
    ".agents/output-styles/yaawn-s.instructions.md": "style",
  };
  for (const [relative, content] of Object.entries(files)) {
    await write(inside(root, relative), content);
  }
  return root;
}

function inside(root: string, relative: string): string {
  return path.join(root, ...relative.split("/"));
}

async function install(root: string, agent: string): Promise<Map<string, LinkResult>> {
  const results = await linkAgent(root, PREFIX, agent);
  return new Map(results.map((result) => [result.path, result]));
}

function expectResult(results: Map<string, LinkResult>, relative: string, status: LinkStatus, target: string): void {
  expect(results.get(relative)).toMatchObject({ status, target });
}

async function expectLink(root: string, relative: string, target: string): Promise<void> {
  expect(await fs.readlink(inside(root, relative))).toBe(target);
}

async function expectMissing(file: string): Promise<void> {
  await expect(fs.lstat(file)).rejects.toMatchObject({ code: "ENOENT" });
}

async function readText(file: string): Promise<string> {
  return fs.readFile(file, "utf8");
}

function claudeBlock(files: readonly string[]): string {
  return [BLOCK_START, ...files.map((file) => `@../.agents/instructions/${file}`), BLOCK_END, ""].join("\n");
}

function vibeBlock(files: readonly string[]): string {
  return [BLOCK_START, VIBE_INTRO, ...files.map((file) => `- .agents/instructions/${file}`), BLOCK_END, ""].join("\n");
}

describe("linkAgent", () => {
  it("creates relative folder links for Copilot", async () => {
    const root = await newProject();

    const results = await install(root, AGENT_COPILOT);

    expectResult(results, ".github/skills", LINK_CREATED, "../.agents/skills");
    expectResult(results, ".github/instructions", LINK_CREATED, "../.agents/instructions");
    await expectLink(root, ".github/skills", "../.agents/skills");
    await expectLink(root, ".github/instructions", "../.agents/instructions");
    expect(await readText(inside(root, ".github/skills/yaawn-a/SKILL.md"))).toBe("a");
    expect(results.size).toBe(2);
  });

  it("links the skills and writes the import block for Claude", async () => {
    const root = await newProject();

    const results = await install(root, AGENT_CLAUDE);

    expectResult(results, ".claude/skills", LINK_CREATED, "../.agents/skills");
    expectResult(results, CLAUDE_MEMORY, LINK_CREATED, "../.agents/instructions");
    await expectLink(root, ".claude/skills", "../.agents/skills");
    await expectMissing(inside(root, ".claude/rules"));
    expect(await readText(inside(root, CLAUDE_MEMORY))).toBe(claudeBlock(LINKED_INSTRUCTIONS));
  });

  it("writes only the AGENTS.md block for Vibe", async () => {
    const root = await newProject();

    const results = await install(root, AGENT_VIBE);

    expectResult(results, VIBE_MEMORY, LINK_CREATED, VIBE_TARGET);
    expect(results.size).toBe(1);
    expect(await readText(inside(root, VIBE_MEMORY))).toBe(vibeBlock(LINKED_INSTRUCTIONS));
    for (const relative of [".github", ".claude", ".vibe"]) {
      await expectMissing(inside(root, relative));
    }
  });

  it("keeps the user's AGENTS.md text and refreshes the Vibe block in place", async () => {
    const root = await newProject();
    const memory = inside(root, VIBE_MEMORY);
    await write(memory, "# Team\nkeep me\n");

    expectResult(await install(root, AGENT_VIBE), VIBE_MEMORY, LINK_CREATED, VIBE_TARGET);
    const content = await readText(memory);
    expect(content.startsWith(`# Team\nkeep me\n\n${BLOCK_START}\n`)).toBe(true);

    await write(memory, `${content.replace("team.instructions.md", "old.instructions.md")}after\n`);
    expectResult(await install(root, AGENT_VIBE), VIBE_MEMORY, LINK_CREATED, VIBE_TARGET);
    expect(await readText(memory)).toBe(`# Team\nkeep me\n\n${vibeBlock(LINKED_INSTRUCTIONS)}after\n`);

    expectResult(await install(root, AGENT_VIBE), VIBE_MEMORY, LINK_EXISTED, VIBE_TARGET);
  });

  it("skips a symlinked AGENTS.md without writing through it", async () => {
    const root = await newProject();
    const shared = path.join(await makeTempDir(), "AGENTS.md");
    await write(shared, "shared");
    await symlink(shared, inside(root, VIBE_MEMORY));

    expectResult(await install(root, AGENT_VIBE), VIBE_MEMORY, LINK_SKIPPED, VIBE_TARGET);
    expect(await readText(shared)).toBe("shared");
  });

  it.each(agents())("reports existing links on a second run for %s", async (agent) => {
    const root = await newProject();
    await install(root, agent);

    const second = await install(root, agent);

    for (const result of second.values()) {
      expect(result.status).toBe(LINK_EXISTED);
    }
  });

  it("links the entries inside a real folder and leaves the user's own entries", async () => {
    const root = await newProject();
    await write(inside(root, ".github/skills/own/SKILL.md"), "own");
    await write(inside(root, ".github/instructions/own.instructions.md"), "own");

    const results = await install(root, AGENT_COPILOT);

    expectResult(results, ".github/skills/yaawn-a", LINK_CREATED, "../../.agents/skills/yaawn-a");
    expectResult(results, ".github/skills/yaawn-b", LINK_CREATED, "../../.agents/skills/yaawn-b");
    expectResult(
      results,
      ".github/instructions/yaawn-x.instructions.md",
      LINK_CREATED,
      "../../.agents/instructions/yaawn-x.instructions.md",
    );
    await expectLink(root, ".github/skills/yaawn-a", "../../.agents/skills/yaawn-a");
    expect(results.has(".github/skills/mine")).toBe(false);
    expect(results.has(".github/skills")).toBe(false);
    expect(await readText(inside(root, ".github/skills/own/SKILL.md"))).toBe("own");
  });

  it("skips foreign links and files", async () => {
    const root = await newProject();
    const outside = await makeTempDir();
    await symlink(outside, inside(root, ".github/skills"));
    await write(inside(root, ".github/instructions"), "a file");
    await write(inside(root, ".claude/skills/yaawn-a"), "own file");

    const copilot = await install(root, AGENT_COPILOT);

    expectResult(copilot, ".github/skills", LINK_SKIPPED, "../.agents/skills");
    expectResult(copilot, ".github/instructions", LINK_SKIPPED, "../.agents/instructions");
    await expectLink(root, ".github/skills", outside);
    expect(await readText(inside(root, ".github/instructions"))).toBe("a file");

    const claude = await install(root, AGENT_CLAUDE);

    expectResult(claude, ".claude/skills/yaawn-a", LINK_SKIPPED, "../../.agents/skills/yaawn-a");
    expectResult(claude, ".claude/skills/yaawn-b", LINK_CREATED, "../../.agents/skills/yaawn-b");
  });

  it("records a failure per link and continues", async () => {
    const root = await newProject();
    await write(inside(root, ".github"), "not a folder");

    const results = await linkAgent(root, PREFIX, AGENT_COPILOT);

    expect(results).toHaveLength(2);
    expect(hasLinkFailure(results)).toBe(true);
    for (const result of results) {
      expect(result.status).toBe(LINK_FAILED);
      expect(result.error).toBeDefined();
    }
  });

  it.each(agents())("creates nothing for %s without an .agents folder", async (agent) => {
    const root = await makeTempDir();

    expect(await linkAgent(root, PREFIX, agent)).toEqual([]);
  });

  it("rejects an unknown agent", async () => {
    await expect(linkAgent(await makeTempDir(), PREFIX, "vim")).rejects.toBeInstanceOf(UnknownAgentError);
  });

  it("keeps the user's CLAUDE.md content and replaces the block in place", async () => {
    const root = await newProject();
    const memory = inside(root, CLAUDE_MEMORY);
    await write(memory, "# Mine\nkeep me");

    expectResult(await install(root, AGENT_CLAUDE), CLAUDE_MEMORY, LINK_CREATED, "../.agents/instructions");
    const content = await readText(memory);
    expect(content.startsWith(`# Mine\nkeep me\n\n${BLOCK_START}\n`)).toBe(true);

    await write(memory, `${content.replace("team.instructions.md", "old.instructions.md")}after\n`);
    await install(root, AGENT_CLAUDE);

    const refreshed = await readText(memory);
    expect(refreshed).not.toContain("old.instructions.md");
    expect(refreshed.endsWith(`${BLOCK_END}\nafter\n`)).toBe(true);
    expect(refreshed.startsWith("# Mine\nkeep me\n\n")).toBe(true);
  });

  it("skips a symlinked CLAUDE.md without writing through it", async () => {
    const root = await newProject();
    const shared = path.join(await makeTempDir(), "CLAUDE.md");
    await write(shared, "shared");
    await symlink(shared, inside(root, CLAUDE_MEMORY));

    expectResult(await install(root, AGENT_CLAUDE), CLAUDE_MEMORY, LINK_SKIPPED, "../.agents/instructions");
    expect(await readText(shared)).toBe("shared");
  });

  it("fails on malformed markers and leaves the file unchanged", async () => {
    const root = await newProject();
    const memory = inside(root, CLAUDE_MEMORY);
    const malformed = `mine\n${BLOCK_START}\n`;
    await write(memory, malformed);

    expectResult(await install(root, AGENT_CLAUDE), CLAUDE_MEMORY, LINK_FAILED, "../.agents/instructions");
    expect(await readText(memory)).toBe(malformed);
  });
});

describe("findInstalledLinks and removeLink", () => {
  it("find and remove only yaawn's links and block", async () => {
    const root = await newProject();
    await install(root, AGENT_COPILOT);
    await write(inside(root, ".claude/skills/own/SKILL.md"), "own");
    await write(inside(root, CLAUDE_MEMORY), "# Mine\n");
    await install(root, AGENT_CLAUDE);
    const outside = await makeTempDir();
    await symlink(outside, inside(root, ".claude/skills/foreign"));
    await symlink("../.agents/instructions", inside(root, ".claude/rules"));

    const entries = await findInstalledLinks(root);

    expect(entries.map((entry) => entry.path)).toEqual([
      ".github/skills",
      ".github/instructions",
      ".claude/skills/yaawn-a",
      ".claude/skills/yaawn-b",
      ".claude/rules",
      CLAUDE_MEMORY,
    ]);
    for (const entry of entries) {
      expect(await removeLink(root, entry)).toBe(true);
    }
    for (const relative of [".github/skills", ".github/instructions", ".claude/skills/yaawn-a", ".claude/rules"]) {
      await expectMissing(inside(root, relative));
    }
    await expectLink(root, ".claude/skills/foreign", outside);
    expect(await readText(inside(root, ".claude/skills/own/SKILL.md"))).toBe("own");
    expect(await readText(inside(root, CLAUDE_MEMORY))).toBe("# Mine\n");
    expect(await readText(inside(root, ".agents/skills/yaawn-a/SKILL.md"))).toBe("a");
    expect(await findInstalledLinks(root)).toEqual([]);
  });

  it("find and remove the Vibe block, keeping the user's text", async () => {
    const root = await newProject();
    await write(inside(root, VIBE_MEMORY), "# Team\n");
    await install(root, AGENT_VIBE);

    const entries = await findInstalledLinks(root);

    expect(entries).toEqual([{ kind: KIND_IMPORTS, path: VIBE_MEMORY }]);
    expect(await removeLink(root, entries[0] ?? { kind: KIND_IMPORTS, path: VIBE_MEMORY })).toBe(true);
    expect(await readText(inside(root, VIBE_MEMORY))).toBe("# Team\n");
  });
});

describe("removeLink", () => {
  it.each([
    ["CLAUDE.md", AGENT_CLAUDE, CLAUDE_MEMORY],
    ["AGENTS.md", AGENT_VIBE, VIBE_MEMORY],
  ])("deletes a %s holding only the block", async (_name, agent, memory) => {
    const root = await newProject();
    await install(root, agent);

    expect(await removeLink(root, { kind: KIND_IMPORTS, path: memory })).toBe(true);
    await expectMissing(inside(root, memory));
  });

  it.each(["NOTES.md", "../AGENTS.md", "/AGENTS.md", ".claude/../AGENTS.md", ""])(
    "refuses the unmanaged imports path %j",
    async (relative) => {
      const root = await newProject();
      const notes = inside(root, "NOTES.md");
      const content = `# Notes\n${BLOCK_START}\nmine\n${BLOCK_END}\n`;
      await write(notes, content);

      await expect(removeLink(root, { kind: KIND_IMPORTS, path: relative })).rejects.toBeInstanceOf(
        UnmanagedFileError,
      );
      expect(await readText(notes)).toBe(content);
    },
  );

  it("keeps an entry that was replaced by a file", async () => {
    const root = await newProject();
    await write(inside(root, ".github/skills"), "now a file");

    expect(await removeLink(root, { kind: KIND_SYMLINK, path: ".github/skills" })).toBe(false);
    expect(await readText(inside(root, ".github/skills"))).toBe("now a file");
  });

  it("rejects a path outside the project", async () => {
    const root = await newProject();

    await expect(removeLink(root, { kind: KIND_SYMLINK, path: "../outside" })).rejects.toBeInstanceOf(PathEscapeError);
  });

  it("refuses a link outside the folders yaawn links", async () => {
    const root = await newProject();
    await symlink("../.agents/skills", inside(root, "src/skills"));

    await expect(removeLink(root, { kind: KIND_SYMLINK, path: "src/skills" })).rejects.toBeInstanceOf(
      UnmanagedLinkError,
    );
    await expectLink(root, "src/skills", "../.agents/skills");
  });
});

describe("isSafeName", () => {
  it.each<[string, boolean]>([
    ["yaawn-a", true],
    [".github", true],
    ["", false],
    [".", false],
    ["..", false],
    ["a/b", false],
    ["a\\b", false],
    ["a\nb", false],
    ["a b", false],
    ["a\u001b[31m", false],
  ])("judges %j as %s", (name, expected) => {
    expect(isSafeName(name)).toBe(expected);
  });
});
