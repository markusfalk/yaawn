import { rmSync } from 'node:fs';
import {
  type RepairSnapshot,
  restoreRepairSnapshot,
  takeRepairSnapshot,
} from './repair-guard.js';
import { type TreeSnapshot, snapshotsMatch, treeSnapshot } from './review-diff.js';
import type { SessionHandle, SessionSpec } from './session-specs.js';
import { recordExitCode, runSession } from './sessions.js';

// The read-only contract of a review session (a review chunk, a repair
// review). The session runs --yolo over untrusted code, so the orchestrator
// — not the prompt — enforces that it leaves HEAD and the working tree
// untouched: a changed tree is put back and the session's report is
// dropped, a moved HEAD (or a tree the run could not restore) stops the
// stage fail closed. A non-zero exit alone is not a failure: the report
// decides.

// How the session ended: its report can be trusted, cannot be (why — the
// report is gone), or it left a change the run cannot undo.
export type ReadOnlySessionEnd =
  | { end: 'trusted' }
  | { end: 'untrusted'; reason: string }
  | { end: 'unrecoverable' };

// <reportPath> is the only file the session writes; <stageName> starts the
// session's tail lines.
export interface ReadOnlyReport {
  reportPath: string;
  stageName: string;
}

type TreeCheck = 'untouched' | 'restored' | 'unrecoverable';

const treeRestoredReason =
  'changed the working tree (it must be read-only); the run restored it';

// Why a report cannot be trusted although it may parse: its session broke
// the read-only contract or did not run to completion.
function untrustedSessionReason(
  tree: TreeCheck,
  code: number | null,
): string | null {
  if (tree === 'restored') return `the session ${treeRestoredReason}`;
  return code === null ? 'the session did not run to completion' : null;
}

// Puts back a working tree the session changed; "unrecoverable" for a
// moved HEAD or a tree the restore could not put back.
function checkTree(
  spec: SessionSpec,
  stageName: string,
  before: TreeSnapshot,
  snapshot: RepairSnapshot,
  tail: string[],
): TreeCheck {
  const after = treeSnapshot();
  if (snapshotsMatch(before, after)) return 'untouched';
  if (after.head !== before.head) {
    tail.push(
      `${stageName} failed: ${spec.label} changed HEAD (it must be read-only)`,
    );
    return 'unrecoverable';
  }
  restoreRepairSnapshot(snapshot);
  if (!snapshotsMatch(before, treeSnapshot())) {
    tail.push(
      `${stageName} failed: ${spec.label} changed the working tree (it must be read-only) and the run could not restore it`,
    );
    return 'unrecoverable';
  }
  tail.push(`${stageName}: ${spec.label} ${treeRestoredReason}`);
  return 'restored';
}

// The report is removed before the session, so an earlier session can
// never plant it, and again when the session cannot be trusted.
export async function runReadOnlySession(
  spec: SessionSpec,
  { reportPath, stageName }: ReadOnlyReport,
  tail: string[],
  handle: SessionHandle,
): Promise<ReadOnlySessionEnd> {
  rmSync(reportPath, { force: true });
  const before = treeSnapshot();
  const snapshot = takeRepairSnapshot();
  const code = await runSession(spec, tail, handle);
  recordExitCode(code, `${spec.label} session`, tail);
  const tree = checkTree(spec, stageName, before, snapshot, tail);
  if (tree === 'unrecoverable') return { end: 'unrecoverable' };
  const reason = untrustedSessionReason(tree, code);
  if (reason === null) return { end: 'trusted' };
  rmSync(reportPath, { force: true });
  return { end: 'untrusted', reason };
}
