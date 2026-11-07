import { rmSync } from "node:fs";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { progressPath } from "../../../lib/yaawn-paths.js";
import { hasUncheckedBlockingFix } from "./progress-log.js";
import {
  type ReviewChunk,
  changedFiles,
  packDiffChunks,
  snapshotsMatch,
  toReviewChunks,
  treeSnapshot,
} from "./review-diff.js";
import {
  type ReviewCounts,
  emptyReviewReport,
  mergeReviewReports,
  readChunkReport,
  removeStaleReviewReports,
  reviewCounts,
  writeReviewReport,
} from "./review-report.js";
import { type FixPass, reviewChunkReportPath } from "./session-files.js";
import {
  type SessionHandle,
  fixSession,
  reviewSession,
} from "./session-specs.js";
import { recordExitCode, runSession } from "./sessions.js";

// The review and fix stages of a target.

// The review runs --yolo over untrusted code, so the orchestrator — not the
// prompt — enforces per chunk that it leaves HEAD and the working tree
// untouched. The chunk's report is removed first, so an earlier chunk can
// never plant it. As with the implement session, a non-zero exit alone is
// not a failure: the report decides.
async function reviewChunk(
  target: Issue,
  chunk: ReviewChunk,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  const label = `review chunk ${chunk.index} of ${chunk.count}`;
  rmSync(reviewChunkReportPath(target.number, chunk.index), { force: true });
  const before = treeSnapshot();
  const code = await runSession(
    reviewSession(target, handle.agent, chunk),
    tail,
    handle,
  );
  recordExitCode(code, `${label} session`, tail);
  if (!snapshotsMatch(before, treeSnapshot())) {
    tail.push(
      `review failed: ${label} changed HEAD or the working tree (it must be read-only)`,
    );
    return false;
  }
  if (code === null) {
    tail.push(`review failed: ${label} did not run to completion`);
    return false;
  }
  return true;
}

async function reviewChunks(
  target: Issue,
  chunks: ReviewChunk[],
  tail: string[],
  handle: SessionHandle,
): Promise<string | null> {
  for (const chunk of chunks) {
    if (!(await reviewChunk(target, chunk, tail, handle))) return null;
  }
  return mergeReviewReports(
    target.number,
    chunks.map((chunk) =>
      readChunkReport(reviewChunkReportPath(target.number, chunk.index)),
    ),
  );
}

// Every error path fails the target (returns null). With no changes outside
// the plans directory, the empty report is written without a session.
export async function reviewTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<ReviewCounts | null> {
  try {
    removeStaleReviewReports(target.number);
    const chunks = toReviewChunks(packDiffChunks(changedFiles()));
    const report =
      chunks.length === 0
        ? emptyReviewReport(target.number)
        : await reviewChunks(target, chunks, tail, handle);
    if (report === null) return null;
    writeReviewReport(target.number, report);
    const counts = reviewCounts(report);
    tail.push(
      `review: ${counts.blocking} blocking, ${counts.findings} total finding(s) in ${chunks.length} chunk(s)`,
    );
    return counts;
  } catch (error) {
    tail.push(`review failed: ${errorMessage(error)}`);
    return null;
  }
}

async function runFixPass(
  target: Issue,
  pass: FixPass,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  const code = await runSession(
    fixSession(target, handle.agent, pass),
    tail,
    handle,
  );
  recordExitCode(code, `${pass} fix session`, tail);
}

// Blocking pass first, in a session of its own, so its fixes land even if
// the non-blocking session is interrupted. A pass with no findings is
// skipped. The non-blocking pass never starts while a blocking fix-step is
// still open: the target then fails closed on its unchecked steps.
export async function fixTarget(
  target: Issue,
  counts: ReviewCounts,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  if (counts.blocking > 0) {
    await runFixPass(target, "blocking", tail, handle);
  }
  if (counts.findings === counts.blocking) return;
  if (hasUncheckedBlockingFix(target.number)) {
    tail.push(
      `fix failed: blocking fix-steps remain unchecked in ${progressPath(target.number)}; non-blocking pass skipped`,
    );
    return;
  }
  await runFixPass(target, "non-blocking", tail, handle);
}
