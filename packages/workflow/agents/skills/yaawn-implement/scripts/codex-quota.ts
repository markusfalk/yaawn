import {
  type CodexRollout,
  codexHome,
  codexRolloutsIn,
  newestCodexDayFolders,
} from './codex-rollout.js';
import { forEachSafeLine } from './peak.js';

// Codex exposes its quota only as rate-limit snapshots on the token_count
// events of its session rollouts: per window (primary, e.g. 5h; secondary,
// e.g. weekly) the percent used and when it resets. Before a launch the
// newest snapshot warns when a window is close to its cap. Advisory only:
// a rollout that cannot be read gives no warning, never a failure, and a
// warning quotes only validated numbers, never rollout content.

type Fields = Record<string, unknown>;

interface QuotaWindow {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAtMs: number | null;
}

interface QuotaSnapshot {
  takenAtMs: number | null;
  windows: QuotaWindow[];
}

export const quotaWarningPercent = 80;
const rateLimitsMarker = '"rate_limits"';
const newestRolloutCount = 5;
const minutesPerWeek = 7 * 24 * 60;

function fieldsOf(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

const finiteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const positiveNumber = (value: unknown): number | null => {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : null;
};

// Newer builds state resets_at (epoch seconds), older ones resets_in_seconds
// counted from the event.
function resetsAtMs(window: Fields, takenAtMs: number | null): number | null {
  const resetsAt = positiveNumber(window.resets_at);
  if (resetsAt !== null) return resetsAt * 1000;
  const resetsIn = finiteNumber(window.resets_in_seconds);
  return resetsIn !== null && resetsIn >= 0 && takenAtMs !== null
    ? takenAtMs + resetsIn * 1000
    : null;
}

function quotaWindowOf(value: unknown, takenAtMs: number | null): QuotaWindow | null {
  const window = fieldsOf(value);
  const usedPercent = finiteNumber(window?.used_percent);
  if (window === null || usedPercent === null || usedPercent < 0) return null;
  return {
    usedPercent,
    windowMinutes: positiveNumber(window.window_minutes),
    resetsAtMs: resetsAtMs(window, takenAtMs),
  };
}

function snapshotOf(line: string): QuotaSnapshot | null {
  let event: Fields | null;
  try {
    event = fieldsOf(JSON.parse(line));
  } catch {
    return null;
  }
  const payload = fieldsOf(event?.payload);
  const rateLimits = fieldsOf(payload?.rate_limits);
  if (payload?.type !== 'token_count' || rateLimits === null) return null;
  const takenAt = typeof event?.timestamp === 'string' ? Date.parse(event.timestamp) : NaN;
  const takenAtMs = Number.isNaN(takenAt) ? null : takenAt;
  const windows = [rateLimits.primary, rateLimits.secondary]
    .map((window) => quotaWindowOf(window, takenAtMs))
    .filter((window): window is QuotaWindow => window !== null);
  return { takenAtMs, windows };
}

function lastSnapshotIn(rollout: CodexRollout): QuotaSnapshot | null {
  let last: QuotaSnapshot | null = null;
  try {
    forEachSafeLine(rollout.rolloutPath, (line) => {
      if (!line.includes(rateLimitsMarker)) return;
      last = snapshotOf(line) ?? last;
    });
  } catch {
    return null;
  }
  return last;
}

function newestRollouts(home: string): CodexRollout[] {
  try {
    return newestCodexDayFolders(home)
      .flatMap(codexRolloutsIn)
      .sort((first, second) => second.mtimeMs - first.mtimeMs)
      .slice(0, newestRolloutCount);
  } catch {
    return [];
  }
}

function newestSnapshot(home: string): QuotaSnapshot | null {
  for (const rollout of newestRollouts(home)) {
    const snapshot = lastSnapshotIn(rollout);
    if (snapshot !== null) return snapshot;
  }
  return null;
}

// Without a stated reset the window has surely reset once it has passed
// since the snapshot; with neither nothing is known, so nothing is warned.
function effectiveResetMs(window: QuotaWindow, takenAtMs: number | null): number | null {
  if (window.resetsAtMs !== null) return window.resetsAtMs;
  if (window.windowMinutes === null || takenAtMs === null) return null;
  return takenAtMs + window.windowMinutes * 60_000;
}

function windowLabel(minutes: number | null): string {
  if (minutes === null) return 'a';
  if (minutes === minutesPerWeek) return 'the weekly';
  if (minutes % (24 * 60) === 0) return `the ${minutes / (24 * 60)}d`;
  if (minutes % 60 === 0) return `the ${minutes / 60}h`;
  return `the ${minutes}min`;
}

const shownTime = (atMs: number): string =>
  new Date(atMs).toISOString().replace(/\.\d{3}Z$/, 'Z');

function warningFor(window: QuotaWindow, resetMs: number): string {
  const used = Math.min(100, Math.round(window.usedPercent));
  return `codex quota: ${used}% of ${windowLabel(window.windowMinutes)} limit used (resets ${shownTime(resetMs)}) — the run may hit the cap mid-run`;
}

// One warning per quota window of the newest snapshot that has not reset yet
// and is used at least quotaWarningPercent; none when Codex left no snapshot.
export function codexQuotaWarnings(
  home: string = codexHome(),
  now: Date = new Date(),
): string[] {
  const snapshot = newestSnapshot(home);
  if (snapshot === null) return [];
  return snapshot.windows.flatMap((window) => {
    const resetMs = effectiveResetMs(window, snapshot.takenAtMs);
    if (resetMs === null || resetMs <= now.getTime()) return [];
    return window.usedPercent >= quotaWarningPercent ? [warningFor(window, resetMs)] : [];
  });
}
