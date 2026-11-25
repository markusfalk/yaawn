import {
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rmdir,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import {
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_COPILOT,
  AGENT_VIBE,
  type Agent,
  contain,
} from "../config/index.js";
import {
  DIR_MODE,
  containEntry,
  isContainedDirectory,
  isContainedFile,
  lstatIfExists,
  readSortedDir,
} from "./fs-utils.js";
import { isSafeName, isWithin, relativeTarget } from "./names.js";
import {
  KIND_SYMLINK,
  LINK_ACTION_CREATE,
  LINK_ACTION_REMOVE,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_KEPT,
  LINK_REFERENCED,
  LINK_REMOVED,
  LINK_SKIPPED,
  type LinkEntry,
  type LinkResult,
  type LinkStatus,
  VIBE_SKILLS_LINK,
  YAAWN_DIR,
} from "./types.js";

/**
 * How an agent reaches one .yaawn folder or file: "folder" places one
 * link at path to the whole folder; "entries" keeps path a real folder
 * holding one link per yaawn entry; "either" places the folder link
 * while path is missing and links the entries one by one once path is a
 * real folder the project owns; "file" places one link at path to a
 * single file.
 */
type LinkMode = "folder" | "entries" | "either" | "file";

/** One .yaawn folder or file as one agent reaches it. */
interface LinkGroup {
  /** The project-relative, slash-separated link or folder of links. */
  readonly path: string;
  /** The folder inside .yaawn the links point at, or the file for mode "file". */
  readonly source: string;
  readonly mode: LinkMode;
  /** Whether the entries linked one by one are directories (skills) or files. */
  readonly entryIsDir: boolean;
  /** Entry names that are never linked. */
  readonly exclude: readonly string[];
  /**
   * Whether the link at path is yaawn's own only while it resolves exactly
   * to .yaawn/<source>; otherwise any link into .yaawn is own. A pinned
   * link pointing anywhere else is never replaced or removed.
   */
  readonly pinsTarget: boolean;
}

/** The Vibe bridge skill; Vibe reads it through the .vibe/skills link, Claude Code must not list it. */
const VIBE_BRIDGE_SKILL = "yaawn-instructions";

/** The ELI5 output style; skills read it by path, Claude Code must not list it. */
const ELI5_OUTPUT_STYLE = "yaawn-eli5.instructions.md";

/** The instructions Codex reads as the project's root AGENTS.md. */
const CODEX_INSTRUCTIONS = "instructions/yaawn-codex.instructions.md";

/** Every yaawn link per agent. */
const LAYOUT: Readonly<Record<Agent, readonly LinkGroup[]>> = {
  [AGENT_COPILOT]: [
    {
      path: ".github/instructions/yaawn",
      source: "instructions",
      mode: "folder",
      entryIsDir: true,
      exclude: [],
      pinsTarget: false,
    },
    {
      path: ".github/skills",
      source: "skills",
      mode: "either",
      entryIsDir: true,
      exclude: [],
      pinsTarget: false,
    },
  ],
  [AGENT_CLAUDE]: [
    {
      path: ".claude/rules/yaawn",
      source: "instructions",
      mode: "folder",
      entryIsDir: true,
      exclude: [],
      pinsTarget: false,
    },
    {
      path: ".claude/skills",
      source: "skills",
      mode: "entries",
      entryIsDir: true,
      exclude: [VIBE_BRIDGE_SKILL],
      pinsTarget: false,
    },
    {
      path: ".claude/output-styles",
      source: "output-styles",
      mode: "entries",
      entryIsDir: false,
      exclude: [ELI5_OUTPUT_STYLE],
      pinsTarget: false,
    },
  ],
  [AGENT_VIBE]: [
    {
      path: VIBE_SKILLS_LINK,
      source: "skills",
      mode: "folder",
      entryIsDir: true,
      exclude: [],
      pinsTarget: true,
    },
  ],
  [AGENT_CODEX]: [
    {
      path: ".agents/skills",
      source: "skills",
      mode: "entries",
      entryIsDir: true,
      exclude: [VIBE_BRIDGE_SKILL],
      pinsTarget: false,
    },
    {
      path: "AGENTS.md",
      source: CODEX_INSTRUCTIONS,
      mode: "file",
      entryIsDir: false,
      exclude: [],
      pinsTarget: false,
    },
  ],
};

/** Whether the group links entries one by one inside a real folder. */
function linksEntries(group: LinkGroup): boolean {
  return group.mode === "entries" || group.mode === "either";
}

/** Whether the group places one link at its path. */
function linksPath(group: LinkGroup): boolean {
  return group.mode !== "entries";
}

/**
 * missing: nothing there; own: a symlink into .yaawn, or for a group that
 * pins its target, exactly to its .yaawn source; realDir: a real folder;
 * foreign: anything else; blocked: a folder on the way is a symlink,
 * which is never looked or written through.
 */
type LinkState = "missing" | "own" | "realDir" | "foreign" | "blocked";

/** The .yaawn source the link at relative must resolve to exactly, for a group that pins its target. */
function pinnedSource(relative: string): string | undefined {
  return Object.values(LAYOUT)
    .flat()
    .find((group) => group.pinsTarget && group.path === relative)?.source;
}

/** The agent whose links live at relative, a link path or an entry directly inside a folder of links. */
export function managingAgent(relative: string): Agent | undefined {
  const parent = path.posix.dirname(relative);
  for (const [agent, groups] of Object.entries(LAYOUT) as [
    Agent,
    readonly LinkGroup[],
  ][]) {
    const matches = groups.some(
      (group) =>
        (linksPath(group) && group.path === relative) ||
        (linksEntries(group) && group.path === parent),
    );
    if (matches) {
      return agent;
    }
  }
  return undefined;
}

/**
 * Places, finds and removes the yaawn links of one project. Every link is
 * relative and points directly at a real folder or file in .yaawn. It
 * never removes, overwrites or writes through anything that is not its
 * own link: a link into .yaawn, or for a group that pins its target, a
 * link exactly to its .yaawn source.
 */
export class Linker {
  private readonly yaawnDir: string;
  private readonly results: LinkResult[] = [];

  constructor(
    private readonly root: string,
    private readonly prefix: string,
  ) {
    this.yaawnDir = path.join(root, YAAWN_DIR);
  }

  /**
   * Creates the links of agent and removes its links whose entry the
   * payload no longer ships. A failure is recorded and the remaining
   * links are still attempted.
   */
  async link(agent: Agent): Promise<LinkResult[]> {
    for (const group of LAYOUT[agent]) {
      await this.linkGroup(group);
    }
    return this.results.splice(0);
  }

  /** Removes every link of agent, recording each removal and failure. */
  async unlink(agent: Agent): Promise<LinkResult[]> {
    for (const entry of await this.installed(agent)) {
      await this.removeRecorded(entry.path);
    }
    return this.results.splice(0);
  }

  /** Lists the own links of agent; it only reads the file system. */
  async installed(agent: Agent): Promise<LinkEntry[]> {
    const entries: LinkEntry[] = [];
    for (const group of LAYOUT[agent]) {
      for (const relative of await this.ownLinks(group)) {
        entries.push({ kind: KIND_SYMLINK, agent, path: relative });
      }
    }
    return entries;
  }

  /**
   * Removes the link at relative only while it is still own, then
   * removes the folders that removal left empty. Returns the target the
   * link pointed at, or undefined when nothing was removed.
   */
  async removeOwn(relative: string): Promise<string | undefined> {
    if ((await this.stateOf(relative)) !== "own") {
      return undefined;
    }
    const linkPath = containEntry(this.root, relative);
    const target = await readlink(linkPath);
    await unlink(linkPath);
    await this.pruneEmpty(path.posix.dirname(relative));
    return target.split(path.sep).join("/");
  }

  private async linkGroup(group: LinkGroup): Promise<void> {
    const isFile = group.mode === "file";
    const shipped = isFile
      ? await isContainedFile(this.root, YAAWN_DIR, group.source)
      : await isContainedDirectory(this.root, YAAWN_DIR, group.source);
    if (!shipped) {
      return;
    }
    const folderTarget = relativeTarget(
      group.path,
      `${YAAWN_DIR}/${group.source}`,
    );
    if (isFile && (await this.keepOwnFile(group))) {
      return;
    }
    if (group.mode === "folder" || isFile) {
      await this.placeLink(group.path, folderTarget, isFile ? "file" : "dir");
      return;
    }
    let state: LinkState;
    try {
      state = await this.stateOf(group.path);
    } catch (error) {
      await this.recordGroup(group, LINK_FAILED, error);
      return;
    }
    if (group.mode === "either" && (state === "missing" || state === "own")) {
      await this.placeLink(group.path, folderTarget, "dir");
    } else if (state === "missing" || state === "realDir") {
      await this.placeEntries(group);
    } else {
      await this.recordGroup(group, LINK_SKIPPED);
    }
  }

  /**
   * Keeps the project's own file at the path of a "file" group, such as a
   * team AGENTS.md, instead of skipping the link: records it as referenced
   * when it already names the group's .yaawn file and as kept otherwise,
   * so the report can name the line to add. Returns false when the path
   * is not such a file and the link is placed as usual.
   */
  private async keepOwnFile(group: LinkGroup): Promise<boolean> {
    const pointer = `${YAAWN_DIR}/${group.source}`;
    let text: string | undefined;
    try {
      if ((await this.stateOf(group.path)) !== "foreign") {
        return false;
      }
      text = await this.ownFileText(group.path);
    } catch (error) {
      this.record(LINK_FAILED, group.path, pointer, error);
      return true;
    }
    if (text === undefined) {
      return false;
    }
    this.record(
      text.includes(pointer) ? LINK_REFERENCED : LINK_KEPT,
      group.path,
      pointer,
    );
    return true;
  }

  /**
   * The text of the project's own file at relative: a regular file, or a
   * symlink that resolves to a regular file inside the project, such as
   * AGENTS.md → CLAUDE.md. Undefined for anything else.
   */
  private async ownFileText(relative: string): Promise<string | undefined> {
    const filePath = containEntry(this.root, relative);
    const stats = await lstatIfExists(filePath);
    if (stats === undefined) {
      return undefined;
    }
    if (stats.isSymbolicLink()) {
      let resolved: string;
      try {
        resolved = await realpath(filePath);
      } catch {
        return undefined;
      }
      if (
        !isWithin(await realpath(this.root), resolved) ||
        !(await stat(resolved)).isFile()
      ) {
        return undefined;
      }
      return readFile(resolved, "utf8");
    }
    return stats.isFile() ? readFile(filePath, "utf8") : undefined;
  }

  /** Records the folder link of an "either" group, or each entry link of an "entries" group, with status. */
  private async recordGroup(
    group: LinkGroup,
    status: LinkStatus,
    error?: unknown,
  ): Promise<void> {
    if (group.mode === "either") {
      this.record(
        status,
        group.path,
        relativeTarget(group.path, `${YAAWN_DIR}/${group.source}`),
        error,
      );
      return;
    }
    for (const name of await this.expectedEntries(group)) {
      const relative = `${group.path}/${name}`;
      this.record(
        status,
        relative,
        this.entryTarget(group, relative, name),
        error,
      );
    }
  }

  /** Links each yaawn entry of the group's .yaawn folder into its real folder, then removes the stale ones. */
  private async placeEntries(group: LinkGroup): Promise<void> {
    const names = await this.expectedEntries(group);
    const type = group.entryIsDir ? "dir" : "file";
    for (const name of names) {
      const relative = `${group.path}/${name}`;
      await this.placeLink(
        relative,
        this.entryTarget(group, relative, name),
        type,
      );
    }
    if ((await this.stateOf(group.path)) !== "realDir") {
      return;
    }
    for (const relative of await this.ownLinksIn(group)) {
      if (!names.includes(path.posix.basename(relative))) {
        await this.removeRecorded(relative);
      }
    }
  }

  private entryTarget(
    group: LinkGroup,
    relative: string,
    name: string,
  ): string {
    return relativeTarget(relative, `${YAAWN_DIR}/${group.source}/${name}`);
  }

  /** The yaawn entries of the group's .yaawn folder that get a link, sorted by name. */
  private async expectedEntries(group: LinkGroup): Promise<string[]> {
    const entries = await readSortedDir(
      contain(this.root, YAAWN_DIR, group.source),
    );
    return entries
      .filter(
        (entry) =>
          entry.name.startsWith(this.prefix) &&
          isSafeName(entry.name) &&
          !group.exclude.includes(entry.name) &&
          (group.entryIsDir ? entry.isDirectory() : entry.isFile()),
      )
      .map((entry) => entry.name);
  }

  /**
   * Creates a missing link, keeps an own link with the same target,
   * replaces an own link with another target and skips anything else.
   */
  private async placeLink(
    relative: string,
    target: string,
    type: "dir" | "file",
  ): Promise<void> {
    try {
      const state = await this.stateOf(relative);
      if (state === "missing") {
        await createLink(containEntry(this.root, relative), target, type);
        this.record(LINK_CREATED, relative, target);
      } else if (state === "own") {
        await this.refreshLink(relative, target, type);
      } else {
        this.record(LINK_SKIPPED, relative, target);
      }
    } catch (error) {
      this.record(LINK_FAILED, relative, target, error);
    }
  }

  private async refreshLink(
    relative: string,
    target: string,
    type: "dir" | "file",
  ): Promise<void> {
    const linkPath = containEntry(this.root, relative);
    if ((await readlink(linkPath)) === toNative(target)) {
      this.record(LINK_EXISTED, relative, target);
      return;
    }
    await unlink(linkPath);
    await createLink(linkPath, target, type);
    this.record(LINK_CREATED, relative, target);
  }

  private async removeRecorded(relative: string): Promise<void> {
    try {
      const target = await this.removeOwn(relative);
      if (target !== undefined) {
        this.results.push({
          kind: KIND_SYMLINK,
          status: LINK_REMOVED,
          action: LINK_ACTION_REMOVE,
          path: relative,
          target,
        });
      }
    } catch (error) {
      this.results.push({
        kind: KIND_SYMLINK,
        status: LINK_FAILED,
        action: LINK_ACTION_REMOVE,
        path: relative,
        target: "",
        manualCommand: `rm ${relative}`,
        error,
      });
    }
  }

  private record(
    status: LinkStatus,
    relative: string,
    target: string,
    error?: unknown,
  ): void {
    const manual =
      status === LINK_SKIPPED || status === LINK_FAILED
        ? { manualCommand: `ln -s ${target} ${relative}` }
        : {};
    this.results.push({
      kind: KIND_SYMLINK,
      status,
      action: LINK_ACTION_CREATE,
      path: relative,
      target,
      ...manual,
      ...(error === undefined ? {} : { error }),
    });
  }

  /** The own links of group: its folder or file link, or the yaawn links inside its real folder. */
  private async ownLinks(group: LinkGroup): Promise<string[]> {
    const state = await this.stateOf(group.path);
    if (linksPath(group) && state === "own") {
      return [group.path];
    }
    return linksEntries(group) && state === "realDir"
      ? this.ownLinksIn(group)
      : [];
  }

  /** The prefixed links into .yaawn directly inside the group's real folder. */
  private async ownLinksIn(group: LinkGroup): Promise<string[]> {
    const dir = containEntry(this.root, group.path);
    const links: string[] = [];
    for (const child of await readSortedDir(dir)) {
      if (
        !child.isSymbolicLink() ||
        !child.name.startsWith(this.prefix) ||
        !isSafeName(child.name)
      ) {
        continue;
      }
      if (await this.pointsIntoYaawn(path.join(dir, child.name))) {
        links.push(`${group.path}/${child.name}`);
      }
    }
    return links;
  }

  /** Inspects relative itself, never following it or a symlinked folder on its way. */
  private async stateOf(relative: string): Promise<LinkState> {
    if (await this.hasSymlinkedParent(relative)) {
      return "blocked";
    }
    const linkPath = containEntry(this.root, relative);
    const stats = await lstatIfExists(linkPath);
    if (stats === undefined) {
      return "missing";
    }
    if (stats.isSymbolicLink()) {
      return (await this.isOwnLink(relative, linkPath)) ? "own" : "foreign";
    }
    return stats.isDirectory() ? "realDir" : "foreign";
  }

  /** Reports whether a folder between the project root and relative is a symlink. */
  private async hasSymlinkedParent(relative: string): Promise<boolean> {
    let current = this.root;
    for (const part of relative.split("/").slice(0, -1)) {
      current = path.join(current, part);
      const stats = await lstatIfExists(current);
      if (stats === undefined) {
        return false;
      }
      if (stats.isSymbolicLink()) {
        return true;
      }
    }
    return false;
  }

  /**
   * Whether the link at relative is own: it resolves exactly to its pinned
   * .yaawn source when its group pins one, and into .yaawn otherwise.
   */
  private async isOwnLink(
    relative: string,
    linkPath: string,
  ): Promise<boolean> {
    const pinned = pinnedSource(relative);
    if (pinned === undefined) {
      return this.pointsIntoYaawn(linkPath);
    }
    const resolved = await resolveLinkTarget(linkPath);
    return resolved === path.join(this.yaawnDir, ...pinned.split("/"));
  }

  /** Checks that the link's target, resolved without touching it, lies in .yaawn. */
  private async pointsIntoYaawn(linkPath: string): Promise<boolean> {
    const resolved = await resolveLinkTarget(linkPath);
    return resolved !== undefined && isWithin(this.yaawnDir, resolved);
  }

  /** Removes relativeDir and its parents while they are empty real folders, stopping at the project root. */
  private async pruneEmpty(relativeDir: string): Promise<void> {
    let current = relativeDir;
    while (current !== "." && current !== "") {
      const dir = containEntry(this.root, current);
      const stats = await lstatIfExists(dir);
      if (
        stats === undefined ||
        !stats.isDirectory() ||
        (await readdir(dir)).length > 0
      ) {
        return;
      }
      await rmdir(dir);
      current = path.posix.dirname(current);
    }
  }
}

/**
 * Resolves the link's target text against the link's folder, without
 * touching the target; undefined when the link cannot be read.
 */
async function resolveLinkTarget(
  linkPath: string,
): Promise<string | undefined> {
  try {
    return path.resolve(path.dirname(linkPath), await readlink(linkPath));
  } catch {
    return undefined;
  }
}

function toNative(target: string): string {
  return target.split("/").join(path.sep);
}

/** Creates the link; missing parent folders are created as real folders. */
async function createLink(
  linkPath: string,
  target: string,
  type: "dir" | "file",
): Promise<void> {
  await mkdir(path.dirname(linkPath), { recursive: true, mode: DIR_MODE });
  await symlink(toNative(target), linkPath, type);
}
