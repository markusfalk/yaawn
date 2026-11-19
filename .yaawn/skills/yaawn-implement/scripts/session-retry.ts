import type { AgentName } from "../../../lib/yaawn-agents.js";

// How a failed codex session ends: retried after a recoverable failure, or
// stopped for good when its sign-in expired. The other agents' sessions run
// once, exactly as before.

export type SessionFailure =
  | { readonly kind: "auth-expired" }
  | { readonly kind: "recoverable"; readonly resetAt: number | null };

export const maxRetries = 3;
const baseBackoffMs = 60_000;
// A Codex usage window is 5 hours: a reset further away outlasts the night.
export const maxResetWaitMs = 5 * 60 * 60_000;
const resetMarginMs = 30_000;
// Bounds the regex work on a long line of tool output.
const maxLineLength = 500;

const authExpiredPattern =
  /refresh token|sign in again|log ?in again|re-?authenticat|401 unauthorized|not (?:logged|signed) in|(?:access|auth) token[^\n]{0,80}(?:expired|invalid|revoked)/i;
const recoverablePattern =
  /usage limit|rate.?limit|too many requests|exceeded retry limit|stream disconnected|internal server error|service unavailable|bad gateway|overloaded/i;
const resetPattern = /(?:try again|resets?)\s+(in|at)\s+([^\n]+)/i;
const dayMs = 24 * 60 * 60_000;
const durationUnits: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 60 * 60_000,
  d: dayMs,
};

function resetIn(text: string): number | null {
  const parts = [...text.matchAll(/(\d+)\s*(sec|second|min|minute|hr|hour|day)s?\b/gi)];
  if (parts.length === 0) return null;
  return parts.reduce(
    (total, [, amount, unit]) =>
      total + Number(amount) * (durationUnits[(unit ?? "").charAt(0).toLowerCase()] ?? 0),
    0,
  );
}

// "3:45 PM" means the next such time; a date ("Nov 14th, 2026 3:45 PM")
// is read as written.
function resetAt(text: string, now: number): number | null {
  const plain = text.replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1").replace(/\.\s*$/, "").trim();
  const timeOnly = /^(\d{1,2}):(\d{2})\s*([ap]m)?$/i.exec(plain);
  if (timeOnly) {
    const [, hours = "0", minutes = "0", meridiem] = timeOnly;
    const at = new Date(now);
    const hour = Number(hours) % (meridiem ? 12 : 24);
    at.setHours(meridiem?.toLowerCase() === "pm" ? hour + 12 : hour, Number(minutes), 0, 0);
    return at.getTime() <= now ? at.getTime() + dayMs : at.getTime();
  }
  const parsed = Date.parse(plain);
  return Number.isNaN(parsed) ? null : parsed;
}

function statedResetAt(lines: string[], now: number): number | null {
  for (const line of [...lines].reverse()) {
    const match = resetPattern.exec(line);
    if (!match) continue;
    const [, kind, text = ""] = match;
    if (kind?.toLowerCase() === "at") return resetAt(text, now);
    const wait = resetIn(text);
    return wait === null ? null : now + wait;
  }
  return null;
}

// Only a codex session that exited non-zero counts, and only its error
// output: its stdout is the agent's own answer, which may quote any of it.
export function classifyFailure(
  agent: AgentName,
  code: number | null,
  errorLines: string[],
  now: number,
): SessionFailure | null {
  if (agent !== "codex" || code === 0 || code === null) return null;
  const lines = errorLines.map((line) => line.slice(0, maxLineLength));
  if (lines.some((line) => authExpiredPattern.test(line))) {
    return { kind: "auth-expired" };
  }
  if (!lines.some((line) => recoverablePattern.test(line))) return null;
  return { kind: "recoverable", resetAt: statedResetAt(lines, now) };
}

// Exponential backoff, or until the stated reset; null when the reset is
// too far away to wait for.
export function retryDelayMs(
  resetAt: number | null,
  retry: number,
  now: number,
): number | null {
  if (resetAt === null) return baseBackoffMs * 2 ** (retry - 1);
  const wait = Math.max(resetAt - now, 0) + resetMarginMs;
  return wait > maxResetWaitMs ? null : wait;
}

export const reauthNeededLine =
  "codex authentication expired — re-authentication needed: run `codex login` on this machine, then relaunch the run";
