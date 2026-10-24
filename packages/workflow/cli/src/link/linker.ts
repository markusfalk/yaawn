import { mkdir, readlink, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { AGENT_CLAUDE, AGENT_COPILOT, AGENT_VIBE, type Agent, contain } from "../config/index.js";
import { DIR_MODE, containEntry, isContainedDirectory, lstatIfExists, readSortedDir } from "./fs-utils.js";
import { isSafeName, isWithin, relativeTarget } from "./names.js";
import {
  AGENTS_DIR,
  KIND_SYMLINK,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_SKIPPED,
  type LinkResult,
  type LinkStatus,
} from "./types.js";

/** One agent folder linked to a directory inside .agents. */
interface FolderLink {
  readonly path: string;
  readonly source: string;
  /**
   * Picks which yaawn entries are linked one by one when the folder
   * already exists as a real folder: skill directories or instruction
   * files.
   */
  readonly entryIsDir: boolean;
}

/** One symlink to place: where, how it is reported, and what it points to. */
interface PlannedLink {
  readonly linkPath: string;
  readonly relative: string;
  readonly target: string;
  readonly type: "dir" | "file";
}

type LinkState = "missing" | "own" | "realDir" | "foreign";

/** Vibe has no folder links: it reads .agents/skills natively. */
const FOLDER_LINKS: Readonly<Record<Agent, readonly FolderLink[]>> = {
  [AGENT_COPILOT]: [
    { path: ".github/skills", source: "skills", entryIsDir: true },
    { path: ".github/instructions", source: "instructions", entryIsDir: false },
  ],
  [AGENT_CLAUDE]: [{ path: ".claude/skills", source: "skills", entryIsDir: true }],
  [AGENT_VIBE]: [],
};

/** Every folder any agent may have linked, including the legacy .claude/rules link. */
export const REMOVABLE_FOLDERS: readonly string[] = [
  ".github/skills",
  ".github/instructions",
  ".claude/skills",
  ".claude/rules",
];

/**
 * Places and inspects links into .agents inside one project. It never
 * removes or overwrites anything that is not a link into .agents.
 */
export class Linker {
  private readonly agentsDir: string;
  private readonly results: LinkResult[] = [];

  constructor(
    private readonly root: string,
    private readonly prefix = "",
  ) {
    this.agentsDir = path.join(root, AGENTS_DIR);
  }

  /** Links every folder of agent; a failure is recorded and the remaining links are still attempted. */
  async linkAgentFolders(agent: Agent): Promise<LinkResult[]> {
    for (const folder of FOLDER_LINKS[agent]) {
      await this.linkFolder(folder);
    }
    return [...this.results];
  }

  private async linkFolder(folder: FolderLink): Promise<void> {
    if (!(await isContainedDirectory(this.root, AGENTS_DIR, folder.source))) {
      return;
    }
    const target = relativeTarget(folder.path, `${AGENTS_DIR}/${folder.source}`);
    let linkPath: string;
    try {
      linkPath = containEntry(this.root, folder.path);
    } catch (error) {
      this.record(LINK_FAILED, folder.path, target, error);
      return;
    }
    await this.place({ linkPath, relative: folder.path, target, type: "dir" }, folder);
  }

  /**
   * Creates a missing link, keeps a link into .agents and skips any other
   * entry; with inside set, a real folder at the link path gets the yaawn
   * entries linked one by one.
   */
  private async place(link: PlannedLink, inside?: FolderLink): Promise<void> {
    try {
      const state = await this.classify(link.linkPath);
      if (state === "missing") {
        await createLink(link);
        this.record(LINK_CREATED, link.relative, link.target);
      } else if (state === "own") {
        this.record(LINK_EXISTED, link.relative, link.target);
      } else if (state === "realDir" && inside !== undefined) {
        await this.linkEntries(link.linkPath, inside);
      } else {
        this.record(LINK_SKIPPED, link.relative, link.target);
      }
    } catch (error) {
      this.record(LINK_FAILED, link.relative, link.target, error);
    }
  }

  /** Links each prefixed yaawn entry of the folder's source into dir, a real folder the user owns. */
  private async linkEntries(dir: string, folder: FolderLink): Promise<void> {
    const entries = await readSortedDir(contain(this.root, AGENTS_DIR, folder.source));
    for (const entry of entries) {
      const matchesKind = folder.entryIsDir ? entry.isDirectory() : entry.isFile();
      if (!entry.name.startsWith(this.prefix) || !isSafeName(entry.name) || !matchesKind) {
        continue;
      }
      const relative = `${folder.path}/${entry.name}`;
      const target = relativeTarget(relative, `${AGENTS_DIR}/${folder.source}/${entry.name}`);
      const type = folder.entryIsDir ? "dir" : "file";
      await this.place({ linkPath: path.join(dir, entry.name), relative, target, type });
    }
  }

  private record(status: LinkStatus, relative: string, target: string, error?: unknown): void {
    const failure = status === LINK_FAILED ? { manualCommand: `ln -s ${target} ${relative}`, error } : {};
    this.results.push({ kind: KIND_SYMLINK, status, path: relative, target, ...failure });
  }

  /** Inspects linkPath itself and never follows it. */
  async classify(linkPath: string): Promise<LinkState> {
    const stats = await lstatIfExists(linkPath);
    if (stats === undefined) {
      return "missing";
    }
    if (stats.isSymbolicLink()) {
      return (await this.pointsIntoAgents(linkPath)) ? "own" : "foreign";
    }
    return stats.isDirectory() ? "realDir" : "foreign";
  }

  /** Resolves the link's target text against the link's folder, without touching the target, and checks it lies in .agents. */
  async pointsIntoAgents(linkPath: string): Promise<boolean> {
    let target: string;
    try {
      target = await readlink(linkPath);
    } catch {
      return false;
    }
    return isWithin(this.agentsDir, path.resolve(path.dirname(linkPath), target));
  }

  /** Removes the link at linkPath only while it still points into .agents. Reports whether it was removed. */
  async unlinkOwn(linkPath: string): Promise<boolean> {
    if ((await this.classify(linkPath)) !== "own") {
      return false;
    }
    await unlink(linkPath);
    return true;
  }
}

async function createLink(link: PlannedLink): Promise<void> {
  await mkdir(path.dirname(link.linkPath), { recursive: true, mode: DIR_MODE });
  await symlink(link.target.split("/").join(path.sep), link.linkPath, link.type);
}
