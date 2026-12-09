import { rmSync } from 'node:fs';
import { filesToChange } from './groups.js';
import {
  InstalledPayloadWatch,
  recordInstalledChecks,
} from './installed-changes.js';
import { checkRepair, takeRepairSnapshot } from './repair-guard.js';
import { recordOutOfIssue, recordYaawnDefects } from './run-result.js';
import {
  type RepairVerdict,
  maxSessionFileBytes,
  outsideCauseText,
  readRepairVerdict,
  readSessionFile,
  repairVerdictPath,
  writeReportFile,
} from './session-files.js';
import type { SessionHandle, SessionSpec } from './session-specs.js';
import { recordExitCode, runSession } from './sessions.js';
import type { Stage } from './stages.js';

// A repair session of the implement or fix stage, run under the repair
// guard, and what its verdict means for the stage.

export interface GuardedRepair {
  spec: SessionSpec;
  stage: Stage;
  repair: number;
  // Files under .yaawn/plans the session may rewrite (the progress log, the
  // review report): the guard leaves that directory alone, so they are put
  // back when it undoes the session — a step it checked would otherwise
  // stay checked over code that is gone.
  plansFiles: string[];
}

export type GuardedRepairResult =
  | { undone: true; violations: string[] }
  | { undone: false; verdict: RepairVerdict };

// Null: the file did not exist.
export function readSavedFile(path: string): string | null {
  try {
    return readSessionFile(path, maxSessionFileBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function putBack(path: string, content: string | null): void {
  if (content === null) rmSync(path, { force: true });
  else writeReportFile(path, content);
}

// The stale verdict goes first, so an earlier session can never plant it.
export async function runGuardedRepair(
  { spec, stage, repair, plansFiles }: GuardedRepair,
  tail: string[],
  handle: SessionHandle,
): Promise<GuardedRepairResult> {
  const { number } = spec.target;
  const verdictPath = repairVerdictPath(number, stage, repair);
  rmSync(verdictPath, { force: true });
  const saved = plansFiles.map((path) => ({
    path,
    content: readSavedFile(path),
  }));
  const snapshot = takeRepairSnapshot();
  const watch = InstalledPayloadWatch.start(stage);
  const code = await runSession(spec, tail, handle);
  recordExitCode(code, `${spec.label} session`, tail);
  const guard = checkRepair(snapshot, {
    issue: number,
    stage,
    repair,
    allowedFiles: filesToChange(spec.target).files,
  });
  // After an undo too: the guard leaves ignored installed files as they are.
  recordInstalledChecks(handle, spec.target, watch.finish());
  if (!guard.undone) {
    const verdict = readRepairVerdict(verdictPath);
    recordOutOfIssue(handle, spec.target, {
      changed: guard.changed,
      outOfIssue: verdict.outOfIssue,
    });
    recordYaawnDefects(handle, spec.target, verdict.yaawnDefects);
    return { undone: false, verdict };
  }
  saved.forEach(({ path, content }) => putBack(path, content));
  tail.push(`${spec.label} was undone: it ${guard.violations.join('; ')}`);
  return { undone: true, violations: guard.violations };
}

// Why a verdict ends the stage: "blocked" says <subject> cannot pass, an
// outside verdict names a cause beyond the project. Null lets the loop try
// again: "repaired" and a missing or invalid verdict alike, since progress
// decides.
export type VerdictStop = 'blocked' | 'outside';

export function stopOnVerdict(
  verdict: RepairVerdict,
  stage: Stage,
  subject: string,
  tail: string[],
): VerdictStop | null {
  if (verdict.status === 'blocked') {
    tail.push(
      `${stage} failed: ${subject} cannot pass — rework the plan: ${verdict.reason}`,
    );
    return 'blocked';
  }
  if (verdict.status !== 'outside') return null;
  tail.push(
    `${stage} failed: the repair of ${subject} found a cause outside the project: ${outsideCauseText(verdict)}`,
  );
  return 'outside';
}
