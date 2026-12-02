import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Issue, issueRefs } from './yaawn-issues.js';
import { plansDir } from './yaawn-paths.js';

// Verification commands shared by every skill that runs them: parsing the
// commands file, running a command into its log, and recording step states.
// Paths are relative to the current working directory. Commands are read
// only from the commands file — never from issue text, logs, or agent output.

export interface Suite {
  name: string;
  command: string;
}

export type StepState = 'passed' | 'failed';

export type SuiteState = StepState | 'skipped';

export interface SuiteResult {
  suite: Suite;
  state: SuiteState;
}

export type StepOutcome = StepState | 'interrupted';

export const suitesPath = '.yaawn/yaawn-verification-commands.md';
const signalExitCodes = { SIGINT: 130, SIGTERM: 143 } as const;
type StopSignal = keyof typeof signalExitCodes;
const stopSignals = Object.keys(signalExitCodes) as StopSignal[];
const failureTailLines = 40;
const stepStateLine = /^step-([1-9]\d*) (passed|failed)$/;

export const stepName = (step: number): string => `step-${step}`;

const isControlChar = (char: string): boolean => {
  const code = char.charCodeAt(0);
  return code <= 0x1f || code === 0x7f;
};

// Record fields are shown on one line each, so a tampered record cannot
// forge extra result lines: each run of control characters becomes a space.
export const oneLine = (text: string): string => {
  let line = '';
  let inControlRun = false;
  for (const char of text) {
    if (!isControlChar(char)) line += char;
    else if (!inControlRun) line += ' ';
    inControlRun = isControlChar(char);
  }
  return line;
};

export const logPath = (issue: number, suite: string): string =>
  `${plansDir}/yaawn-${issue}-verify-${suite}.log`;

export const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-summary.md`;

export const stepStatesPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-steps.txt`;

export const verifyOvernightPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-overnight.json`;

// What the overnight run's verification stage left for the morning skill.
export interface VerifyOvernightRecord {
  outcome: StepState;
  fingerprint: string;
  commands: string[];
  finishedAt: string;
  // Set on failure: the failing command, its log, and whether the cause lies
  // in the issue's changes (own) or outside them (foreign).
  failure?: {
    step: number;
    command: string;
    log: string;
    cause: 'own' | 'foreign';
  };
}

const maxRecordBytes = 1024 * 1024;

const isString = (value: unknown): value is string =>
  typeof value === 'string';

function isRecordFailure(
  value: unknown,
): value is VerifyOvernightRecord['failure'] {
  if (typeof value !== 'object' || value === null) return false;
  const { step, command, log, cause } = value as Record<string, unknown>;
  return (
    Number.isInteger(step) &&
    isString(command) &&
    isString(log) &&
    (cause === 'own' || cause === 'foreign')
  );
}

function isVerifyOvernightRecord(
  value: unknown,
): value is VerifyOvernightRecord {
  if (typeof value !== 'object' || value === null) return false;
  const { outcome, fingerprint, commands, finishedAt, failure } =
    value as Record<string, unknown>;
  return (
    (outcome === 'passed' || outcome === 'failed') &&
    isString(fingerprint) &&
    Array.isArray(commands) &&
    commands.every(isString) &&
    isString(finishedAt) &&
    (failure === undefined || isRecordFailure(failure))
  );
}

// The overnight record, or null when it is missing, a symlink, too large,
// or malformed: a record that cannot be trusted counts as no record.
export function readVerifyOvernight(
  issue: number,
): VerifyOvernightRecord | null {
  const recordPath = verifyOvernightPath(issue);
  try {
    if (!lstatSync(recordPath).isFile()) return null;
    const descriptor = openSync(
      recordPath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      if (fstatSync(descriptor).size > maxRecordBytes) return null;
      const record: unknown = JSON.parse(readFileSync(descriptor, 'utf-8'));
      return isVerifyOvernightRecord(record) ? record : null;
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return null;
  }
}

// True when the record was made on exactly this code with exactly these
// commands. Fails closed: any error while fingerprinting is a mismatch.
export function overnightRecordMatches(
  record: VerifyOvernightRecord,
  suites: Suite[],
): boolean {
  const commands = suites.map(({ command }) => command);
  if (
    record.commands.length !== commands.length ||
    record.commands.some((command, index) => command !== commands[index])
  )
    return false;
  try {
    return record.fingerprint === workingTreeFingerprint();
  } catch {
    return false;
  }
}

const fingerprintExclusions = ['.yaawn/plans', '.yaawn/metrics'];

const isFingerprinted = (file: string): boolean =>
  !fingerprintExclusions.some(
    (dir) => file === dir || file.startsWith(`${dir}/`),
  );

// ls-files lists a nested repository as "dir/"; update-index stages it as a
// gitlink only without the trailing slash, as `git add` does.
const withoutTrailingSlash = (file: string): string => file.replace(/\/$/, '');

// The git tree hash of the working tree's content, staged into a temporary
// index so the repository's own index stays untouched. It does not depend
// on HEAD: committing the same content keeps the hash, any edit changes it.
// The run's own artifacts are excluded so writing them keeps the hash.
// They are filtered here rather than with `git add` pathspec excludes,
// because git rejects an exclude that names a gitignored path.
// Git's output is read and written as latin1, which maps every byte to one
// character and back: a filename that is not valid UTF-8 reaches
// update-index byte for byte, where UTF-8 decoding would rewrite it.
export function workingTreeFingerprint(cwd: string = process.cwd()): string {
  const tempDir = mkdtempSync(path.join(tmpdir(), 'yaawn-fingerprint-'));
  const env = {
    ...process.env,
    GIT_INDEX_FILE: path.join(tempDir, 'index'),
    GIT_TERMINAL_PROMPT: '0',
  };
  const runGit = (args: string[], input?: string): string =>
    execFileSync('git', args, {
      cwd,
      env,
      encoding: 'latin1',
      input: input === undefined ? undefined : Buffer.from(input, 'latin1'),
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 256 * 1024 * 1024,
    });
  try {
    const files = runGit([
      'ls-files',
      '-z',
      '--others',
      '--exclude-standard',
      '--',
      '.',
    ])
      .split('\0')
      .filter(Boolean)
      .map(withoutTrailingSlash)
      .filter(isFingerprinted);
    runGit(
      ['update-index', '--add', '-z', '--stdin'],
      files.map((file) => `${file}\0`).join(''),
    );
    return runGit(['write-tree']).trim();
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

// Mirrors the bullet format the install script writes: "- `command`".
export function parseCommand(line: string): string | null {
  if (!line.startsWith('- ')) return null;
  const item = line.slice('- '.length).trim();
  const wrapped = /^`([^`]+)`$/.exec(item);
  return wrapped ? wrapped[1] : item || null;
}

export function parseSuites(content: string): Suite[] {
  const commands = content
    .split('\n')
    .map(parseCommand)
    .filter((command): command is string => command !== null);
  return commands.map((command, index) => ({
    name: stepName(index + 1),
    command,
  }));
}

export function loadSuites(): Suite[] {
  if (!existsSync(suitesPath)) return [];
  return parseSuites(readFileSync(suitesPath, 'utf-8'));
}

// Later lines win; anything that is not a step state line is ignored.
export function parseStepStates(content: string): Map<number, StepState> {
  const states = new Map<number, StepState>();
  content.split('\n').forEach((line) => {
    const match = stepStateLine.exec(line.trim());
    if (match) states.set(Number(match[1]), match[2] as StepState);
  });
  return states;
}

// Fails closed: a missing or unreadable state file counts as no step recorded.
export function readStepStates(issue: number): Map<number, StepState> {
  try {
    return parseStepStates(readFileSync(stepStatesPath(issue), 'utf-8'));
  } catch {
    return new Map();
  }
}

export function recordStep(
  issue: number,
  step: number,
  state: StepState,
): void {
  appendFileSync(stepStatesPath(issue), `${stepName(step)} ${state}\n`);
}

export const stepResultLine = (
  step: number,
  state: StepState,
  command: string,
  log: string,
): string => `${stepName(step)} ${state} — ${command} — ${log}`;

export function suiteResults(
  suites: Suite[],
  states: ReadonlyMap<number, StepState>,
): SuiteResult[] {
  return suites.map((suite, index) => ({
    suite,
    state: states.get(index + 1) ?? 'skipped',
  }));
}

export const allPassed = (results: SuiteResult[]): boolean =>
  results.length > 0 && results.every(({ state }) => state === 'passed');

const stepLogName = (issue: number): RegExp =>
  new RegExp(`^yaawn-${issue}-verify-step-[1-9]\\d*\\.log$`);

export function clearEarlierRun(issue: number): void {
  rmSync(summaryPath(issue), { force: true });
  rmSync(stepStatesPath(issue), { force: true });
  readdirSync(plansDir)
    .filter((name) => stepLogName(issue).test(name))
    .forEach((name) => rmSync(path.join(plansDir, name), { force: true }));
}

const defaultKillGraceMs = 10 * 1000;
// The shell's exit codes for a command it could not run: 126 cannot be
// executed, 127 not found.
const couldNotRunExitCodes = new Set([126, 127]);

export type FailureCause = 'timed-out';

// exitCode is null when the command did not exit on its own: it was killed
// by a signal, timed out, or never started. The caller decides from it and
// the log whether the cause lies outside the project.
export interface CommandRun {
  outcome: StepOutcome;
  exitCode: number | null;
  cause?: FailureCause;
}

// Without a timeout the command may run as long as it needs, as in the live
// run. The overnight verify stage sets the lane's command timeout
// (verifyCommandTimeoutMinutes), so a hanging command cannot block a lane.
export interface RunOptions {
  timeoutMs?: number;
  killGraceMs?: number;
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

// The child leads its own process group so a stop takes down everything it started.
export function stopCommand(child: ChildProcess): void {
  signalGroup(child, 'SIGTERM');
}

export function outcomeOf(
  code: number | null,
  signal: NodeJS.Signals | null,
): StepOutcome {
  if (signal !== null && signal in signalExitCodes) return 'interrupted';
  return code === 0 ? 'passed' : 'failed';
}

function exitRun(
  code: number | null,
  signal: NodeJS.Signals | null,
  log: string,
): CommandRun {
  if (code !== null && couldNotRunExitCodes.has(code))
    appendFileSync(log, `\ncommand could not run: exit ${code}\n`);
  return { outcome: outcomeOf(code, signal), exitCode: code };
}

export const durationText = (ms: number): string =>
  ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms} ms`;

// A stop signal kills the command and exits before anything is recorded.
// On timeout the process group gets SIGTERM, then SIGKILL after the grace
// period; a timed-out command fails even if it never exits.
export function awaitCommand(
  child: ChildProcess,
  log: string,
  options: RunOptions = {},
): Promise<CommandRun> {
  return new Promise((resolve) => {
    const listeners = stopSignals.map((signal) => {
      const listener = (): void => {
        stopCommand(child);
        process.exit(signalExitCodes[signal]);
      };
      process.on(signal, listener);
      return { signal, listener };
    });
    const timers: NodeJS.Timeout[] = [];
    let settled = false;
    const settle = (run: CommandRun): void => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      listeners.forEach(({ signal, listener }) =>
        process.off(signal, listener),
      );
      resolve(run);
    };
    const timedOut: CommandRun = {
      outcome: 'failed',
      exitCode: null,
      cause: 'timed-out',
    };
    let expired = false;
    const expire = (timeoutMs: number): void => {
      expired = true;
      appendFileSync(log, `\ntimed out after ${durationText(timeoutMs)}\n`);
      stopCommand(child);
      timers.push(
        setTimeout(() => {
          signalGroup(child, 'SIGKILL');
          settle(timedOut);
        }, options.killGraceMs ?? defaultKillGraceMs),
      );
    };
    const { timeoutMs } = options;
    if (timeoutMs !== undefined)
      timers.push(setTimeout(() => expire(timeoutMs), timeoutMs));
    child.on('error', (error) => {
      appendFileSync(log, `failed to start: ${error.message}\n`);
      signalGroup(child, 'SIGKILL');
      settle({ outcome: 'failed', exitCode: null });
    });
    child.on('exit', (code, signal) =>
      settle(expired ? timedOut : exitRun(code, signal, log)),
    );
  });
}

// The output goes only to the log; the terminal gets the one result line.
export function runCommand(
  command: string,
  log: string,
  options: RunOptions = {},
): Promise<CommandRun> {
  appendFileSync(log, `# ${new Date().toISOString()} ${command}\n\n`);
  const output = openSync(log, 'a');
  try {
    const child = spawn(command, {
      shell: true,
      detached: true,
      stdio: ['ignore', output, output],
    });
    return awaitCommand(child, log, options);
  } finally {
    closeSync(output);
  }
}

// The live run: no timeout, only the outcome.
export async function runCommandToLog(
  command: string,
  log: string,
): Promise<StepOutcome> {
  return (await runCommand(command, log)).outcome;
}

export function tailLines(path: string, count: number): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf-8').trimEnd().split('\n').slice(-count);
}

// Removed first, then "wx": a symlink a --yolo fix session planted at the
// path is never followed.
export function writeVerifyOvernight(
  issue: number,
  record: VerifyOvernightRecord,
): void {
  const recordPath = verifyOvernightPath(issue);
  rmSync(recordPath, { force: true });
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, {
    flag: 'wx',
  });
}

export function writeSummary(
  issue: number,
  targets: Issue[],
  results: SuiteResult[],
): void {
  const lines = [
    `# Verification: #${issue}`,
    '',
    `Targets: ${issueRefs(targets.map(({ number }) => number))}`,
    '',
    `Finished: ${new Date().toISOString()}`,
    '',
    `Result: ${allPassed(results) ? 'passed' : 'failed'}`,
    '',
    '| Suite | Result | Log |',
    '| --- | --- | --- |',
    ...results.map(
      ({ suite, state }) =>
        `| ${suite.command} | ${state} | ${logPath(issue, suite.name)} |`,
    ),
    '',
  ];
  results
    .filter(({ state }) => state === 'failed')
    .forEach(({ suite }) => {
      lines.push(
        `## ${suite.name} — failing output (last ${failureTailLines} lines)`,
        '',
        '```',
        ...tailLines(logPath(issue, suite.name), failureTailLines),
        '```',
        '',
      );
    });
  writeFileSync(summaryPath(issue), `${lines.join('\n')}\n`);
}
