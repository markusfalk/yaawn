import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import {
  type CauseCheckOptions,
  type ClassifiedCause,
  type SessionOutput,
  classifyCommandFailure,
  classifyGhFailure,
  classifySession,
  freeDiskBytes,
  isOutsideCause,
  minFreeDiskBytes,
  missingToolName,
  type OutsideCause,
  outsideCauseId,
  outsideCauseLine,
  parseResetTime,
  toolDeclaration,
} from "./session-retry.js";

// Fixtures: verbatim messages read from the installed CLI bundles and
// binaries (strings + context search), collected 2026-11-26. Placeholders in
// templates are filled with plausible values. `·` is U+00B7, `’` is U+2019,
// `—` is U+2014 — kept exact.

// claude — 2.1.330 (Claude Code), Bun-compiled bundle. Errors end the turn
// with a stream-json result event: subtype "success", is_error true, and the
// error text in `result` plus api_error_* fields.
const claudeFiveHourLimit = "You've hit your 5-hour limit · resets 3pm (Europe/Berlin)";
const claudeWeeklyLimit = "You've hit your weekly limit · resets Nov 28, 3pm (Europe/Berlin)";
const claudeOutOfCredits = "You're out of usage credits · resets 3:30pm (Europe/Berlin)";
const claudeRequestRejected =
  "API Error: Request rejected (429) · this may be a temporary capacity issue. If it persists, check https://status.claude.com.";
const claudeLoginExpired = "Login expired · Please run /login";
const claudeNotLoggedIn = "Not logged in · Please run /login";
const claudeTokenRevoked = "OAuth token revoked · Please run /login";
const claudeOAuthExpired = "Failed to authenticate: OAuth session expired and could not be refreshed";
const claudeRepeatedOverloaded =
  "API Error: Repeated 529 Overloaded errors. The API is at capacity — this is usually temporary. Try again in a moment. If it persists, check https://status.claude.com.";
const claudeServiceUnavailable =
  "API Error: 503 Service Unavailable. This is a server-side issue, usually temporary — try again in a moment. If it persists, check https://status.claude.com.";
const claudeConnectionDropped =
  "API Error: Connection dropped (ECONNRESET). A VPN, firewall, or security software can cause this. Check those or switch networks, then try again.";
const claudeUnableToConnect = "Unable to connect to API (ENOTFOUND)";

// codex — codex-cli 0.172.0, Rust binary. `codex exec` prints fatal errors
// to stderr as `ERROR: ${msg}`.
const codexUsageLimitToday =
  "ERROR: You’ve hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus), or try again at 3:05 PM.";
const codexUsageLimitLater = "ERROR: You’ve hit your usage limit. Try again at Nov 28th, 2026 3:05 PM.";
const codexUsageLimitEarlier = "ERROR: You’ve hit your usage limit. Try again at 1:00 PM.";
const codexRetryLimit429 = "ERROR: exceeded retry limit, last status: 429 Too Many Requests";
const codexQuotaExceeded = "ERROR: Quota exceeded. Check your plan and billing details.";
const codexTokenNotRefreshed =
  "ERROR: Your access token could not be refreshed. Please log out and sign in again.";
const codexAccountIdMissing = "ERROR: ChatGPT account ID not available, please re-run `codex login`";
const codexUnauthorized =
  'ERROR: unexpected status 401 Unauthorized: {"error":{"message":"Provided authentication token is expired."}}, url: https://chatgpt.com/backend-api/codex/responses';
// Older patterns the codex classifier already recognised.
const codexRefreshTokenUsed = "ERROR: Your refresh token was already used. Please log in again.";
const codexAuthTokenExpired = "ERROR: auth token has expired";
const codexStreamDisconnected =
  "ERROR: stream disconnected before completion: error sending request for url (https://chatgpt.com/backend-api/codex/responses)";
const codexRetryLimit503 = "ERROR: exceeded retry limit, last status: 503 Service Unavailable";
const codexModelAtCapacity = "ERROR: Selected model is at capacity. Please try a different model.";

// copilot — GitHub Copilot CLI 1.0.114, JS bundle (app.js). In -p mode every
// session.error is written raw to stderr.
const copilotRateLimitInHours =
  "You've hit your rate limit. Please wait for your limit to reset in 2 hours 5 minutes or switch to auto model to continue. Learn More (https://docs.github.com/copilot/concepts/rate-limits).";
const copilotRateLimitOnDate =
  "You've reached your weekly rate limit. Please wait for your limit to reset on November 28, 2026 at 3:05 PM or switch to auto model to continue. Learn More (https://docs.github.com/copilot/concepts/rate-limits).";
const copilotRateLimitUnderAMinute =
  "You've hit your session rate limit. Please wait for your limit to reset in under a minute or switch to auto model to continue. Learn More (https://docs.github.com/copilot/concepts/rate-limits).";
const copilotRateLimitNoTime =
  "You've hit your rate limit. Please wait for your limit to reset or switch to auto model to continue. Learn More (https://docs.github.com/copilot/concepts/rate-limits).";
const copilotQuotaExceeded =
  "Quota exceeded. Upgrade to increase your limit: https://github.com/settings/copilot/features";
const copilotNoAuthentication = [
  "Error: No authentication information found.",
  "",
  "Copilot can be authenticated with GitHub using an OAuth Token or a Fine-Grained Personal Access Token.",
  "",
  "To authenticate, you can use any of the following methods:",
  "  • Start 'copilot' and run the '/login' command",
  "  • Set the COPILOT_GITHUB_TOKEN, GH_TOKEN, or GITHUB_TOKEN environment variable",
  "  • Run 'gh auth login' to authenticate with the GitHub CLI",
];
const copilotAuthenticationFailed = [
  "Error: Authentication failed",
  "",
  "Your GitHub token may be invalid, expired, or lacking the required permissions.",
];
const copilotAuthorizationError = "Authorization error, you may need to run /login";
const copilotBadGateway =
  "Copilot encountered a temporary infrastructure error (bad gateway). Please try again.";
const copilotFetchFailed =
  "Execution failed: Error: Failed to get response from the AI model; retried 5 times (total retry wait time: 60 seconds) Last error: TypeError: fetch failed";

// vibe — vibe 3.1.2 (Mistral Vibe), Python site-packages plus the vibe-rs
// front-end. Not verified whether headless mode prints to stderr or stdout;
// only stderr counts, since stdout is the streamed answer.
const vibeRateLimit = "Rate limits exceeded. Please wait a moment before trying again.";
const vibeStatus429 = 'API error occurred: Status 429. Body: {"message":"Requests rate limit exceeded"}';
const vibeInvalidApiKey = "Invalid API key. Please check your API key and try again.";
const vibeMissingApiKey = "Missing API key for mistral provider.";
const vibeStatus503 = 'API error occurred: Status 503. Body: {"detail":"Service unavailable"}';
const vibeConnectTimeout = "Timed out connecting to the model provider (ConnectTimeout).";
const vibeTurnFailed = ["Turn failed", "", "Run /retry [additional instructions] to try again."];

// gh — gh version 2.104.0, Go binary. All errors go to stderr.
const ghTokenExpired =
  "the token for github.com has expired; please run 'gh auth login' to re-authenticate";
const ghBadCredentials = "HTTP 401: Bad credentials (https://api.github.com/graphql)";
const ghNotLoggedIn = [
  "To get started with GitHub CLI, please run:  gh auth login",
  "Alternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.",
];
const ghCannotConnect = [
  "error connecting to api.github.com",
  "check your internet connection or https://githubstatus.com",
];
const ghBadGateway = "HTTP 502: Bad Gateway (https://api.github.com/graphql)";
const ghServiceUnavailable = "HTTP 503: Service Unavailable (https://api.github.com/repos/o/r/issues)";
const ghRateLimit = "GitHub API rate limit exceeded. Please wait a minute and try again.";
const ghNotFound = "HTTP 404: Not Found (https://api.github.com/repos/o/r)";

// Exit 127 from shells, produced locally on macOS 25.6 (zsh 5.9, bash 3.2 as
// /bin/sh, /bin/dash); the dash forms match Debian/Ubuntu's /bin/sh.
const npmRunMissingTool = ["", "> t@1.0.0 x", "> foo", "", "sh: foo: command not found"];

// A disk that is full, as node and Go report it.
const nodeDiskFull = "Error: ENOSPC: no space left on device, write";
const goDiskFull = "write /tmp/gh-cli-cache/x: no space left on device";
const plainDiskFull = "cp: dist/app.js: No space left on device";

// A plain project failure: no outside or wait signal.
const testFailure = ["FAIL src/a.test.ts > adds", "AssertionError: expected 2 to be 3"];

const now = new Date(2026, 10, 26, 12, 0).getTime();
const at = (month: number, day: number, hour: number, minute = 0, year = 2026): number =>
  new Date(year, month, day, hour, minute).getTime();
const minutes = 60_000;

const plentyOfDisk = () => 100 * minFreeDiskBytes;
const options: CauseCheckOptions = { now, freeBytes: plentyOfDisk };

// Noon in Berlin, whatever zone this machine runs in. Berlin keeps CET
// (UTC+1) in November and CEST (UTC+2) from late March.
const berlinNow = Date.UTC(2026, 10, 26, 11, 0);
const berlinWinter = (month: number, day: number, hour: number, minute = 0, year = 2026): number =>
  Date.UTC(year, month, day, hour - 1, minute);
const berlinOptions: CauseCheckOptions = { now: berlinNow, freeBytes: plentyOfDisk };

const failed = (output: Partial<SessionOutput>): SessionOutput => ({
  code: 1,
  errorLines: [],
  outputLines: [],
  resultEvent: null,
  ...output,
});
const claudeResult = (fields: Record<string, unknown>) => ({
  type: "result",
  subtype: "success",
  is_error: true,
  result: "",
  ...fields,
});

const usageLimit = (resetAt: number | null): ClassifiedCause => ({ kind: "usage-limit", resetAt });
const outage: ClassifiedCause = { kind: "outage" };
const fullDisk: ClassifiedCause = { kind: "full-disk" };
const expiredLogin = (tool: AgentName | "gh"): ClassifiedCause => ({ kind: "expired-login", tool });

describe("classifySession for claude", () => {
  it.each<[string, SessionOutput, ClassifiedCause]>([
    [
      "a 5-hour limit in the result event",
      failed({ resultEvent: claudeResult({ result: claudeFiveHourLimit, api_error_status: 429, api_error: "usage_limit_reached" }) }),
      usageLimit(berlinWinter(10, 26, 15)),
    ],
    [
      "a weekly limit with a date in the result event",
      failed({ resultEvent: claudeResult({ result: claudeWeeklyLimit, api_error_status: 429 }) }),
      usageLimit(berlinWinter(10, 28, 15)),
    ],
    [
      "out of usage credits in the result event",
      failed({ resultEvent: claudeResult({ result: claudeOutOfCredits }) }),
      usageLimit(berlinWinter(10, 26, 15, 30)),
    ],
    ["a 5-hour limit on stderr", failed({ errorLines: [claudeFiveHourLimit] }), usageLimit(berlinWinter(10, 26, 15))],
    ["a rejected request (429) on stderr", failed({ errorLines: [claudeRequestRejected] }), usageLimit(null)],
    [
      "api_error usage_limit_reached without a reset",
      failed({ resultEvent: claudeResult({ api_error: "usage_limit_reached" }) }),
      usageLimit(null),
    ],
    ["api_error_status 429", failed({ resultEvent: claudeResult({ api_error_status: 429 }) }), usageLimit(null)],
    [
      "api_error_type rate_limit_error",
      failed({ resultEvent: claudeResult({ api_error_type: "rate_limit_error" }) }),
      usageLimit(null),
    ],
    ["login expired", failed({ resultEvent: claudeResult({ result: claudeLoginExpired }) }), expiredLogin("claude")],
    ["not logged in", failed({ errorLines: [claudeNotLoggedIn] }), expiredLogin("claude")],
    ["a revoked token", failed({ resultEvent: claudeResult({ result: claudeTokenRevoked }) }), expiredLogin("claude")],
    ["an expired OAuth session", failed({ errorLines: [claudeOAuthExpired] }), expiredLogin("claude")],
    ["api_error_status 401", failed({ resultEvent: claudeResult({ api_error_status: 401 }) }), expiredLogin("claude")],
    [
      "api_error_type authentication_error",
      failed({ resultEvent: claudeResult({ api_error_type: "authentication_error" }) }),
      expiredLogin("claude"),
    ],
    [
      "repeated 529 overloaded errors",
      failed({ resultEvent: claudeResult({ result: claudeRepeatedOverloaded, api_error_status: 529 }) }),
      outage,
    ],
    ["a 503 on stderr", failed({ errorLines: [claudeServiceUnavailable] }), outage],
    ["a dropped connection", failed({ resultEvent: claudeResult({ result: claudeConnectionDropped }) }), outage],
    ["an unreachable API", failed({ errorLines: [claudeUnableToConnect] }), outage],
    ["api_error_status 529", failed({ resultEvent: claudeResult({ api_error_status: 529 }) }), outage],
    ["api_error_status 500", failed({ resultEvent: claudeResult({ api_error_status: 500 }) }), outage],
    ["api_error_status 503", failed({ resultEvent: claudeResult({ api_error_status: 503 }) }), outage],
    [
      "api_error_type overloaded_error",
      failed({ resultEvent: claudeResult({ api_error_type: "overloaded_error" }) }),
      outage,
    ],
  ])("classifies %s", (_label, output, expected) => {
    expect(classifySession("claude", output, berlinOptions)).toEqual(expected);
  });

  it("ignores a result event that is not an error", () => {
    const resultEvent = claudeResult({ is_error: false, result: claudeFiveHourLimit, api_error_status: 429 });
    expect(classifySession("claude", failed({ resultEvent }), options)).toBeNull();
  });

  it("ignores a result event that is not an object", () => {
    expect(classifySession("claude", failed({ resultEvent: claudeFiveHourLimit }), options)).toBeNull();
  });

  it("never scans stdout, which is the agent's own answer", () => {
    const output = failed({ outputLines: [claudeFiveHourLimit, "Done."] });
    expect(classifySession("claude", output, options)).toBeNull();
  });
});

describe("classifySession for codex", () => {
  it.each<[string, string[], ClassifiedCause]>([
    ["a usage limit that resets today", [codexUsageLimitToday], usageLimit(at(10, 26, 15, 5))],
    ["a usage limit that resets on a date", [codexUsageLimitLater], usageLimit(at(10, 28, 15, 5))],
    ["a 429 after retries", [codexRetryLimit429], usageLimit(null)],
    ["an exceeded quota", [codexQuotaExceeded], usageLimit(null)],
    ["a token that could not be refreshed", [codexTokenNotRefreshed], expiredLogin("codex")],
    ["a missing ChatGPT account ID", [codexAccountIdMissing], expiredLogin("codex")],
    ["a 401 Unauthorized", [codexUnauthorized], expiredLogin("codex")],
    ["a used refresh token", [codexRefreshTokenUsed], expiredLogin("codex")],
    ["an expired auth token", [codexAuthTokenExpired], expiredLogin("codex")],
    ["a disconnected stream", [codexStreamDisconnected], outage],
    ["a 503 after retries", [codexRetryLimit503], outage],
    ["a model at capacity", [codexModelAtCapacity], outage],
  ])("classifies %s", (_label, errorLines, expected) => {
    expect(classifySession("codex", failed({ errorLines }), options)).toEqual(expected);
  });

  it("takes the reset from the last line that states one", () => {
    const output = failed({ errorLines: [codexUsageLimitEarlier, codexUsageLimitToday] });
    expect(classifySession("codex", output, options)).toEqual(usageLimit(at(10, 26, 15, 5)));
  });

  it("never scans stdout, which is the agent's own answer", () => {
    const output = failed({ outputLines: [codexUsageLimitToday, "tokens used: 1200"] });
    expect(classifySession("codex", output, options)).toBeNull();
  });
});

describe("classifySession for copilot", () => {
  it.each<[string, string[], ClassifiedCause]>([
    ["a rate limit that resets in hours", [copilotRateLimitInHours], usageLimit(now + 125 * minutes)],
    ["a rate limit that resets on a date", [copilotRateLimitOnDate], usageLimit(at(10, 28, 15, 5))],
    ["a rate limit that resets in under a minute", [copilotRateLimitUnderAMinute], usageLimit(now + 60_000)],
    ["a rate limit without a reset time", [copilotRateLimitNoTime], usageLimit(null)],
    ["an exceeded quota", [copilotQuotaExceeded], usageLimit(null)],
    ["no authentication information", copilotNoAuthentication, expiredLogin("copilot")],
    ["a failed authentication", copilotAuthenticationFailed, expiredLogin("copilot")],
    ["an authorization error", [copilotAuthorizationError], expiredLogin("copilot")],
    ["a bad gateway", [copilotBadGateway], outage],
    ["a failed fetch after retries", [copilotFetchFailed], outage],
  ])("classifies %s", (_label, errorLines, expected) => {
    expect(classifySession("copilot", failed({ errorLines }), options)).toEqual(expected);
  });

  it("never scans stdout, which is the agent's own answer", () => {
    const output = failed({ outputLines: [copilotRateLimitInHours, "Total usage est: 1 Premium request"] });
    expect(classifySession("copilot", output, options)).toBeNull();
  });
});

describe("classifySession for vibe", () => {
  it.each<[string, string[], ClassifiedCause]>([
    ["exceeded rate limits", [vibeRateLimit], usageLimit(null)],
    ["a provider 429", [vibeStatus429], usageLimit(null)],
    ["an invalid API key", [vibeInvalidApiKey], expiredLogin("vibe")],
    ["a missing API key", [vibeMissingApiKey], expiredLogin("vibe")],
    ["a provider 503", [vibeStatus503], outage],
    ["a connect timeout", [vibeConnectTimeout], outage],
  ])("classifies %s on stderr", (_label, errorLines, expected) => {
    expect(classifySession("vibe", failed({ errorLines }), options)).toEqual(expected);
  });

  it("never scans stdout, even where it ends in a failed turn", () => {
    const outputLines = ["Working on it", vibeRateLimit, "", ...vibeTurnFailed];
    expect(classifySession("vibe", failed({ outputLines }), options)).toBeNull();
  });

  it("never reads an answer that quotes an expired login as one", () => {
    const outputLines = ["The tests fail because the fixture says 'login expired'.", "Done."];
    expect(classifySession("vibe", failed({ outputLines }), options)).toBeNull();
  });
});

describe("classifySession check order and limits", () => {
  it.each<[string, number | null]>([
    ["a clean exit", 0],
    ["a signal kill", null],
  ])("returns null after %s", (_label, code) => {
    const output = failed({ code, errorLines: [nodeDiskFull, codexUsageLimitToday] });
    expect(classifySession("codex", output, { now, freeBytes: () => 0 })).toBeNull();
  });

  it.each<[string, string]>([
    ["ENOSPC", nodeDiskFull],
    ["No space left on device", plainDiskFull],
  ])("finds a full disk from %s before an expired login", (_label, diskLine) => {
    const output = failed({ errorLines: [claudeLoginExpired, diskLine] });
    expect(classifySession("claude", output, options)).toEqual(fullDisk);
  });

  it("finds a full disk from low free space", () => {
    const output = failed({ errorLines: [codexUsageLimitToday] });
    expect(classifySession("codex", output, { now, freeBytes: () => minFreeDiskBytes - 1 })).toEqual(fullDisk);
  });

  it("treats unknown free space as not full", () => {
    const output = failed({ errorLines: [codexUsageLimitToday] });
    expect(classifySession("codex", output, { now, freeBytes: () => null })).toEqual(
      usageLimit(at(10, 26, 15, 5)),
    );
  });

  it("puts an expired login before a usage limit", () => {
    const output = failed({ errorLines: [copilotRateLimitInHours, copilotAuthorizationError] });
    expect(classifySession("copilot", output, options)).toEqual(expiredLogin("copilot"));
  });

  it("puts a usage limit before an outage", () => {
    const output = failed({ errorLines: [codexStreamDisconnected, codexRetryLimit429] });
    expect(classifySession("codex", output, options)).toEqual(usageLimit(null));
  });

  it.each<AgentName>(["claude", "codex", "copilot", "vibe"])(
    "returns null for a plain %s failure",
    (agent) => {
      const output = failed({ errorLines: testFailure, outputLines: testFailure });
      expect(classifySession(agent, output, options)).toBeNull();
    },
  );

  it("cuts long lines before matching", () => {
    const output = failed({ errorLines: [`${"x".repeat(600)} ${codexRetryLimit429}`] });
    expect(classifySession("codex", output, options)).toBeNull();
  });

  it("returns promptly on a 1 MB line", () => {
    const huge = "a ".repeat(512 * 1024);
    const started = performance.now();
    expect(classifySession("codex", failed({ errorLines: [huge] }), options)).toBeNull();
    expect(
      classifySession("claude", failed({ resultEvent: claudeResult({ result: huge }), errorLines: [huge] }), options),
    ).toBeNull();
    expect(classifySession("vibe", failed({ outputLines: [huge] }), options)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("classifyGhFailure", () => {
  it.each<[string, string[], ClassifiedCause]>([
    ["an expired token", [ghTokenExpired], expiredLogin("gh")],
    ["bad credentials", [ghBadCredentials], expiredLogin("gh")],
    ["no login", ghNotLoggedIn, expiredLogin("gh")],
    ["no connection", ghCannotConnect, outage],
    ["a bad gateway", [ghBadGateway], outage],
    ["a 503", [ghServiceUnavailable], outage],
    ["the API rate limit", [ghRateLimit], usageLimit(null)],
    ["a full disk", [goDiskFull], fullDisk],
    ["ENOSPC", [nodeDiskFull], fullDisk],
  ])("classifies %s", (_label, lines, expected) => {
    expect(classifyGhFailure(lines, options)).toEqual(expected);
  });

  it("finds a full disk from low free space", () => {
    expect(classifyGhFailure([ghNotFound], { now, freeBytes: () => 0 })).toEqual(fullDisk);
  });

  it.each<[string, string[]]>([
    ["a missing resource", [ghNotFound]],
    ["no output", []],
  ])("returns null for %s", (_label, lines) => {
    expect(classifyGhFailure(lines, options)).toBeNull();
  });
});

describe("isOutsideCause", () => {
  it.each<[ClassifiedCause, boolean]>([
    [expiredLogin("gh"), true],
    [fullDisk, true],
    [{ kind: "undeclared-tool", tool: "vitest" }, true],
    [usageLimit(null), false],
    [outage, false],
  ])("tells whether %o lies outside the project", (cause, expected) => {
    expect(isOutsideCause(cause)).toBe(expected);
  });
});

describe("missingToolName", () => {
  it.each<[string, readonly string[], string]>([
    ["sh", ["sh: foo: command not found"], "foo"],
    ["/bin/sh", ["/bin/sh: foo: command not found"], "foo"],
    ["bash", ["bash: foo: command not found"], "foo"],
    ["bash exec", ["bash: line 0: exec: foo: not found"], "foo"],
    ["zsh", ["zsh:1: command not found: foo"], "foo"],
    ["env", ["env: foo: No such file or directory"], "foo"],
    ["dash", ["dash: 1: foo: not found"], "foo"],
    ["dash as sh", ["sh: 1: foo: not found"], "foo"],
    ["dash as /bin/sh", ["/bin/sh: 1: foo: not found"], "foo"],
    ["npm run", npmRunMissingTool, "foo"],
    ["a bash path", ["bash: /no/such/path/tool: No such file or directory"], "tool"],
    ["a zsh path", ["zsh:1: no such file or directory: ./node_modules/.bin/vitest"], "vitest"],
    ["a name with symbols", ["sh: g++: command not found"], "g++"],
  ])("reads the tool from %s", (_label, lines, expected) => {
    expect(missingToolName(lines)).toBe(expected);
  });

  it("uses the last matching line", () => {
    expect(missingToolName(["sh: first: command not found", "sh: second: command not found"])).toBe("second");
  });

  it.each<[string, string]>([
    ["a space", "sh: foo bar: command not found"],
    ["quotes", 'sh: "foo": command not found'],
    ["a command substitution", "sh: $(rm -rf ~): command not found"],
    ["ANSI escapes", "sh: \u001b[31mfoo\u001b[0m: command not found"],
    ["200 characters", `sh: ${"a".repeat(200)}: command not found`],
  ])("rejects a name with %s", (_label, line) => {
    expect(missingToolName([line])).toBeNull();
  });

  it("returns null without a matching line", () => {
    expect(missingToolName(testFailure)).toBeNull();
  });
});

describe("toolDeclaration", () => {
  let root: string;
  let elsewhere: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "yaawn-tool-declared-"));
    elsewhere = mkdtempSync(path.join(tmpdir(), "yaawn-tool-elsewhere-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  });

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const vitestPackage = '{"devDependencies":{"vitest":"^3.2.0"}}';
  const isRoot = process.getuid?.() === 0;

  it.each<[string, string, string]>([
    ["package.json", vitestPackage, "vitest"],
    ["package-lock.json", '{"packages":{"node_modules/vitest":{"version":"3.2.0"}}}', "vitest"],
    ["npm-shrinkwrap.json", '{"packages":{"node_modules/vitest":{"version":"3.2.0"}}}', "vitest"],
    ["pnpm-lock.yaml", "importers:\n  .:\n    devDependencies:\n      vitest:\n        specifier: ^3.2.0\n", "vitest"],
    ["yarn.lock", 'vitest@^3.2.0:\n  version "3.2.0"\n', "vitest"],
    ["bun.lock", '{"packages":{"vitest":["vitest@3.2.0"]}}', "vitest"],
    ["pyproject.toml", '[project]\ndependencies = ["ruff>=0.6"]\n', "ruff"],
    ["requirements.txt", "pytest==8.3.0\n", "pytest"],
    ["Pipfile", '[dev-packages]\nblack = "*"\n', "black"],
    ["poetry.lock", '[[package]]\nname = "mypy"\n', "mypy"],
    ["uv.lock", '[[package]]\nname = "ruff"\n', "ruff"],
    ["Cargo.toml", '[dev-dependencies]\ncargo-nextest = "0.9"\n', "cargo-nextest"],
    ["Cargo.lock", '[[package]]\nname = "bindgen"\n', "bindgen"],
    ["go.mod", "module example.com/x\n\ntool golang.org/x/tools/cmd/stringer\n", "stringer"],
    ["Gemfile", "gem 'rspec'\n", "rspec"],
    ["Gemfile.lock", "    rubocop (1.66.0)\n", "rubocop"],
    ["composer.json", '{"require-dev":{"phpunit/phpunit":"^11"}}', "phpunit"],
    [".tool-versions", "nodejs 22.11.0\nterraform 1.9.0\n", "terraform"],
    ["mise.toml", '[tools]\nterraform = "1.9"\n', "terraform"],
  ])("finds a tool declared in %s", (manifest, content, tool) => {
    write(manifest, content);
    expect(toolDeclaration(tool, root)).toBe("declared");
  });

  it.each<[string, string, string]>([
    ["a dependency", '{"dependencies":{"tsx":"^4.0.0"}}', "tsx"],
    ["an optional dependency", '{"optionalDependencies":{"tsx":"^4.0.0"}}', "tsx"],
    ["a peer dependency", '{"peerDependencies":{"tsx":"^4.0.0"}}', "tsx"],
    ["a scoped dependency by its last segment", '{"devDependencies":{"@biomejs/biome":"^2.0.0"}}', "biome"],
    ["a bin key", '{"name":"x","bin":{"mytool":"cli.js"}}', "mytool"],
    ["a single bin by the package name", '{"name":"@acme/mytool","bin":"cli.js"}', "mytool"],
  ])("finds a tool declared in package.json as %s", (_label, content, tool) => {
    write("package.json", content);
    expect(toolDeclaration(tool, root)).toBe("declared");
  });

  describe("a tool that only a package.json script calls", () => {
    const scriptOnly = '{"scripts":{"test":"foo --run"},"devDependencies":{"eslint":"^9.0.0"}}';
    const npmLockfile = '{"packages":{"node_modules/eslint":{"bin":{"eslint":"bin/eslint.js"}}}}';

    it.each([["package-lock.json"], ["npm-shrinkwrap.json"]])(
      "counts as undeclared beside a %s that lists no such command",
      (lockfile) => {
        write("package.json", scriptOnly);
        write(lockfile, npmLockfile);
        expect(toolDeclaration("foo", root)).toBe("undeclared");
      },
    );

    it("counts as undeclared in a workspace when the npm lockfile sits at the root", () => {
      write("packages/app/package.json", scriptOnly);
      write("package-lock.json", npmLockfile);
      expect(toolDeclaration("foo", root)).toBe("undeclared");
    });

    it.each<[string, string]>([
      ["pnpm-lock.yaml", "importers:\n  .:\n    devDependencies:\n      eslint:\n        specifier: ^9.0.0\n"],
      ["yarn.lock", 'eslint@^9.0.0:\n  version "9.0.0"\n'],
      ["bun.lock", '{"packages":{"eslint":["eslint@9.0.0"]}}'],
    ])("cannot be ruled out beside a %s, which names no commands", (lockfile, content) => {
      write("package.json", scriptOnly);
      write(lockfile, content);
      expect(toolDeclaration("foo", root)).toBe("unknown");
    });

    it("cannot be ruled out without any lockfile", () => {
      write("package.json", scriptOnly);
      expect(toolDeclaration("foo", root)).toBe("unknown");
    });

    it("cannot be ruled out when the npm lockfile belongs to another workspace", () => {
      write("packages/app/package.json", scriptOnly);
      write("packages/other/package-lock.json", npmLockfile);
      expect(toolDeclaration("foo", root)).toBe("unknown");
    });

    it("counts as declared once the npm lockfile lists the command", () => {
      write("package.json", scriptOnly);
      write("package-lock.json", '{"packages":{"node_modules/foo-cli":{"bin":{"foo":"bin/foo.js"}}}}');
      expect(toolDeclaration("foo", root)).toBe("declared");
    });
  });

  it.each([["app/package.json"], ["packages/app/package.json"], ["packages/group/app/package.json"], ["a/b/c/d/package.json"]])(
    "finds a tool declared in the workspace manifest %s",
    (manifest) => {
      write(manifest, vitestPackage);
      expect(toolDeclaration("vitest", root)).toBe("declared");
    },
  );

  it.each([
    ["inside node_modules", "node_modules/vitest/package.json"],
    ["inside .git", ".git/x/package.json"],
    ["inside a dot-directory", ".cache/package.json"],
  ])("skips a manifest %s", (_label, manifest) => {
    write(manifest, vitestPackage);
    expect(toolDeclaration("vitest", root)).toBe("undeclared");
  });

  it("finds no declaration without any manifest", () => {
    expect(toolDeclaration("vitest", root)).toBe("undeclared");
  });

  it("finds no declaration when the manifests do not name the tool", () => {
    write("package.json", '{"devDependencies":{"eslint":"^9.0.0"}}');
    expect(toolDeclaration("vitest", root)).toBe("undeclared");
  });

  it.each([
    ["vite", "vitest"],
    ["vitest", "vite"],
  ])("does not count a partial match of %s in %s", (tool, declared) => {
    write("package-lock.json", `{"packages":{"node_modules/${declared}":{"version":"3.2.0"}}}`);
    expect(toolDeclaration(tool, root)).toBe("undeclared");
  });

  it("does not follow a symlinked manifest, and so cannot rule the tool out", () => {
    const target = path.join(elsewhere, "package.json");
    writeFileSync(target, vitestPackage);
    symlinkSync(target, path.join(root, "package.json"));
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it("finds a declaration beside a manifest it cannot read", () => {
    symlinkSync(path.join(elsewhere, "package.json"), path.join(root, "package.json"));
    write("packages/app/package.json", vitestPackage);
    expect(toolDeclaration("vitest", root)).toBe("declared");
  });

  it("cannot rule the tool out when a package.json is not valid JSON", () => {
    write("package.json", '{"devDependencies":');
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it("cannot rule the tool out past the read cap", () => {
    write("package-lock.json", `${" ".repeat(9 * 1024 * 1024)}"vitest"`);
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it("cannot read a package.json cut off by the read cap", () => {
    write("package.json", `${vitestPackage}${" ".repeat(9 * 1024 * 1024)}`);
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it("finds a tool near the start of a huge lockfile", () => {
    write("package-lock.json", `{"packages":{"node_modules/vitest":{}}}${" ".repeat(9 * 1024 * 1024)}`);
    expect(toolDeclaration("vitest", root)).toBe("declared");
  });

  it("cannot rule the tool out past the manifest cap", () => {
    Array.from({ length: 201 }, (_, index) => write(`w${index}/requirements.txt`, "pytest\n"));
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it("cannot rule the tool out past the directory cap", () => {
    Array.from({ length: 5_001 }, (_, index) => mkdirSync(path.join(root, `d${index}`)));
    expect(toolDeclaration("vitest", root)).toBe("unknown");
  });

  it.skipIf(isRoot)("cannot rule the tool out past an unreadable directory", () => {
    const locked = path.join(root, "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o000);
    try {
      expect(toolDeclaration("vitest", root)).toBe("unknown");
    } finally {
      chmodSync(locked, 0o700);
    }
  });

  it("matches regex metacharacters in the name literally", () => {
    write(".tool-versions", "c++ 1.0\n");
    write("requirements.txt", "abc\n");
    expect([toolDeclaration("c++", root), toolDeclaration("a.c", root)]).toEqual(["declared", "undeclared"]);
  });
});

describe("classifyCommandFailure", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "yaawn-command-failure-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const command = (exitCode: number | null, logLines: readonly string[]) => ({ exitCode, logLines, projectRoot: root });

  it.each<[number | null, string]>([
    [1, nodeDiskFull],
    [2, plainDiskFull],
    [127, nodeDiskFull],
    [null, plainDiskFull],
  ])("finds a full disk on exit %s", (exitCode, line) => {
    expect(classifyCommandFailure(command(exitCode, [line]), { freeBytes: plentyOfDisk })).toEqual(fullDisk);
  });

  it("finds a full disk from low free space", () => {
    expect(classifyCommandFailure(command(1, testFailure), { freeBytes: () => 0 })).toEqual(fullDisk);
  });

  it("treats unknown free space as not full", () => {
    expect(classifyCommandFailure(command(1, testFailure), { freeBytes: () => null })).toBeNull();
  });

  it("names an undeclared missing tool", () => {
    const result = classifyCommandFailure(command(127, npmRunMissingTool), { freeBytes: plentyOfDisk });
    expect(result).toEqual({ kind: "undeclared-tool", tool: "foo" });
  });

  it("leaves a declared but uninstalled tool to the repair", () => {
    writeFileSync(path.join(root, "package.json"), '{"devDependencies":{"vitest":"^3.2.0"}}');
    const lines = ["zsh:1: no such file or directory: ./node_modules/.bin/vitest"];
    expect(classifyCommandFailure(command(127, lines), { freeBytes: plentyOfDisk })).toBeNull();
  });

  it("names a missing tool that only a package.json script calls beside an npm lockfile", () => {
    writeFileSync(path.join(root, "package.json"), '{"scripts":{"x":"foo"},"devDependencies":{"eslint":"^9.0.0"}}');
    writeFileSync(path.join(root, "package-lock.json"), '{"packages":{"node_modules/eslint":{}}}');
    const result = classifyCommandFailure(command(127, npmRunMissingTool), { freeBytes: plentyOfDisk });
    expect(result).toEqual({ kind: "undeclared-tool", tool: "foo" });
  });

  it("leaves a missing tool that a script calls beside a pnpm lockfile to the repair", () => {
    writeFileSync(path.join(root, "package.json"), '{"scripts":{"build":"tsc"},"devDependencies":{"typescript":"^5.7.0"}}');
    writeFileSync(path.join(root, "pnpm-lock.yaml"), "importers:\n  .:\n    devDependencies:\n      typescript:\n");
    const lines = ["sh: tsc: command not found"];
    expect(classifyCommandFailure(command(127, lines), { freeBytes: plentyOfDisk })).toBeNull();
  });

  it("leaves a missing tool the search cannot rule out to the repair", () => {
    writeFileSync(path.join(root, "package.json"), '{"devDependencies":');
    expect(classifyCommandFailure(command(127, npmRunMissingTool), { freeBytes: plentyOfDisk })).toBeNull();
  });

  it.each<[string, number, string[]]>([
    ["exit 127 without a readable tool name", 127, ["sh: foo bar: command not found"]],
    ["exit 126", 126, ["sh: ./run.sh: Permission denied"]],
    ["a missing tool on another exit code", 1, ["sh: foo: command not found"]],
    ["a plain test failure", 1, testFailure],
  ])("returns null for %s", (_label, exitCode, lines) => {
    expect(classifyCommandFailure(command(exitCode, lines), { freeBytes: plentyOfDisk })).toBeNull();
  });
});

describe("freeDiskBytes", () => {
  it("reads the free space of an existing directory", () => {
    expect(freeDiskBytes(tmpdir()) ?? 0).toBeGreaterThan(0);
  });

  it("returns null for a missing directory", () => {
    expect(freeDiskBytes(path.join(tmpdir(), "yaawn-no-such-directory", "x"))).toBeNull();
  });
});

describe("parseResetTime", () => {
  it.each<[string, number]>([
    ["3:30pm", at(10, 26, 15, 30)],
    ["3:05 PM.", at(10, 26, 15, 5)],
    ["12:30pm", at(10, 26, 12, 30)],
    ["9am", at(10, 27, 9)],
    ["12am", at(10, 27, 0)],
    ["Nov 28, 3pm", at(10, 28, 15)],
    ["Nov 25, 3pm", at(10, 25, 15)],
    ["Nov 20, 3pm", at(10, 20, 15, 0, 2027)],
    ["Nov 28th, 2026 3:05 PM.", at(10, 28, 15, 5)],
    [
      "on November 28, 2026 at 3:05 PM or switch to auto model. Learn More (https://docs.github.com/copilot).",
      at(10, 28, 15, 5),
    ],
    ["November 28, 2026 at 3:05 PM", at(10, 28, 15, 5)],
    ["in 2 hours 5 minutes", now + 125 * minutes],
    ["in 2 hours 5 minutes or switch to auto model to continue.", now + 125 * minutes],
    ["in 2h 5m", now + 125 * minutes],
    ["in under a minute", now + 60_000],
    ["in 30 seconds", now + 30_000],
  ])("reads %s", (text, expected) => {
    expect(parseResetTime(text, now)).toBe(expected);
  });

  it.each<[string, number]>([
    ["3pm (Europe/Berlin)", berlinWinter(10, 26, 15)],
    ["9am (Europe/Berlin)", berlinWinter(10, 27, 9)],
    ["Nov 28, 3pm (Europe/Berlin)", berlinWinter(10, 28, 15)],
    ["Nov 25, 3pm (Europe/Berlin)", berlinWinter(10, 25, 15)],
    ["Nov 20, 3pm (Europe/Berlin)", berlinWinter(10, 20, 15, 0, 2027)],
    ["Mar 29, 3am (Europe/Berlin)", Date.UTC(2027, 2, 29, 1)],
    ["3pm (America/New_York)", Date.UTC(2026, 10, 26, 20)],
    ["1am (Asia/Tokyo)", Date.UTC(2026, 10, 26, 16)],
    ["3pm (UTC)", Date.UTC(2026, 10, 26, 15)],
  ])("reads %s in its stated zone", (text, expected) => {
    expect(parseResetTime(text, berlinNow)).toBe(expected);
  });

  it.each([["later"], ["a moment"], [""], ["soon-ish (Europe/Berlin)"], ["3pm (Mars/Olympus_Mons)"]])(
    "returns null for %j",
    (text) => {
      expect(parseResetTime(text, now)).toBeNull();
    },
  );
});

describe("outsideCauseId", () => {
  it.each<[string, OutsideCause, string, string]>([
    ["claude's expired login", { kind: "expired-login", tool: "claude" }, "agent-login", "claude login expired"],
    ["codex's expired login", { kind: "expired-login", tool: "codex" }, "agent-login", "codex authentication expired"],
    ["gh's expired login", { kind: "expired-login", tool: "gh" }, "gh-login", "gh login expired"],
    ["an agent's lasting outage", { kind: "lasting-outage", tool: "copilot" }, "agent-outage", "copilot stayed unreachable"],
    ["gh's lasting outage", { kind: "lasting-outage", tool: "gh" }, "github-outage", "gh stayed unreachable"],
    ["a full disk", { kind: "full-disk" }, "disk-full", "the disk is full"],
    ["an undeclared tool", { kind: "undeclared-tool", tool: "shellcheck" }, "undeclared-tool", "needs shellcheck, which the project declares nowhere"],
  ])("hands on the same cause for %s that its line names", (_name, cause, id, named) => {
    expect({ id: outsideCauseId(cause), named: outsideCauseLine(cause).includes(named) }).toEqual({
      id,
      named: true,
    });
  });
});
