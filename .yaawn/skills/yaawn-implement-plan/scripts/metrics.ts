import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import type { AgentName } from "./agent.js";
import type { PeakContext } from "./peak.js";
import type { LaneOutcomeState, StageLabel } from "./stages.js";
import { plansDir } from "./targets.js";
import {
  type NamedSessionUsage,
  type SessionUsage,
  type TokenCount,
  type Usage,
} from "./usage.js";

// Long-term storage for run outcomes and token usage. The working files under
// .yaawn/plans/ may be deleted at any time, so every run and step record is
// appended to the issue's own JSONL log in its worktree, which is meant to be
// committed: token usage and failures can then be observed over time. Read
// the logs with `yaawn metrics` or any tool, e.g. jq.

export const metricsDir = ".yaawn/metrics";
// The shared log of earlier versions: still read by `yaawn metrics`, never
// written any more.
export const metricsLogPath = `${metricsDir}/yaawn-runs.jsonl`;
export const issueMetricsDir = `${metricsDir}/runs`;

// One log per issue, written in the issue's own worktree and committed on its
// branch, so parallel branches never conflict over one shared log.
export const issueMetricsLogPath = (issue: number): string =>
  `${issueMetricsDir}/yaawn-${issue}.jsonl`;

// The lane writes this into its worktree's plans dir; the parent run appends
// the record to the issue's metrics log in that worktree.
export const laneMetricsPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-metrics.json`;

export type RunMetricState = Exclude<LaneOutcomeState, "started">;

// The plan workflow step a log line belongs to. Lines written before steps
// existed have no step and are implement runs.
export const runSteps = ["prepare", "create", "save", "implement", "verify"] as const;
export type RunStep = (typeof runSteps)[number];

// One session as logged: its token totals plus its peak context. A null
// peakContext means "not recorded"; log lines written before peaks existed
// have no peakContext key at all. durationMs is the session's wall-clock
// time; it is absent when not recorded, as on lines written before it existed.
export interface LaneSession extends NamedSessionUsage {
  peakContext: PeakContext | null;
  durationMs?: number;
}

// What the lane writes into its own metrics file.
export interface LaneMetric {
  issue: number;
  state: RunMetricState;
  agent: AgentName;
  sessions: LaneSession[];
}

// One line of the metrics log: one lane of one run, at the moment it ended.
export interface RunMetric {
  timestamp: string;
  // Absent for a step that ended without an issue, e.g. a prepare that
  // stopped without saving one.
  issue?: number;
  step?: RunStep;
  state: RunMetricState;
  // Only for stopped lanes: the stage the lane was stopped in.
  stage?: StageLabel;
  agent: AgentName;
  debug: boolean;
  prototype: boolean;
  worktree: string;
  branch: string;
  // The lane's wall-clock time from start to end, whatever its state.
  durationMs?: number;
  sessions: LaneSession[];
}

// One line of a prepare, create, save, or verify step: no worktree, branch,
// debug, or prototype, since the step runs in the developer's own session.
export interface StepMetric {
  timestamp: string;
  issue?: number;
  step: Exclude<RunStep, "implement">;
  state: "done";
  agent: AgentName | "unknown";
  durationMs?: number;
  sessions: LaneSession[];
}

// The lane's sessions ran with all tools allowed, so its metrics file is
// untrusted: never follow a symlink, never read unbounded, never accept a
// file that did not parse and validate.
const maxLaneMetricBytes = 1024 * 1024;
const sessionLabelPattern = /^[A-Za-z0-9._-]{1,100}$/;

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, label: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`metrics field ${label} is not an object`);
  }
  return value as Fields;
}

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`metrics field ${label} is not a non-negative number`);
  }
  return value;
}

function tokenCountOf(value: unknown, label: string): TokenCount {
  const fields = fieldsOf(value, label);
  return {
    inputTokens: nonNegative(fields.inputTokens, `${label}.inputTokens`),
    cachedTokens: nonNegative(fields.cachedTokens, `${label}.cachedTokens`),
    outputTokens: nonNegative(fields.outputTokens, `${label}.outputTokens`),
  };
}

function usageOf(value: unknown, label: string): Usage {
  const fields = fieldsOf(value, label);
  if ("allAgents" in fields) {
    return { allAgents: tokenCountOf(fields.allAgents, `${label}.allAgents`) };
  }
  return {
    mainAgent: tokenCountOf(fields.mainAgent, `${label}.mainAgent`),
    subagents: tokenCountOf(fields.subagents, `${label}.subagents`),
  };
}

const peakKinds: readonly PeakContext["kind"][] = ["peak", "lastTurn"];

// A malformed or missing peak only loses the peak, never the session's usage.
function peakContextOf(value: unknown): PeakContext | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { tokens, kind } = value as Fields;
  if (typeof tokens !== "number" || !Number.isSafeInteger(tokens) || tokens < 0) {
    return null;
  }
  const knownKind = peakKinds.find((peakKind) => peakKind === kind);
  return knownKind === undefined ? null : { tokens, kind: knownKind };
}

// A malformed duration is dropped, never trusted, and never loses the session.
function durationOf(value: unknown): { durationMs?: number } {
  const valid = typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  return valid ? { durationMs: value } : {};
}

function sessionOf(value: unknown, label: string): LaneSession {
  const fields = fieldsOf(value, label);
  if (typeof fields.session !== "string" || !sessionLabelPattern.test(fields.session)) {
    throw new Error(`metrics field ${label}.session is not a session label`);
  }
  const usage: SessionUsage =
    fields.usage === null ? null : usageOf(fields.usage, `${label}.usage`);
  return {
    session: fields.session,
    usage,
    peakContext: peakContextOf(fields.peakContext),
    ...durationOf(fields.durationMs),
  };
}

// The lane's own metrics file, written at its end into its worktree: the
// sessions that ran, under the names they ran as. Throws on anything else.
export function parseLaneSessions(value: unknown, issue: number): LaneSession[] {
  const fields = fieldsOf(value, "lane metric");
  if (fields.issue !== issue) {
    throw new Error(`lane metric names #${String(fields.issue)}, expected #${issue}`);
  }
  if (!Array.isArray(fields.sessions)) {
    throw new Error("lane metric field sessions is not an array");
  }
  return fields.sessions.map((session, index) =>
    sessionOf(session, `sessions[${index}]`),
  );
}

// Appends one line. O_NOFOLLOW: never append through a symlink planted at
// the log path; the whole line goes out in one write.
export function appendRunMetric(
  record: RunMetric | StepMetric,
  logPath: string = metricsLogPath,
): void {
  mkdirSync(path.dirname(logPath), { recursive: true });
  const descriptor = openSync(
    logPath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${JSON.stringify(record)}\n`);
  } finally {
    closeSync(descriptor);
  }
}

// Creates `relativeDir` below `root` one folder at a time and refuses any
// folder that is a symlink or no directory: agent sessions with all tools
// allowed write in the worktree, so a planted link must never redirect a
// write out of it.
export function realDirBelow(root: string, relativeDir: string): string {
  let dir = root;
  for (const segment of relativeDir.split("/")) {
    dir = path.join(dir, segment);
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory()) {
      throw new Error(`${dir} is not a real directory`);
    }
  }
  return dir;
}

// Appends the record to the issue's own log in its worktree.
export function appendIssueRunMetric(
  worktree: string,
  issue: number,
  record: RunMetric | StepMetric,
): string {
  realDirBelow(worktree, issueMetricsDir);
  const logPath = path.join(worktree, issueMetricsLogPath(issue));
  appendRunMetric(record, logPath);
  return logPath;
}

// Replaces the lane's metrics file with one JSON line, after every session
// and at the lane's end. O_NOFOLLOW: never write through a planted symlink.
export function writeLaneMetric(file: string, record: LaneMetric): void {
  const descriptor = openSync(
    file,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${JSON.stringify(record)}\n`);
  } finally {
    closeSync(descriptor);
  }
}

function readBoundedJson(file: string, maxBytes: number): unknown {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new Error(`${file} is not a regular file`);
    if (stats.size > maxBytes) {
      throw new Error(`${file} is ${stats.size} bytes (limit ${maxBytes})`);
    }
    return JSON.parse(readFileSync(descriptor, "utf-8"));
  } finally {
    closeSync(descriptor);
  }
}

// Reads the lane's metrics file from its worktree. Anything unreadable or
// malformed yields no sessions, never a failure: the log records the run
// either way.
export function readLaneSessions(
  file: string,
  issue: number,
): LaneSession[] {
  try {
    return parseLaneSessions(readBoundedJson(file, maxLaneMetricBytes), issue);
  } catch {
    return [];
  }
}

