import { expect } from "vitest";
import type { Prompts, SelectChoice } from "../wizard/index.js";
import { acceptingPrompts } from "./run.test-harness.js";

// Shared by the metrics tests: run log lines, report readers and a scripted
// issue picker.

/** Answers the metrics issue picker with its last option, Quit. */
export const quittingPicker: Prompts = {
  ...acceptingPrompts,
  select: async <Value>(config: { choices: readonly SelectChoice<Value>[] }) => {
    const quit = config.choices.at(-1);
    if (quit === undefined) {
      throw new Error("select without choices");
    }
    return quit.value;
  },
};

export const METRICS_LOG = ".yaawn/metrics/runs/yaawn-1.jsonl";

/** One logged implement run with the given sessions. */
export function runLine(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({
    timestamp: "2026-11-06T08:12:44.123Z",
    issue: 106,
    step: "implement",
    state: "done",
    agent: "copilot",
    worktree: "/path/yaawn-106-slug",
    branch: "yaawn/106-slug",
    sessions: [],
    ...fields,
  });
}

/** A done run of the given issue with one session of valid token usage. */
export function usageRunLine(issue: number, fields: Readonly<Record<string, unknown>> = {}): string {
  return runLine({
    issue,
    sessions: [
      {
        session: "overnight-session-1",
        usage: { allAgents: { inputTokens: 2000, cachedTokens: 500, outputTokens: 100 } },
        peakContext: null,
      },
    ],
    ...fields,
  });
}

/** A logged session with the given label and token usage for all agents together. */
export function usageSession(
  label: string,
  inputTokens: number,
  cachedTokens = 0,
  outputTokens = 0,
): Readonly<Record<string, unknown>> {
  return {
    session: label,
    usage: { allAgents: { inputTokens, cachedTokens, outputTokens } },
  };
}

/** The lines of the report from the heading that starts with title up to the next blank line. */
export function reportSection(stdout: string, title: string): readonly string[] {
  const lines = stdout.split("\n");
  const start = lines.findIndex((line) => line.startsWith(title));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((line, index) => index > start && line === "");
  return lines.slice(start, end === -1 ? undefined : end);
}

/** The lines of the limit check that list a session: after its header, up to the next blank line. */
export function limitCheckLines(stdout: string): readonly string[] {
  const lines = stdout.split("\n");
  const title = lines.findIndex((line) => line.startsWith("Peak context vs. limit"));
  expect(lines[title + 3]).toBe("");
  const end = lines.findIndex((line, index) => index > title + 3 && line === "");
  return lines.slice(title + 4, end === -1 ? undefined : end);
}

/** The only line of stdout that contains text. */
export function lineWith(stdout: string, text: string): string {
  const lines = stdout.split("\n").filter((line) => line.includes(text));
  expect(lines).toHaveLength(1);
  return lines[0] ?? "";
}

/** The limit mark and the gap after it in front of every issue option's name. */
export const LIMIT_MARK_WIDTH = 2;

/** One question the issue picker asked: its message, its option names and the name of the option the cursor started on. */
export interface PickerCall {
  readonly message: string;
  readonly names: readonly string[];
  /** Each option's styled name, its plain name where it has none. */
  readonly styled: readonly string[];
  readonly cursor: string | undefined;
  readonly maxItems: number | undefined;
}

/**
 * A picker that answers each question with the option whose name is, or starts with after its limit mark, the next
 * name in answers followed by two spaces, and records what it was asked.
 */
export function scriptedPicker(answers: readonly string[], calls: PickerCall[]): Prompts {
  const remaining = [...answers];
  return {
    ...acceptingPrompts,
    select: async <Value>(config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
      maxItems?: number;
    }) => {
      calls.push({
        message: config.message,
        names: config.choices.map((choice) => choice.name),
        styled: config.choices.map((choice) => choice.styled ?? choice.name),
        cursor: config.choices.find((choice) => choice.value === config.default)?.name,
        maxItems: config.maxItems,
      });
      const answer = remaining.shift();
      const choice = config.choices.find(
        (option) => option.name === answer || option.name.slice(LIMIT_MARK_WIDTH).startsWith(`${String(answer)}  `),
      );
      if (choice === undefined) {
        throw new Error(`unexpected picker question, answer ${String(answer)}`);
      }
      return choice.value;
    },
  };
}

/** The local date and time of an ISO timestamp as YYYY-MM-DD HH:MM. */
export function localMinute(timestamp: string): string {
  const date = new Date(timestamp);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
