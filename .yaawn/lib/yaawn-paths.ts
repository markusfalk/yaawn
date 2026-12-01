// Project-relative paths every yaawn skill script agrees on.

export const plansDir = '.yaawn/plans';

export const settingsPath = '.yaawn/yaawn-settings.json';

export const progressPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-progress.md`;

// The yaawn payload the installer copies into .yaawn/, as git pathspecs. It
// is vendored from the package, which is the only source reviewed: no review
// looks at the installed copy. The rest of .yaawn/ is the team's own.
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
] as const;

// Appended after `--` and a path, these leave the installed payload out.
export const outsideInstalledPayload = installedPayloadPaths.map(
  (pathspec) => `:!${pathspec}`,
);
