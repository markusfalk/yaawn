import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { isInstalledPayloadPath } from '../../../lib/yaawn-paths.js';
import {
  installedChangedSince,
  installedPayloadSnapshot,
  pathsKeptFrom,
  type InstalledPayloadSnapshot,
} from './repair-guard.js';
import type { SessionHandle } from './session-specs.js';

// Detection of installed yaawn files a writing session changed despite its
// rule block: each changed path on the installed payload list is recorded
// with the stage that changed it, for the result. Detection only — nothing
// is reverted, and a failed snapshot skips the check for that session with
// a note; it never fails the lane.

export type InstalledCheck =
  | { kind: 'changed'; file: string; stage: string }
  | { kind: 'unchecked'; stage: string; reason: string };

// The changed paths on the installed payload list, each naming <stage>.
export const installedChanges = (
  changed: readonly string[],
  stage: string,
): InstalledCheck[] =>
  changed
    .filter(isInstalledPayloadPath)
    .map((file) => ({ kind: 'changed' as const, file, stage }));

const unchecked = (stage: string, error: unknown): InstalledCheck[] => [
  { kind: 'unchecked', stage, reason: errorMessage(error) },
];

// A conflict session told to keep main's version of an installed yaawn file
// did as told where the file now equals <revision>'s: only the rest counts.
export function conflictInstalledChanges(
  changed: readonly string[],
  stage: string,
  revision: string,
): InstalledCheck[] {
  const listed = changed.filter(isInstalledPayloadPath);
  try {
    const kept = new Set(pathsKeptFrom(listed, revision));
    return installedChanges(
      listed.filter((file) => !kept.has(file)),
      stage,
    );
  } catch (error) {
    return unchecked(stage, error);
  }
}

// The before/after check of a writing session, guarded or not: a snapshot
// of the installed payload alone, so ignored installed files count too —
// the repair guard's snapshot leaves them out.
export class InstalledPayloadWatch {
  private constructor(
    private readonly stage: string,
    private readonly snapshot: InstalledPayloadSnapshot | null,
    private readonly failure: unknown,
  ) {}

  static start(stage: string): InstalledPayloadWatch {
    try {
      return new InstalledPayloadWatch(stage, installedPayloadSnapshot(), null);
    } catch (error) {
      return new InstalledPayloadWatch(stage, null, error);
    }
  }

  finish(): InstalledCheck[] {
    return this.checked((changed) => installedChanges(changed, this.stage));
  }

  // For a conflict session told to keep <revision>'s version.
  finishConflict(revision: string): InstalledCheck[] {
    return this.checked((changed) =>
      conflictInstalledChanges(changed, this.stage, revision),
    );
  }

  // One note for the session when either snapshot failed.
  private checked(
    check: (changed: string[]) => InstalledCheck[],
  ): InstalledCheck[] {
    if (this.snapshot === null) return unchecked(this.stage, this.failure);
    try {
      return check(installedChangedSince(this.snapshot));
    } catch (error) {
      return unchecked(this.stage, error);
    }
  }
}

export function recordInstalledChecks(
  handle: SessionHandle,
  target: Issue,
  checks: readonly InstalledCheck[],
): void {
  if (checks.length === 0) return;
  const recorded = handle.installedChanges.get(target.number) ?? [];
  handle.installedChanges.set(target.number, [...recorded, ...checks]);
}
