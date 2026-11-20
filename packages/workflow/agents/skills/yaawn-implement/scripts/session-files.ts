import {
  type Stats,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { plansDir } from "../../../lib/yaawn-paths.js";
import { transcriptExtension, usageExtension } from "./agent.js";
import type { Stage } from "./stages.js";

// Where every per-target session file lives, and the safe way to read or
// write a file a --yolo session may have touched.

// Reports, progress logs, and summaries are small markdown files; anything
// a --yolo session left at their paths is read only up to this cap.
export const maxSessionFileBytes = 256 * 1024;

export const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;
export const llmPlanPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-llm-plan.md`;
export const implementSessionLabel = (chunk: number): string =>
  `overnight-session-${chunk}`;

export const implementTranscriptPath = (
  issue: number,
  chunk: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${implementSessionLabel(chunk)}${transcriptExtension(agent)}`;

export const summarizeTranscriptPath = (issue: number, agent: AgentName): string =>
  `${plansDir}/yaawn-${issue}-summarize-session${transcriptExtension(agent)}`;
export const reviewReportPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-review.md`;
export const reviewChunkReportPath = (issue: number, chunk: number): string =>
  `${plansDir}/yaawn-${issue}-review-${chunk}.md`;
export const reviewChunkReportName = (issue: number): RegExp =>
  new RegExp(`^yaawn-${issue}-review(-\\d+)?\\.md$`);
export const reviewSessionLabel = (chunk: number): string => `review-${chunk}`;

export const reviewTranscriptPath = (
  issue: number,
  chunk: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-review-session-${chunk}${transcriptExtension(agent)}`;

export type FixPass = "blocking" | "non-blocking";

export const otherFixPass: Record<FixPass, FixPass> = {
  blocking: "non-blocking",
  "non-blocking": "blocking",
};

export const fixSessionLabel = (pass: FixPass): string => `fix-session-${pass}`;

export const fixTranscriptPath = (
  issue: number,
  pass: FixPass,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${fixSessionLabel(pass)}${transcriptExtension(agent)}`;

export const verifyFixSessionLabel = (fix: number): string =>
  `verify-fix-${fix}`;

export const verifyFixTranscriptPath = (
  issue: number,
  fix: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${verifyFixSessionLabel(fix)}${transcriptExtension(agent)}`;

export const verifyFixVerdictPath = (issue: number, fix: number): string =>
  `${plansDir}/yaawn-${issue}-${verifyFixSessionLabel(fix)}-verdict.md`;

// The stage each session label above belongs to; a label of no stage
// matches none.
const sessionStages: [RegExp, Stage][] = [
  [/^overnight-session-\d+$/, "implement"],
  [/^summarize$/, "summarize"],
  [/^review-\d+$/, "review"],
  [/^fix-session-(blocking|non-blocking)$/, "fix"],
  [/^verify-fix-\d+$/, "verify"],
];

// A retried session is recorded as "<label> retry <n>" (see runSession).
const retrySuffix = / retry [1-9]\d*$/;

export function stageOfSession(label: string): Stage | undefined {
  const baseLabel = label.replace(retrySuffix, "");
  return sessionStages.find(([pattern]) => pattern.test(baseLabel))?.[1];
}

export const usageReportPath = (
  issue: number,
  session: string,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${session}-usage${usageExtension(agent)}`;

// Reads a file a --yolo session may have written (chunk report, merged
// report, progress log, summary). lstat first: a symlink is not a regular
// file. Then open with O_NOFOLLOW and cap the size on the opened descriptor,
// so a symlink swapped in between is never followed. ENOENT keeps its code,
// so callers can treat a missing file as "none".
export function readSessionFile(path: string, limitBytes: number): string {
  const stats: Stats = lstatSync(path);
  if (!stats.isFile()) throw new Error(`${path} is not a regular file`);
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    if (size > limitBytes) {
      throw new Error(`${path} is ${size} bytes (limit ${limitBytes})`);
    }
    return readFileSync(descriptor, "utf-8");
  } finally {
    closeSync(descriptor);
  }
}

// The stale file is removed first and "wx" refuses to create through anything
// that reappears at the path, so a report is always re-created by this run and
// never written through a symlink a session left behind.
export function writeReportFile(path: string, report: string): void {
  rmSync(path, { force: true });
  writeFileSync(path, report, { flag: "wx" });
}
