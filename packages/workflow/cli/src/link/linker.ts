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
} from 'node:fs/promises';
import path from 'node:path';
import {
  AGENT_ANTIGRAVITY,
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  type Agent,
  contain,
} from '../config/index.js';
import { MissingLinkLayoutError } from './errors.js';
import {
  DIR_MODE,
  containEntry,
  isContainedDirectory,
  isContainedFile,
  lstatIfExists,
  readSortedDir,
} from './fs-utils.js';
import { isSafeName, isWithin, relativeTarget } from './names.js';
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
  LINK_SUPERSEDED,
  type LinkEntry,
  type LinkPlacementResult,
  type LinkResult,
  type OwnFileResult,
  VIBE_SKILLS_LINK,
  YAAWN_DIR,
} from './types.js';

/**
 * How an agent reaches one .yaawn folder or file: "folder" places one
 * link at path to the whole folder; "entries" keeps path a real folder
 * holding one link per yaawn entry; "file" places one link at path to a
 * single file.
 */
type LinkMode = 'folder' | 'entries' | 'file';

/** The fields of every .yaawn folder or file as one agent reaches it. */
interface LinkGroupFields {
  /** The project-relative, slash-separated link or folder of links. */
  readonly path: string;
  /** The folder inside .yaawn the links point at, or the file for mode "file". */
  readonly source: string;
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
  /**
   * The agent whose own group at the same path replaces this one while it
   * is selected too, such as Antigravity's AGENTS.md over Codex's.
   */
  readonly yieldsTo?: Agent;
}

/** A .yaawn folder an agent reaches through one folder link or one link per entry. */
interface FolderLinkGroup extends LinkGroupFields {
  readonly mode: Exclude<LinkMode, 'file'>;
}

/** A single .yaawn file an agent reaches through one file link, such as AGENTS.md. */
interface FileLinkGroup extends LinkGroupFields {
  readonly mode: 'file';
  /**
   * The agents its .yaawn file is meant for, as the file words them; a
   * project's own file at path names it this way.
   */
  readonly readers: string;
}

/** One .yaawn folder or file as one agent reaches it. */
type LinkGroup = FolderLinkGroup | FileLinkGroup;

/** The status of a link the linker placed, kept, skipped, removed or failed on. */
type PlacementStatus = LinkPlacementResult['status'];

/** The Vibe bridge skill; Vibe reads it through the .vibe/skills link, Claude Code must not list it. */
const VIBE_BRIDGE_SKILL = 'yaawn-instructions';

/** The ELI5 output style; skills read it by path, Claude Code must not list it. */
const ELI5_OUTPUT_STYLE = 'yaawn-eli5.instructions.md';

/** The root AGENTS.md Codex and Antigravity read their project instructions from. */
const ROOT_AGENTS_MD = 'AGENTS.md';

/**
 * The skill links Codex and Antigravity share: both read the Agent Skills
 * standard from .agents/skills.
 */
const AGENTS_SKILLS: LinkGroup = {
  path: '.agents/skills',
  source: 'skills',
  mode: 'entries',
  entryIsDir: true,
  exclude: [VIBE_BRIDGE_SKILL],
  pinsTarget: false,
};

/**
 * The root AGENTS.md of Codex alone. While Antigravity is selected too,
 * Antigravity's AGENTS.md replaces it: that file serves both agents.
 */
const CODEX_AGENTS_FILE: FileLinkGroup = {
  path: ROOT_AGENTS_MD,
  source: 'instructions/yaawn-codex.instructions.md',
  mode: 'file',
  entryIsDir: false,
  exclude: [],
  pinsTarget: false,
  yieldsTo: AGENT_ANTIGRAVITY,
  readers: 'Codex',
};

/** The root AGENTS.md of Antigravity, worded for Codex too. */
const ANTIGRAVITY_AGENTS_FILE: FileLinkGroup = {
  path: ROOT_AGENTS_MD,
  source: 'instructions/yaawn-antigravity.instructions.md',
  mode: 'file',
  entryIsDir: false,
  exclude: [],
  pinsTarget: false,
  readers: 'Codex or Antigravity',
};

/**
 * Every yaawn link per agent. The registry is read at runtime, so the
 * compiler cannot check that every registry agent has an entry: the
 * link tests compare layoutAgents with the registry instead.
 */
const LAYOUT: Readonly<Partial<Record<Agent, readonly LinkGroup[]>>> = {
  [AGENT_CLAUDE]: [
    {
      path: '.claude/rules/yaawn',
      source: 'instructions',
      mode: 'folder',
      entryIsDir: true,
      exclude: [],
      pinsTarget: false,
    },
    {
      path: '.claude/skills',
      source: 'skills',
      mode: 'entries',
      entryIsDir: true,
      exclude: [VIBE_BRIDGE_SKILL],
      pinsTarget: false,
    },
    {
      path: '.claude/output-styles',
      source: 'output-styles',
      mode: 'entries',
      entryIsDir: false,
      exclude: [ELI5_OUTPUT_STYLE],
      pinsTarget: false,
    },
  ],
  [AGENT_VIBE]: [
    {
      path: VIBE_SKILLS_LINK,
      source: 'skills',
      mode: 'folder',
      entryIsDir: true,
      exclude: [],
      pinsTarget: true,
    },
  ],
  [AGENT_CODEX]: [AGENTS_SKILLS, CODEX_AGENTS_FILE],
  [AGENT_ANTIGRAVITY]: [AGENTS_SKILLS, ANTIGRAVITY_AGENTS_FILE],
};

/** The agents with a link layout; the registry must list exactly these. */
export function layoutAgents(): Agent[] {
  return Object.keys(LAYOUT);
}

/**
 * Every project-relative path the linker may place a link at, for the
 * entries a prefix names: a folder or file link's own path, and
 * `<folder>/<prefix>*` for a folder of entry links. Read-only and without
 * a production caller: tests check it against the installed payload list.
 */
export function linkPaths(prefix: string): readonly string[] {
  const paths = layoutAgents()
    .flatMap((agent) => groupsOf(agent))
    .map((group) =>
      linksEntries(group) ? `${group.path}/${prefix}*` : group.path,
    );
  return [...new Set(paths)];
}

/**
 * The link groups of agent. An agent without a layout entry throws
 * instead of failing on a missing entry; own keys only, so a name such
 * as "constructor" never reaches the prototype.
 */
function groupsOf(agent: Agent): readonly LinkGroup[] {
  const groups = Object.hasOwn(LAYOUT, agent) ? LAYOUT[agent] : undefined;
  if (groups === undefined) {
    throw new MissingLinkLayoutError(agent);
  }
  return groups;
}

/**
 * Whether the group links entries one by one inside a real folder;
 * otherwise it places one link at its path.
 */
function linksEntries(group: LinkGroup): boolean {
  return group.mode === 'entries';
}

/**
 * missing: nothing there; own: a symlink into .yaawn, or for a group that
 * pins its target, exactly to its .yaawn source; realDir: a real folder;
 * foreign: anything else; blocked: a folder on the way is a symlink,
 * which is never looked or written through.
 */
type LinkState = 'missing' | 'own' | 'realDir' | 'foreign' | 'blocked';

/** The .yaawn source the link at relative must resolve to exactly, for a group that pins its target. */
function pinnedSource(relative: string): string | undefined {
  return layoutAgents()
    .flatMap((agent) => groupsOf(agent))
    .find((group) => group.pinsTarget && group.path === relative)?.source;
}

/**
 * The agents whose links live at relative, a link path or an entry
 * directly inside a folder of links, in layout order. Agents that share a
 * layout, such as Codex and Antigravity, share every such path.
 */
export function managingAgents(relative: string): Agent[] {
  const parent = path.posix.dirname(relative);
  return layoutAgents().filter((agent) =>
    groupsOf(agent).some((group) =>
      linksEntries(group) ? group.path === parent : group.path === relative,
    ),
  );
}

/**
 * Whether agent places its group in a run that links selected: not while
 * the group yields to a selected agent, and for a group selected agents
 * share, only when agent is the first of them in layout order.
 */
function placesGroup(
  agent: Agent,
  group: LinkGroup,
  selected: readonly Agent[],
): boolean {
  if (group.yieldsTo !== undefined && selected.includes(group.yieldsTo)) {
    return false;
  }
  const placing = layoutAgents().find(
    (other) =>
      (other === agent || selected.includes(other)) &&
      groupsOf(other).includes(group),
  );
  return placing === agent;
}

/**
 * The project-relative .yaawn files of the "file" groups that yield their
 * path to group, such as Codex's AGENTS.md file to Antigravity's: a
 * project's own file that names one of them should name group's file
 * instead, or its agents load the yaawn instructions twice.
 */
function supersededPointers(group: FileLinkGroup): string[] {
  return layoutAgents()
    .flatMap((agent) => groupsOf(agent))
    .filter(
      (other) =>
        other.mode === 'file' &&
        other.path === group.path &&
        other.yieldsTo !== undefined &&
        groupsOf(other.yieldsTo).includes(group),
    )
    .map(pointerOf);
}

/** The project-relative .yaawn file of group. */
function pointerOf(group: LinkGroup): string {
  return `${YAAWN_DIR}/${group.source}`;
}

/**
 * The "file" group at the path of group that replaces it while the agent
 * group yields to is selected too, such as Antigravity's AGENTS.md file
 * for Codex's: its .yaawn file serves group's agents as well.
 */
function servingGroup(group: FileLinkGroup): FileLinkGroup | undefined {
  if (group.yieldsTo === undefined) {
    return undefined;
  }
  return groupsOf(group.yieldsTo).find(
    (other): other is FileLinkGroup =>
      other.mode === 'file' && other.path === group.path,
  );
}

/**
 * The report of the project's own file with text at the path of group:
 * superseded when it names a .yaawn file group's file replaces, so the
 * report names the line to replace; else referenced when it already
 * names group's .yaawn file, and kept otherwise, so the report names the
 * line to add.
 */
function ownFileResult(group: FileLinkGroup, text: string): OwnFileResult {
  const fields = {
    kind: KIND_SYMLINK,
    action: LINK_ACTION_CREATE,
    path: group.path,
    target: pointerOf(group),
    readers: group.readers,
  } as const;
  const outdated = supersededPointers(group).find((named) =>
    text.includes(named),
  );
  if (outdated !== undefined) {
    return { ...fields, status: LINK_SUPERSEDED, outdated };
  }
  return {
    ...fields,
    status: text.includes(fields.target) ? LINK_REFERENCED : LINK_KEPT,
  };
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
   * payload no longer ships. A group that yields to another selected
   * agent is left to that agent, and a group several selected agents
   * share, such as .agents/skills, is placed and reported once, by the
   * first of them in layout order. A failure is recorded and the remaining
   * links are still attempted.
   */
  async link(
    agent: Agent,
    selected: readonly Agent[] = [agent],
  ): Promise<LinkResult[]> {
    for (const group of groupsOf(agent)) {
      if (placesGroup(agent, group, selected)) {
        await this.linkGroup(group);
      }
    }
    return this.results.splice(0);
  }

  /**
   * Removes every link of agent that none of the kept agents shares,
   * recording each removal and failure: a link Codex and Antigravity
   * share stays while either of them is still selected.
   */
  async unlink(
    agent: Agent,
    kept: readonly Agent[] = [],
  ): Promise<LinkResult[]> {
    for (const entry of await this.installed(agent)) {
      if (!managingAgents(entry.path).some((other) => kept.includes(other))) {
        await this.removeRecorded(entry.path);
      }
    }
    return this.results.splice(0);
  }

  /**
   * Lists the own links of agent; it only reads the file system. A file
   * link several agents place, such as AGENTS.md, is listed only under its
   * owner; a link of a folder several agents share, such as
   * .agents/skills, is listed under each of them.
   */
  async installed(agent: Agent): Promise<LinkEntry[]> {
    const entries: LinkEntry[] = [];
    for (const group of groupsOf(agent)) {
      for (const relative of await this.ownLinks(group)) {
        if (group.mode !== 'file' || (await this.owner(relative)) === agent) {
          entries.push({ kind: KIND_SYMLINK, agent, path: relative });
        }
      }
    }
    return entries;
  }

  /**
   * The one agent a link at relative belongs to when several agents manage
   * it: the first managing agent whose own file link is in place, else the
   * first of them in layout order. So AGENTS.md and the .agents/skills
   * links belong to Antigravity while AGENTS.md links Antigravity's .yaawn
   * file, and to Codex otherwise. It only reads the file system.
   */
  async owner(relative: string): Promise<Agent | undefined> {
    const managing = managingAgents(relative);
    for (const agent of managing) {
      if (await this.linksOwnFile(agent)) {
        return agent;
      }
    }
    return managing[0];
  }

  /** Whether a file link of agent, such as AGENTS.md, links agent's own .yaawn file. */
  private async linksOwnFile(agent: Agent): Promise<boolean> {
    for (const group of groupsOf(agent)) {
      if (group.mode === 'file' && (await this.linksSource(group))) {
        return true;
      }
    }
    return false;
  }

  /** Whether the link at the path of group resolves exactly to group's .yaawn source. */
  private async linksSource(group: LinkGroup): Promise<boolean> {
    const resolved = await resolveLinkTarget(
      containEntry(this.root, group.path),
    );
    return resolved === path.join(this.yaawnDir, ...group.source.split('/'));
  }

  /**
   * Removes the link at relative only while it is still own, then
   * removes the folders that removal left empty. Returns the target the
   * link pointed at, or undefined when nothing was removed.
   */
  async removeOwn(relative: string): Promise<string | undefined> {
    if ((await this.stateOf(relative)) !== 'own') {
      return undefined;
    }
    const linkPath = containEntry(this.root, relative);
    const target = await readlink(linkPath);
    await unlink(linkPath);
    await this.pruneEmpty(path.posix.dirname(relative));
    return target.split(path.sep).join('/');
  }

  private async linkGroup(group: LinkGroup): Promise<void> {
    const isFile = group.mode === 'file';
    const shipped = isFile
      ? await isContainedFile(this.root, YAAWN_DIR, group.source)
      : await isContainedDirectory(this.root, YAAWN_DIR, group.source);
    if (!shipped) {
      return;
    }
    const folderTarget = relativeTarget(group.path, pointerOf(group));
    if (group.mode === 'file' && (await this.keepOwnFile(group))) {
      return;
    }
    if (!linksEntries(group)) {
      await this.placeLink(group.path, folderTarget, isFile ? 'file' : 'dir');
      return;
    }
    let state: LinkState;
    try {
      state = await this.stateOf(group.path);
    } catch (error) {
      await this.recordGroup(group, LINK_FAILED, error);
      return;
    }
    if (state === 'missing' || state === 'realDir') {
      await this.placeEntries(group);
    } else {
      await this.recordGroup(group, LINK_SKIPPED);
    }
  }

  /**
   * Keeps the project's own file at the path of a "file" group, such as a
   * team AGENTS.md, instead of skipping the link; see recordOwnFile.
   * Returns false when the path is not such a file and the link is placed
   * as usual.
   */
  private async keepOwnFile(group: FileLinkGroup): Promise<boolean> {
    let text: string | undefined;
    try {
      if ((await this.stateOf(group.path)) !== 'foreign') {
        return false;
      }
      text = await this.ownFileText(group.path);
    } catch (error) {
      this.record(LINK_FAILED, group.path, pointerOf(group), error);
      return true;
    }
    if (text === undefined) {
      return false;
    }
    this.recordOwnFile(group, text);
    return true;
  }

  /**
   * Records the project's own file with text at the path of group; see
   * ownFileResult. A file that names the .yaawn file of group's serving
   * group, such as the Antigravity file while Codex is selected alone, is
   * recorded as that group would record it: that file serves group's
   * agents too, so adding group's own line would load the yaawn
   * instructions twice.
   */
  private recordOwnFile(group: FileLinkGroup, text: string): void {
    const serving = servingGroup(group);
    const served =
      serving !== undefined && text.includes(pointerOf(serving));
    this.results.push(ownFileResult(served ? serving : group, text));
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
      return readFile(resolved, 'utf8');
    }
    return stats.isFile() ? readFile(filePath, 'utf8') : undefined;
  }

  /** Records each entry link of an "entries" group with status. */
  private async recordGroup(
    group: LinkGroup,
    status: PlacementStatus,
    error?: unknown,
  ): Promise<void> {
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
    const type = group.entryIsDir ? 'dir' : 'file';
    for (const name of names) {
      const relative = `${group.path}/${name}`;
      await this.placeLink(
        relative,
        this.entryTarget(group, relative, name),
        type,
      );
    }
    if ((await this.stateOf(group.path)) !== 'realDir') {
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
    return relativeTarget(relative, `${pointerOf(group)}/${name}`);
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
    type: 'dir' | 'file',
  ): Promise<void> {
    try {
      const state = await this.stateOf(relative);
      if (state === 'missing') {
        await createLink(containEntry(this.root, relative), target, type);
        this.record(LINK_CREATED, relative, target);
      } else if (state === 'own') {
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
    type: 'dir' | 'file',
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
        target: '',
        manualCommand: `rm ${relative}`,
        error,
      });
    }
  }

  private record(
    status: PlacementStatus,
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
    if (!linksEntries(group) && state === 'own') {
      return [group.path];
    }
    return linksEntries(group) && state === 'realDir'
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
      return 'blocked';
    }
    const linkPath = containEntry(this.root, relative);
    const stats = await lstatIfExists(linkPath);
    if (stats === undefined) {
      return 'missing';
    }
    if (stats.isSymbolicLink()) {
      return (await this.isOwnLink(relative, linkPath)) ? 'own' : 'foreign';
    }
    return stats.isDirectory() ? 'realDir' : 'foreign';
  }

  /** Reports whether a folder between the project root and relative is a symlink. */
  private async hasSymlinkedParent(relative: string): Promise<boolean> {
    let current = this.root;
    for (const part of relative.split('/').slice(0, -1)) {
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
    return resolved === path.join(this.yaawnDir, ...pinned.split('/'));
  }

  /** Checks that the link's target, resolved without touching it, lies in .yaawn. */
  private async pointsIntoYaawn(linkPath: string): Promise<boolean> {
    const resolved = await resolveLinkTarget(linkPath);
    return resolved !== undefined && isWithin(this.yaawnDir, resolved);
  }

  /** Removes relativeDir and its parents while they are empty real folders, stopping at the project root. */
  private async pruneEmpty(relativeDir: string): Promise<void> {
    let current = relativeDir;
    while (current !== '.' && current !== '') {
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
  return target.split('/').join(path.sep);
}

/** Creates the link; missing parent folders are created as real folders. */
async function createLink(
  linkPath: string,
  target: string,
  type: 'dir' | 'file',
): Promise<void> {
  await mkdir(path.dirname(linkPath), { recursive: true, mode: DIR_MODE });
  await symlink(toNative(target), linkPath, type);
}
