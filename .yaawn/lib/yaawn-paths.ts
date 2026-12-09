// Project-relative paths every yaawn skill script agrees on.

export const plansDir = '.yaawn/plans';

export const settingsPath = '.yaawn/yaawn-settings.json';

export const progressPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-progress.md`;

// Every path yaawn's install writes and the next update overwrites, as git
// pathspecs: the payload the installer copies into .yaawn/ and .github/, and
// the links the linker creates for each agent. No review looks at them, and
// no overnight session may change them. The rest of .yaawn/ is the team's
// own; so is AGENTS.md, which the linker only links where none exists.
export const installedPayloadPaths = [
  '.yaawn/skills/yaawn-*',
  '.yaawn/lib/yaawn-*',
  '.yaawn/instructions/yaawn-*',
  '.yaawn/output-styles/yaawn-*',
  '.yaawn/personas/yaawn-*',
  '.yaawn/yaawn-adr.md',
  '.yaawn/yaawn-glossary.md',
  '.yaawn/yaawn-grilling.md',
  '.yaawn/yaawn-issue-writing.md',
  '.yaawn/yaawn-worktrees.md',
  '.yaawn/.gitignore',
  '.github/ISSUE_TEMPLATE/yaawn-*',
  '.claude/rules/yaawn',
  '.claude/skills/yaawn-*',
  '.claude/output-styles/yaawn-*',
  '.vibe/skills',
  '.agents/skills/yaawn-*',
] as const;

// Appended after `--` and a path, these leave the installed payload out.
export const outsideInstalledPayload = installedPayloadPaths.map(
  (pathspec) => `:!${pathspec}`,
);

// Git's default pathspec semantics: `*` matches any run of characters, `/`
// included, and a pathspec also matches everything below it as a folder.
const pathspecPattern = (pathspec: string): string =>
  pathspec
    .split('*')
    .map((literal) => literal.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');

const installedPayloadPattern = new RegExp(
  `^(?:${installedPayloadPaths.map(pathspecPattern).join('|')})(?:/.*)?$`,
  's',
);

// Tells whether a repo-relative, slash-separated path is installed by yaawn.
export const isInstalledPayloadPath = (path: string): boolean =>
  installedPayloadPattern.test(path);
