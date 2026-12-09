import { type ChildProcess, execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { progressPath, settingsPath } from '../../../lib/yaawn-paths.js';
import {
  type VerifyOvernightRecord,
  logPath,
  stepName,
  suitesPath,
  verifyOvernightPath,
} from '../../../lib/yaawn-verification.js';
import type { SessionHandle } from './session-specs.js';
import { verifyTarget } from './verify-stage.js';

// Only the agent CLI (claude) is faked, at node:child_process: a fix
// session is a process that acts out its prompt. The project's modules, git
// and the verification commands all run for real. The repair review after
// a passing fix loop finds no weakened test and is recorded apart, so
// <sessions> holds the fix sessions only.
const agent = vi.hoisted(() => {
  // Acts out one fix session from its prompt; returns its exit code.
  const actOut: (prompt: string) => number = () => 0;
  return { actOut, sessions: [] as string[][], repairReviews: [] as string[] };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  const { writeFileSync } = await import('node:fs');
  const repairReviewPattern = /^repair-review (\S+)/;
  const cleanRepairReview =
    '# Repair review\n\n## Verdict\n\nweakened: 0\n\n## Findings\n\nNo findings.\n';

  const agentProcess = (actOut: () => number): ChildProcess => {
    const child = Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    setImmediate(() => {
      child.emit('spawn');
      const code = actOut();
      child.stdout.end();
      child.stderr.end();
      child.emit('exit', code, null);
    });
    return child as unknown as ChildProcess;
  };

  return {
    ...actual,
    spawn: (command: string, ...rest: unknown[]): ChildProcess => {
      if (command !== 'claude') {
        return Reflect.apply(actual.spawn, undefined, [command, ...rest]);
      }
      const args = rest[0] as string[];
      const prompt = args[args.indexOf('-p') + 1] ?? '';
      const report = repairReviewPattern.exec(prompt)?.[1];
      if (report !== undefined) {
        agent.repairReviews.push(prompt);
        return agentProcess(() => {
          writeFileSync(report, cleanRepairReview);
          return 0;
        });
      }
      agent.sessions.push(args);
      return agentProcess(() => agent.actOut(prompt));
    },
  };
});

const issue = 120;
const failingCommand = 'test -f fixed';
const target: Issue = {
  number: issue,
  title: 't',
  body: '',
  labels: [],
  blockedBy: [],
};

// The stub repair block names the failure and ends the prompt with the
// verdict file, as the real block does.
const verifyFixPromptPath =
  '.yaawn/skills/yaawn-implement/assets/verify-fix-prompt.md';
const verifyFixPrompt = 'verify-fix <verify-step>';
const repairBlockPath = '.yaawn/skills/yaawn-implement/assets/repair-block.md';
const repairBlock = '<repair-failure>\n<repair-verdict>';
// Empty: the rule block adds nothing to the verify-fix stub prompt.
const installedPayloadBlockPath =
  '.yaawn/skills/yaawn-implement/assets/installed-payload-block.md';
const repairReviewPromptPath =
  '.yaawn/skills/yaawn-implement/assets/repair-review-prompt.md';
const repairReviewPrompt = 'repair-review <repair-review-report>\n<repair-diffs>';

const writeCommands = (commands: string[]): void => {
  writeFileSync(
    suitesPath,
    `# Verification commands\n\n${commands.map((command) => `- \`${command}\``).join('\n')}\n`,
  );
};

const readRecord = (): VerifyOvernightRecord & {
  failure?: { step: number; command: string; log: string; cause: string };
} => JSON.parse(readFileSync(verifyOvernightPath(issue), 'utf-8'));

const argAfter = (args: string[], flag: string): string =>
  args[args.indexOf(flag) + 1] ?? '';

// Simulates a fix session: writes the verdict its prompt's last line names,
// then runs the given edit.
const fixSessionWith = (
  verdict: string | null,
  edit: () => void = () => undefined,
): void => {
  agent.actOut = (prompt) => {
    const verdictPath = prompt.trim().split('\n').at(-1) ?? '';
    if (verdict !== null) writeFileSync(verdictPath, verdict);
    edit();
    return 0;
  };
};

// Each test runs the verification commands and up to several repair
// sessions with real git and shell processes, so it takes seconds.
describe('verifyTarget fix loop', { timeout: 30_000 }, () => {
  let dir: string;
  let previousCwd: string;
  let tail: string[];
  let handle: SessionHandle;

  const verify = (): Promise<boolean> => verifyTarget(target, tail, handle);

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-verify-stage-'));
    process.chdir(dir);
    execFileSync('git', ['init', '-q'], { stdio: 'ignore' });
    // The repair review's read-only check needs a HEAD. No hooks and no
    // signing: the user's git config never runs in the test.
    execFileSync(
      'git',
      [
        '-c',
        'user.name=yaawn test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-q',
        '--no-verify',
        '--allow-empty',
        '-m',
        'base',
      ],
      { stdio: 'ignore' },
    );
    mkdirSync(path.dirname(verifyFixPromptPath), { recursive: true });
    writeFileSync(verifyFixPromptPath, verifyFixPrompt);
    writeFileSync(repairBlockPath, repairBlock);
    writeFileSync(installedPayloadBlockPath, '');
    writeFileSync(repairReviewPromptPath, repairReviewPrompt);
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync(settingsPath, JSON.stringify({ agents: { verify: 'claude' } }));
    writeCommands(['true', failingCommand]);
    tail = [];
    handle = {
      laneAgent: 'claude',
      laneIssue: issue,
      usage: new Map(),
      current: null,
      inFlight: null,
      timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
      stop: new AbortController(),
      outOfIssue: new Map(),
      yaawnDefects: new Map(),
      installedChanges: new Map(),
      blockers: new Map(),
    };
    agent.sessions = [];
    agent.repairReviews = [];
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('ends in a pass when an own fix makes the failing command pass', async () => {
    fixSessionWith('repaired\n', () =>
      writeFileSync('fixed', ''),
    );

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe('passed');
  });

  it('stops a command that runs past the command timeout, keeps its log, and repairs it like any other failing command', async () => {
    writeCommands(['true', 'test -f fixed || sleep 30']);
    handle = {
      ...handle,
      timeouts: { verifyCommandMs: 300, sessionMs: 120 * 60_000 },
      stop: new AbortController(),
    };
    let logSeenByRepair = '';
    fixSessionWith('repaired\n', () => {
      logSeenByRepair = readFileSync(logPath(issue, stepName(2)), 'utf-8');
      writeFileSync('fixed', '');
    });

    const passed = await verify();

    expect({
      passed,
      sessions: agent.sessions.length,
      log: logSeenByRepair,
    }).toEqual({
      passed: true,
      sessions: 1,
      log: expect.stringContaining('timed out after 300 ms'),
    });
  });

  it('passes a suite that needs 4 repair sessions, one more than the old cap of 3, when each repair fixes one more command', async () => {
    writeCommands([
      'true',
      'test -f fixed-1',
      'test -f fixed-2',
      'test -f fixed-3',
      'test -f fixed-4',
    ]);
    fixSessionWith('repaired\n', () =>
      writeFileSync(`fixed-${agent.sessions.length}`, ''),
    );

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(4);
    expect(readRecord().outcome).toBe('passed');
    expect(tail).toContain('verification passed');
  });

  it('keeps repairing while the same failing command reports fewer problems after each repair', async () => {
    writeFileSync(
      'check.sh',
      'n=$(cat remaining)\n[ "$n" -eq 0 ] && exit 0\necho "Found $n errors."\nexit 1\n',
    );
    writeFileSync('remaining', '3');
    writeCommands(['true', 'sh check.sh']);
    fixSessionWith('repaired\n', () =>
      writeFileSync('remaining', String(3 - agent.sessions.length)),
    );

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(3);
  });

  it('fails with the command after 2 fix sessions in a row without progress, without any log path in the output', async () => {
    fixSessionWith('repaired\n');

    const passed = await verify();

    const log = logPath(issue, stepName(2));
    const record = readRecord();
    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(2);
    expect(record.outcome).toBe('failed');
    expect(record.failure).toMatchObject({
      step: 2,
      command: failingCommand,
      log,
      cause: 'own',
    });
    expect(
      tail.some(
        (line) =>
          line.includes(failingCommand) &&
          line.includes(
            'still fails after 2 fix sessions in a row without progress',
          ),
      ),
    ).toBe(true);
    expect(tail.some((line) => line.includes(log))).toBe(false);
  });

  it('repairs a command exiting 127 that names no missing tool like any failing command', async () => {
    writeCommands(['true', 'test -f fixed || exit 127']);
    fixSessionWith('repaired\n', () => writeFileSync('fixed', ''));

    const passed = await verify();

    expect({ passed, sessions: agent.sessions.length }).toEqual({
      passed: true,
      sessions: 1,
    });
  });

  it('starts no fix session for a missing tool the project declares nowhere and names the tool', async () => {
    writeFileSync('package.json', JSON.stringify({ name: 'p', devDependencies: {} }));
    writeCommands(['true', 'definitely-missing-tool-xyz --check']);
    fixSessionWith('repaired\n');

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toEqual([]);
    expect(readRecord().failure?.cause).toBe('foreign');
    expect(tail).toContain(
      'verification failed: definitely-missing-tool-xyz --check needs definitely-missing-tool-xyz, which the project declares nowhere — install it, then relaunch the lane',
    );
  });

  it('repairs a missing tool the project declares like any failing command', async () => {
    writeFileSync(
      'package.json',
      JSON.stringify({ name: 'p', devDependencies: { 'declared-missing-tool-xyz': '1.0.0' } }),
    );
    writeCommands(['true', 'test -f fixed || declared-missing-tool-xyz --check']);
    fixSessionWith('repaired\n', () => writeFileSync('fixed', ''));

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe('passed');
  });

  it('stops repairing after a verdict naming a cause outside the project', async () => {
    fixSessionWith('outside: undeclared tool shellcheck\n');

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().failure?.cause).toBe('foreign');
    expect(tail).toContain(
      'verification failed: verify-fix-1 found a cause outside the project: undeclared tool shellcheck',
    );
  });

  describe('a fix session that meets a cause outside the project', () => {
    const fullDisk = (): void => {
      handle.outsideCause = { kind: 'full-disk' };
    };

    it('stops repairing after it as a foreign failure, though its fix made the command pass', async () => {
      fixSessionWith('repaired\n', () => {
        writeFileSync('fixed', '');
        fullDisk();
      });

      const passed = await verify();

      expect({
        passed,
        sessions: agent.sessions.length,
        cause: readRecord().failure?.cause,
      }).toEqual({ passed: false, sessions: 1, cause: 'foreign' });
    });

    it('stops repairing after it as a foreign failure when the guard undid it', async () => {
      fixSessionWith('repaired\n', () => {
        appendFileSync(suitesPath, '- `true`\n');
        fullDisk();
      });

      const passed = await verify();

      expect({
        passed,
        sessions: agent.sessions.length,
        cause: readRecord().failure?.cause,
      }).toEqual({ passed: false, sessions: 1, cause: 'foreign' });
    });
  });

  describe('repair diffs an earlier run left unreviewed', () => {
    const earlierDiff = `.yaawn/plans/yaawn-${issue}-verify-repair-1.diff`;
    const earlierRepairs = `.yaawn/plans/yaawn-${issue}-verify-earlier-repairs.diff`;

    beforeEach(() => {
      writeCommands(['true']);
      writeFileSync(earlierDiff, '+repaired\n');
    });

    it('are reviewed on relaunch though every command passes at once', async () => {
      await verify();

      expect(agent.repairReviews).toEqual([
        expect.stringContaining(`\`${earlierRepairs}\``),
      ]);
    });

    it('are removed once their repair review passed', async () => {
      await verify();

      expect([earlierDiff, earlierRepairs].filter((diff) => existsSync(diff))).toEqual([]);
    });
  });

  it("fails the verification without a repair review when a later fix session deleted an earlier one's saved diff", async () => {
    fixSessionWith('repaired\n', () => {
      if (agent.sessions.length === 1) return;
      rmSync(`.yaawn/plans/yaawn-${issue}-verify-repair-1.diff`, { force: true });
      writeFileSync('fixed', '');
    });

    const passed = await verify();

    expect({
      passed,
      repairReviews: agent.repairReviews.length,
      failure: tail.filter((line) => line.includes('the repair review failed')),
    }).toEqual({
      passed: false,
      repairReviews: 0,
      failure: [
        expect.stringContaining(
          `verification failed: the repair review failed: the saved repair diff .yaawn/plans/yaawn-${issue}-verify-repair-1.diff is gone or no regular file`,
        ),
      ],
    });
  });

  it('stops at once on a blocked verdict, naming the command', async () => {
    fixSessionWith('blocked: the plan asks for a file the step deletes\n');

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().failure?.cause).toBe('own');
    expect(tail).toContain(
      `verification failed: verification command 2 (${failingCommand}) cannot pass — rework the plan: the plan asks for a file the step deletes`,
    );
  });

  describe('a fix session that changes the commands file', () => {
    const commandsFileViolation =
      'changed the verification commands file .yaawn/yaawn-verification-commands.md';

    beforeEach(() => {
      fixSessionWith('repaired\n', () => {
        writeFileSync('fixed', '');
        appendFileSync(suitesPath, '- `true`\n');
      });
    });

    it('is undone: the commands file and the fix are rolled back', async () => {
      const commands = readFileSync(suitesPath, 'utf-8');

      await verify();

      expect({
        commands: readFileSync(suitesPath, 'utf-8'),
        fixed: existsSync('fixed'),
      }).toEqual({ commands, fixed: false });
    });

    it('names the violation in the next fix prompt', async () => {
      await verify();

      expect(argAfter(agent.sessions[1] ?? [], '-p')).toContain(
        `the previous repair session was undone because it ${commandsFileViolation}`,
      );
    });

    it('gives up after 2 undone fix sessions in a row without progress', async () => {
      const passed = await verify();

      expect({
        passed,
        sessions: agent.sessions.length,
        outcome: readRecord().outcome,
        tail: tail.filter((line) => /undone|in a row/.test(line)),
      }).toEqual({
        passed: false,
        sessions: 2,
        outcome: 'failed',
        tail: [
          `verify-fix-1 was undone: it ${commandsFileViolation}`,
          `verify-fix-2 was undone: it ${commandsFileViolation}`,
          `verification failed: ${failingCommand} still fails after 2 fix sessions in a row without progress`,
        ],
      });
    });
  });

  it('a repair session without a verdict still counts and the stage passes when it fixed the command', async () => {
    fixSessionWith(null, () => writeFileSync('fixed', ''));

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe('passed');
  });

  it("records each fix session's usage under verify-fix-<i>", async () => {
    fixSessionWith('repaired\n');

    await verify();

    expect(handle.usage.get(issue)?.map(({ session }) => session)).toEqual([
      'verify-fix-1',
      'verify-fix-2',
    ]);
  });

  it('runs a fix session on the model configured for the verify stage', async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        agents: { verify: 'claude' },
        models: { fix: 'fix-model', verify: 'verify-model' },
      }),
    );
    fixSessionWith('repaired\n', () =>
      writeFileSync('fixed', ''),
    );

    await verify();

    expect(argAfter(agent.sessions[0] ?? [], '--model')).toBe('verify-model');
  });

  it("records a repair's out-of-issue line for the result", async () => {
    fixSessionWith('repaired\nout-of-issue: created the marker file fixed\n', () =>
      writeFileSync('fixed', ''),
    );

    await verify();

    expect(handle.outOfIssue.get(issue)).toEqual([
      'Also repaired outside this issue: created the marker file fixed',
    ]);
  });

  it("records a repaired verdict's yaawn defects for the result and passes", async () => {
    fixSessionWith(
      'repaired\nyaawn-defect: .yaawn/skills/yaawn-implement/SKILL.md — step 3 names a missing script\nyaawn-defect: src/app.ts — the project code throws\n',
      () => writeFileSync('fixed', ''),
    );

    const passed = await verify();

    expect({ passed, defects: handle.yaawnDefects.get(issue) }).toEqual({
      passed: true,
      defects: [
        {
          file: '.yaawn/skills/yaawn-implement/SKILL.md',
          symptom: 'step 3 names a missing script',
        },
      ],
    });
  });

  it('names the files a repair changed outside Files to Change when its verdict names none', async () => {
    fixSessionWith('repaired\n', () => writeFileSync('fixed', ''));

    await verify();

    expect(handle.outOfIssue.get(issue)).toEqual([
      'Also repaired outside this issue: fixed',
    ]);
  });

  it('notes the files a fix session changed in the progress log', async () => {
    fixSessionWith('repaired\n', () =>
      writeFileSync('fixed', ''),
    );

    await verify();

    const progressLog = readFileSync(progressPath(issue), 'utf-8');
    expect(progressLog).toContain('## Verification fixes');
    expect(progressLog).toContain(
      '- verify-fix-1 — changed files (recorded by the run): `fixed`',
    );
  });
});
