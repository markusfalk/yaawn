import { type ChildProcess, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { tableCells } from '../../../lib/yaawn-markdown.js';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import {
  readStepStates,
  suitesPath,
} from '../../../lib/yaawn-verification.js';
import { createLanePrinter } from './lane-output.js';
import { failedLaneCause, laneResult as failedLaneResult } from './lane-results.js';
import type { LaneRun } from './parallel.js';
import { emptyReviewReport } from './review-report.js';
import type { StoredTurn } from './review-state.js';
import { reportFinalResult, targetCause } from './run-result.js';
import { workingTreeFingerprint } from '../../../lib/yaawn-verification.js';
import { summaryPath } from './session-files.js';
import type { SessionHandle } from './session-specs.js';
import { alreadyDone, run, runInOrder } from './target-run.js';
import { everyStage } from './stage-agents.fixture.js';
import { laneResultPath } from './targets.js';

// Only the run's system boundaries are faked, at node:child_process: the
// agent CLIs, `which`, the gh CLI and the keep-awake tool; and at node:os,
// the kernel release. The project's modules, git and the verification
// commands all run for real.
const boundary = vi.hoisted(() => {
  // Acts out one agent session from its prompt; returns its exit code.
  const actOut: (prompt: string) => number = () => 0;
  // How long a session stays up after acting out its prompt; 0 exits at once.
  const exitDelayMs: (prompt: string) => number = () => 0;
  // The error message the review's <listing>-th change listing (counted
  // from 1) fails with, or null when it runs as git answers.
  const listingFailure: (listing: number) => string | null = () => null;
  return {
    actOut,
    exitDelayMs,
    listingFailure,
    // The review's change listings so far: its tracked-file `git diff`.
    listings: 0,
    issueLabels: [] as string[],
    agentPrompts: [] as string[],
    // The agent binaries `which` finds.
    installed: ['vibe'] as string[],
    // The keyring services the fake keychain lookups find.
    keyringServices: new Set<string>(),
    // gh's stderr for every issue fetch after the run's first one (the LLM
    // plan fetches), or null when they succeed.
    planFetchError: null as string | null,
    issueViews: 0,
  };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  const { promisify } = await import('node:util');
  const { fakeKeychainLookup, isKeychainLookup } = await import(
    './fake-keychain.fixture.js'
  );

  const startedProcess = () =>
    Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      unref: () => undefined,
    });

  // Stays up for the whole run, like caffeinate -w.
  const keepAwakeProcess = (): ChildProcess => {
    const child = startedProcess();
    setImmediate(() => child.emit('spawn'));
    return child as unknown as ChildProcess;
  };

  const agentProcess = (prompt: string): ChildProcess => {
    const child = startedProcess();
    setImmediate(() => {
      child.emit('spawn');
      const code = boundary.actOut(prompt);
      const exit = (): void => {
        child.stdout.end();
        child.stderr.end();
        child.emit('exit', code, null);
      };
      const delayMs = boundary.exitDelayMs(prompt);
      if (delayMs === 0) exit();
      else setTimeout(exit, delayMs);
    });
    return child as unknown as ChildProcess;
  };

  // Fails loudly on any gh call the run is not expected to make.
  const ghIssueView = (args: readonly string[]): string => {
    if (args[0] !== 'issue' || args[1] !== 'view') {
      throw new Error(`unexpected gh call: gh ${args.join(' ')}`);
    }
    boundary.issueViews += 1;
    if (boundary.planFetchError !== null && boundary.issueViews > 1) {
      throw Object.assign(new Error('Command failed: gh issue view'), {
        stderr: boundary.planFetchError,
      });
    }
    return JSON.stringify({
      number: Number(args[2]),
      title: 't',
      body: '',
      labels: boundary.issueLabels.map((name) => ({ name })),
    });
  };

  const which = (args: readonly string[]): { stdout: string; stderr: string } => {
    if (!boundary.installed.includes(String(args[0]))) {
      throw new Error(`which: ${args[0]} not found`);
    }
    return { stdout: `/usr/bin/${args[0]}\n`, stderr: '' };
  };

  const execFileAsync = promisify(actual.execFile);
  const fakeExecFileAsync = async (
    file: string,
    args: readonly string[],
    options?: object,
  ): Promise<unknown> => {
    if (file === 'gh') return { stdout: ghIssueView(args), stderr: '' };
    if (file === 'which') return which(args);
    return Reflect.apply(execFileAsync, undefined, [file, args, options]);
  };

  // The review lists the changed tracked files as `git diff <base> --name-only`.
  const isReviewListing = (file: string, args: readonly string[]): boolean =>
    file === 'git' && args[0] === 'diff' && args[2] === '--name-only';

  const execFileSync = (file: string, args: readonly string[], ...rest: unknown[]): unknown => {
    if (isReviewListing(file, args)) {
      boundary.listings += 1;
      const failure = boundary.listingFailure(boundary.listings);
      if (failure !== null) throw new Error(failure);
    }
    return Reflect.apply(actual.execFileSync, undefined, [file, args, ...rest]);
  };

  // No real agent CLI ever starts, whichever stage agent is saved.
  const agentBinaries = ['claude', 'vibe', 'codex', 'agy'];

  return {
    ...actual,
    execFile: Object.assign(actual.execFile.bind(undefined), {
      [promisify.custom]: fakeExecFileAsync,
    }),
    execFileSync,
    spawn: (command: string, ...rest: unknown[]): ChildProcess => {
      if (command === 'caffeinate') return keepAwakeProcess();
      if (isKeychainLookup(command)) {
        const args = rest[0] as string[];
        return fakeKeychainLookup(
          args,
          boundary.keyringServices,
        ) as unknown as ChildProcess;
      }
      if (!agentBinaries.includes(command)) {
        return Reflect.apply(actual.spawn, undefined, [command, ...rest]);
      }
      const args = rest[0] as string[];
      const prompt = args[args.indexOf('-p') + 1] ?? '';
      boundary.agentPrompts.push(prompt);
      return agentProcess(prompt);
    },
    spawnSync: (command: string, ...rest: unknown[]): unknown =>
      command === 'which'
        ? { status: 0 }
        : Reflect.apply(actual.spawnSync, undefined, [command, ...rest]),
  };
});

// Pins the kernel release to macOS's, so the run never sees WSL2: the fake
// above answers only spawn('caffeinate') and `which` finds every command, so
// inside WSL2 the run would otherwise start a real pwsh.exe wake holder.
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  release: () => '24.1.0',
}));

// The reviewPerspectives setting that switches every perspective off.
const allPerspectivesOff = (): Record<string, false> =>
  Object.fromEntries(reviewPerspectives().map(({ id }) => [id, false]));

describe('alreadyDone', () => {
  let dir: string;
  let previousCwd: string;

  const issue = (labels: string[] = []): Issue => ({
    number: 96,
    title: 't',
    body: '',
    labels,
    blockedBy: [],
  });

  const writeProgress = (checked: boolean): void => {
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync(
      '.yaawn/plans/yaawn-96-progress.md',
      checked ? '- [x] Step 1\n' : '- [ ] Step 1\n',
    );
  };

  const writeReviewReport = (report: string): void => {
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync('.yaawn/plans/yaawn-96-review.md', report);
  };

  // A review that ended clean in cycle 1 after the correctness review
  // raised <numbers>, with an ending stored or not.
  const writeReviewState = (numbers: number[], ended: boolean): void => {
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync(
      '.yaawn/plans/yaawn-96-review-state.json',
      JSON.stringify({
        version: 1,
        cycles: 1,
        cycle: 1,
        turns: [
          {
            perspective: 'correctness',
            cycle: 1,
            state: 'reviewed',
            parts: 1,
            blocking: numbers.length,
            nonBlocking: 0,
            applied: numbers.length,
            rejected: 0,
            numbers,
            blockingNumbers: numbers,
            fixLinesBefore: numbers.map(() => 0),
            snapshot: '0'.repeat(64),
            finished: true,
          },
        ],
        end: ended
          ? { ending: { kind: 'configured' }, cyclesRun: 1, findingsRaised: numbers.length > 0 }
          : null,
      }),
    );
  };

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-launch-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('is false when steps are checked but the review never completed', () => {
    writeProgress(true);

    expect(alreadyDone(issue())).toBe(false);
  });

  it('is true when steps are checked and the review stored its ending', () => {
    writeProgress(true);
    writeReviewReport(emptyReviewReport(96));
    writeReviewState([], true);

    expect(alreadyDone(issue())).toBe(true);
  });

  it('is false when an earlier review report has no stored review position', () => {
    writeProgress(true);
    writeReviewReport(emptyReviewReport(96));

    expect(alreadyDone(issue())).toBe(false);
  });

  it('is false when the stored review has no ending yet', () => {
    writeProgress(true);
    writeReviewReport(emptyReviewReport(96));
    writeReviewState([], false);

    expect(alreadyDone(issue())).toBe(false);
  });

  it('is false when the stored review names a finding the unparseable report lacks', () => {
    writeProgress(true);
    writeReviewReport('no verdict section');
    writeReviewState([1], true);

    expect(alreadyDone(issue())).toBe(false);
  });

  // A review that ended with every perspective switched off: no turn ran.
  const writeSwitchedOffReview = (): void => {
    writeReviewReport(emptyReviewReport(96));
    writeFileSync(
      '.yaawn/plans/yaawn-96-review-state.json',
      JSON.stringify({
        version: 1,
        cycles: 1,
        cycle: 1,
        turns: [],
        end: { ending: { kind: 'switched off' }, cyclesRun: 0, findingsRaised: false },
      }),
    );
  };

  it('is false when the review ended with every perspective switched off and one is switched on now', () => {
    writeProgress(true);
    writeSwitchedOffReview();

    expect(alreadyDone(issue())).toBe(false);
  });

  it('is true when the review ended with every perspective switched off and all still are', () => {
    writeProgress(true);
    writeSwitchedOffReview();
    // The main copy on main, whose settings switch every perspective off.
    execFileSync('git', ['init', '-q', '-b', 'main'], { stdio: 'ignore' });
    writeFileSync(
      '.yaawn/yaawn-settings.json',
      JSON.stringify({ reviewPerspectives: allPerspectivesOff() }),
    );

    expect(alreadyDone(issue())).toBe(true);
  });

  it('is true for prototypes with steps checked and no review report', () => {
    writeProgress(true);

    expect(alreadyDone(issue(['Yaawn: Prototype']))).toBe(true);
  });

  it('is false while a step is unchecked', () => {
    writeProgress(false);

    expect(alreadyDone(issue())).toBe(false);
  });
});

// Every stage runs on Vibe, the agent the boundary acts out.
const vibeStages = {
  agents: {
    implement: 'vibe',
    summarize: 'vibe',
    review: 'vibe',
    fix: 'vibe',
    verify: 'vibe',
  },
};

// The last line of target <issue>'s block in a lane result: the blocks are
// separated by a blank line before the next "#<n> " header or the run result.
const lastLineOf = (result: string, issue: number): string | undefined =>
  result
    .split(/\n\n(?=#\d+ |run result: )/)
    .find((block) => block.startsWith(`#${issue} `))
    ?.split('\n')
    .at(-1);

const conflictUnblockLine =
  '**To unblock:** merging main into the branch conflicts in shared.txt — the run aborted that merge: merge refs/remotes/origin/main into the branch again, resolve the conflicts by hand, commit the merge, then relaunch the lane';
const weakenedUnblockLine = (stage: string): string =>
  `**To unblock:** a repair weakened a test in feature.test.ts — restore its checks by hand, delete the ${stage} stage's saved repair diffs in .yaawn/plans/, then relaunch the lane`;

// A lane's review runs one session per perspective — six by default — on
// real git, so a lane takes longer than the default 5 s test timeout.
describe('run', { timeout: 30_000 }, () => {
  const commands = ['true', 'echo passing', 'exit 0'];
  const recordPath = '.yaawn/plans/yaawn-97-verify-overnight.json';
  const marker = '.yaawn/plans/command-ran';
  const assetsDir = '.yaawn/skills/yaawn-implement/assets';
  // Each stub prompt names its session kind and the file the session writes.
  const promptStubs: Record<string, string> = {
    'session-prompt.md': 'implement <target>',
    'summarize-prompt.md': 'summarize <target>',
    'review-prompt.md': 'review <chunk-report>',
    'review-whole-prompt.md': 'review-whole <whole-report>',
    'fix-prompt.md': 'fix <fix-pass> <fix-numbers>',
    'verify-fix-prompt.md': 'verify-fix <verify-step>',
    'repair-block.md': 'repair <repair-verdict>',
    'conflict-prompt.md': 'conflict <conflict-files>',
    'repair-review-prompt.md': 'repair-review <repair-review-report> <repair-diffs>',
    // Empty: the rule block adds nothing to a writing session's stub prompt.
    'installed-payload-block.md': '',
  };
  // A part report without findings, as a clean review session writes it.
  const cleanPartReport =
    '# Review: #97\n\n## Verdict\n\nblocking: 0\nfindings: 0\njudged: yes\nreviewed: all\n\nClean.\n\n## Findings\n\nNo findings.\n';
  const oneBlockingFinding = [
    '# Review: #97',
    '',
    '## Verdict',
    '',
    'blocking: 1',
    'findings: 1',
    'judged: yes',
    'reviewed: all',
    '',
    'One guard is missing.',
    '',
    '## Findings',
    '',
    '### 1. Missing guard',
    '',
    '- **Severity:** blocking',
    '',
  ].join('\n');
  // The correctness review finds the one blocking finding; every other
  // perspective's review is clean.
  const reviewOneBlockingFinding = (file: string): void =>
    writeFileSync(
      file,
      file.includes('-review-correctness-') ? oneBlockingFinding : cleanPartReport,
    );
  const isRepair = (prompt: string): boolean =>
    /\n\nrepair (\S+)$/.test(prompt.trim());
  let dir: string;
  let previousCwd: string;

  const git = (args: string[]): void => {
    execFileSync('git', args, { stdio: 'ignore' });
  };

  // No hooks and no signing: the user's git config never runs in the test.
  const commitAll = (): void => {
    git(['add', '-A']);
    git([
      '-c',
      'user.name=yaawn test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--no-verify',
      '-m',
      'base',
    ]);
  };

  const writeCommands = (list: string[]): void => {
    writeFileSync(
      suitesPath,
      `# Verification commands\n\n${list.map((command) => `- \`${command}\``).join('\n')}\n`,
    );
  };

  const readRecord = (): { outcome: string } =>
    JSON.parse(readFileSync(recordPath, 'utf-8')) as { outcome: string };

  // A summary and a clean review: the summarize session writes its summary,
  // the review session an empty report where its prompt says.
  const actLikeAgent = (prompt: string): number => {
    const [kind, file] = prompt.trim().split(/\s+/);
    if (kind === 'summarize') writeFileSync(summaryPath(97), '# Summary\n');
    if (kind === 'review') writeFileSync(file, cleanPartReport);
    if (kind === 'repair-review')
      writeFileSync(
        file,
        '# Repair review: #97\n\n## Verdict\n\nweakened: 0\n\n## Findings\n\nNo findings.\n',
      );
    return 0;
  };

  const sessionsOf = (kind: string): string[] =>
    boundary.agentPrompts.filter((prompt) => prompt.startsWith(`${kind} `));

  const saveAgents = (agents: Record<string, string>): void => {
    writeFileSync('.yaawn/yaawn-settings.json', JSON.stringify({ agents }));
  };

  const printedLines = (): string[] =>
    vi.mocked(console.log).mock.calls.map(([line]) => String(line));

  const laneResultText = (): string => readFileSync(laneResultPath(97), 'utf-8');

  // The state cell of <stage>'s row in target 97's ## Stages table.
  const stageRow = (stage: string): string | undefined => {
    const row = laneResultText()
      .split('\n')
      .find((line) => line.startsWith(`| ${stage} `));
    return row === undefined ? undefined : tableCells(row)[1];
  };

  const saveReviewSettings = (review: object): void =>
    writeFileSync(
      '.yaawn/yaawn-settings.json',
      JSON.stringify({ ...vibeStages, ...review }),
    );

  const target = (number: number, blockedBy: number[] = []): Issue => ({
    number,
    title: 't',
    body: '',
    labels: [],
    blockedBy,
  });

  const laneHandle = (): SessionHandle => ({
    laneAgent: 'vibe',
    laneIssue: 97,
    usage: new Map(),
    current: null,
    inFlight: null,
    timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
    stop: new AbortController(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
  });

  // The cause id the run hands on for target 97, and the last line of its
  // block in the lane result the run wrote.
  const handedOnCause = async (): Promise<{ id: string | null; line: string | undefined }> => {
    const outcome = await runInOrder([target(97)], laneHandle());
    reportFinalResult(97, outcome, 'vibe');
    return {
      id: targetCause(outcome.states.get(97) ?? 'pending', outcome.blockers.get(97)),
      line: lastLineOf(laneResultText(), 97),
    };
  };

  beforeEach(() => {
    boundary.issueLabels = [];
    boundary.agentPrompts = [];
    boundary.actOut = actLikeAgent;
    boundary.exitDelayMs = () => 0;
    boundary.installed = ['vibe'];
    boundary.keyringServices = new Set<string>();
    boundary.planFetchError = null;
    boundary.issueViews = 0;
    boundary.listingFailure = () => null;
    boundary.listings = 0;
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-run-'));
    process.chdir(dir);
    // Signed in through the environment, so no sign-in probe reaches the system.
    vi.stubEnv('MISTRAL_API_KEY', 'test-token');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    git(['init', '-q']);
    mkdirSync(assetsDir, { recursive: true });
    Object.entries(promptStubs).forEach(([name, prompt]) =>
      writeFileSync(`${assetsDir}/${name}`, prompt),
    );
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync('.yaawn/plans/yaawn-97-progress.md', '- [x] Step 1\n');
    writeFileSync('.yaawn/yaawn-settings.json', JSON.stringify(vibeStages));
    commitAll();
    // The implemented change the review covers.
    writeFileSync('feature.txt', 'implemented\n');
    writeCommands(commands);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    // stdin is the parent's pipe: the lane must not watch, drain, or close
    // the test runner's own.
    vi.spyOn(process.stdin, 'on').mockReturnThis();
    vi.spyOn(process.stdin, 'off').mockReturnThis();
    vi.spyOn(process.stdin, 'resume').mockReturnThis();
    vi.spyOn(process.stdin, 'destroy').mockReturnThis();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs every verification command after review and records each as passed', async () => {
    const succeeded = await run(97);

    const record = JSON.parse(
      readFileSync('.yaawn/plans/yaawn-97-verify-overnight.json', 'utf-8'),
    ) as { outcome: string; fingerprint: string; commands: string[] };
    expect(record.outcome).toBe('passed');
    expect(record.fingerprint).toMatch(/^[0-9a-f]{40,64}$/);
    expect(record.commands).toEqual(commands);
    expect([...readStepStates(97).entries()]).toEqual([
      [1, 'passed'],
      [2, 'passed'],
      [3, 'passed'],
    ]);
    expect(succeeded).toBe(true);
  });

  it('relaunches a failed verification without implementing or reviewing again', async () => {
    writeCommands([`touch ${marker}`]);
    expect(await run(97)).toBe(true);
    writeFileSync(
      recordPath,
      JSON.stringify({ ...readRecord(), outcome: 'failed' }),
    );
    rmSync(marker);
    boundary.agentPrompts = [];

    const succeeded = await run(97);

    expect(boundary.agentPrompts).toEqual([]);
    expect(existsSync(marker)).toBe(true);
    expect(readRecord().outcome).toBe('passed');
    expect(succeeded).toBe(true);
  });

  it('relaunches no stage when a passed record still matches the code', async () => {
    writeCommands([`touch ${marker}`]);
    await run(97);
    rmSync(marker);

    const succeeded = await run(97);

    expect(existsSync(marker)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it('verifies again on relaunch when the code changed after a pass', async () => {
    writeCommands([`touch ${marker}`]);
    await run(97);
    rmSync(marker);
    writeFileSync('changed.txt', 'edited after the pass\n');
    boundary.agentPrompts = [];

    await run(97);

    expect(boundary.agentPrompts).toEqual([]);
    expect(existsSync(marker)).toBe(true);
  });

  it('runs no command and writes no record for a prototype', async () => {
    boundary.issueLabels = ['Yaawn: Prototype'];
    writeCommands([`touch ${marker}`]);

    const succeeded = await run(97);

    expect(existsSync(marker)).toBe(false);
    expect(existsSync(recordPath)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it('runs as before without the commands file', async () => {
    rmSync(suitesPath);

    const succeeded = await run(97);

    expect(sessionsOf('review')).toHaveLength(6);
    expect(existsSync(recordPath)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it("reviews a small change once per perspective in list order and names the security finding's perspective in the report", async () => {
    const securityFinding = [
      '# Review: #97',
      '',
      '## Verdict',
      '',
      'blocking: 0',
      'findings: 1',
      'judged: yes',
      'reviewed: all',
      '',
      'One label is built from untrusted text.',
      '',
      '## Findings',
      '',
      '### 1. Label built from untrusted text',
      '',
      '- **Severity:** non-blocking',
      '',
    ].join('\n');
    boundary.actOut = (prompt) => {
      const [kind, file] = prompt.trim().split(/\s+/);
      if (kind === 'review' && file.includes('-review-security-'))
        writeFileSync(file, securityFinding);
      else if (kind === 'fix')
        writeFileSync(
          '.yaawn/plans/yaawn-97-progress.md',
          '- [x] Step 1\n- [x] Fix 1 — Label built from untrusted text — label built from the list\n',
        );
      else return actLikeAgent(prompt);
      return 0;
    };

    await run(97);

    const reviewLabels = (
      JSON.parse(
        readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
      ) as { sessions: { session: string }[] }
    ).sessions
      .map(({ session }) => session)
      .filter((label) => label.startsWith('review-'));
    expect({
      reviewLabels,
      namesPerspective: readFileSync('.yaawn/plans/yaawn-97-review.md', 'utf-8')
        .split('\n')
        .includes('- **Perspective:** Security & privacy'),
    }).toEqual({
      reviewLabels: [
        'review-correctness-c1-1',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ],
      namesPerspective: true,
    });
  });

  it('starts no session for a switched-off perspective and warns about an invalid review setting', async () => {
    writeFileSync(
      '.yaawn/yaawn-settings.json',
      JSON.stringify({
        ...vibeStages,
        reviewPerspectives: { security: false, accessibility: false, api: 'off' },
      }),
    );

    await run(97);

    const reviewLabels = (
      JSON.parse(
        readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
      ) as { sessions: { session: string }[] }
    ).sessions
      .map(({ session }) => session)
      .filter((label) => label.startsWith('review-'));
    expect({
      reviewLabels,
      warned: printedLines().includes(
        'WARN reviewPerspectives.api in .yaawn/yaawn-settings.json is not true or false (got "off") — keeping the perspective switched on',
      ),
    }).toEqual({
      reviewLabels: [
        'review-correctness-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-maintainability-c1-1',
      ],
      warned: true,
    });
  });

  it('skips review and fix with every perspective switched off, still verifies, and ends done', async () => {
    saveReviewSettings({ reviewPerspectives: allPerspectivesOff() });

    const succeeded = await run(97);

    expect({
      succeeded,
      reviewOrFixSessions: boundary.agentPrompts.filter((prompt) => /^(review|fix) /.test(prompt)),
      verified: readRecord().outcome,
      review: stageRow('review'),
      fix: stageRow('fix'),
    }).toEqual({
      succeeded: true,
      reviewOrFixSessions: [],
      verified: 'passed',
      review: 'not run — every perspective is switched off',
      fix: 'not run — every perspective is switched off',
    });
  });

  // Two lane runs per test: the first stops or passes, the relaunch goes on.
  describe('relaunch', { timeout: 60_000 }, () => {
    const metricsPath = '.yaawn/plans/yaawn-97-overnight-metrics.json';
    // The review sessions of the last run; none when it ran no session.
    const reviewLabels = (): string[] =>
      existsSync(metricsPath)
        ? (
            JSON.parse(readFileSync(metricsPath, 'utf-8')) as {
              sessions: { session: string }[];
            }
          ).sessions
            .map(({ session }) => session)
            .filter((label) => label.startsWith('review-'))
        : [];
    // The performance review never writes a readable report, so the review
    // gives up in the fourth perspective's turn.
    const performanceUnreadable = (prompt: string): number => {
      const [kind, file] = prompt.trim().split(/\s+/);
      if (kind === 'review' && file.includes('-review-performance-'))
        writeFileSync(file, 'no verdict here\n');
      else return actLikeAgent(prompt);
      return 0;
    };
    const fixFindingOne = (prompt: string): number => {
      const [kind, file] = prompt.trim().split(/\s+/);
      if (kind === 'review') reviewOneBlockingFinding(file);
      else if (kind === 'fix')
        writeFileSync(
          '.yaawn/plans/yaawn-97-progress.md',
          '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
        );
      else return actLikeAgent(prompt);
      return 0;
    };
    const statePath = '.yaawn/plans/yaawn-97-review-state.json';

    it("continues a review that failed in the fourth perspective's review at that perspective", async () => {
      boundary.actOut = performanceUnreadable;
      await run(97);
      boundary.actOut = actLikeAgent;

      await run(97);

      expect(reviewLabels()).toEqual([
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ]);
    });

    it('reruns only verify for a lane whose review stored its ending', async () => {
      writeCommands([`touch ${marker}`]);
      boundary.actOut = fixFindingOne;
      await run(97);
      writeFileSync(recordPath, JSON.stringify({ ...readRecord(), outcome: 'failed' }));
      rmSync(marker);
      boundary.agentPrompts = [];

      await run(97);

      expect({ prompts: boundary.agentPrompts, verified: existsSync(marker) }).toEqual({
        prompts: [],
        verified: true,
      });
    });

    it('reviews again a lane with an earlier review report and no stored position', async () => {
      await run(97);
      rmSync(statePath, { force: true });

      await run(97);

      expect(reviewLabels()).toEqual([
        'review-correctness-c1-1',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ]);
    });

    it('warns once when it reviews again a lane with an earlier review report and no stored position', async () => {
      await run(97);
      rmSync(statePath, { force: true });
      vi.mocked(console.log).mockClear();

      await run(97);

      expect(printedLines().filter((line) => line.includes('review position'))).toEqual([
        'WARN #97: an earlier review report has no stored review position — reviewing again from cycle 1',
      ]);
    });

    const progressLogPath = '.yaawn/plans/yaawn-97-progress.md';
    // The implement session works the plan step the Developer unchecked.
    const implementStepOne = (prompt: string): number => {
      if (!prompt.startsWith('implement ')) return actLikeAgent(prompt);
      writeFileSync(progressLogPath, '- [x] Step 1\n');
      return 0;
    };

    it('reviews again from cycle 1 when the implement stage redid a plan step after the review stored its ending', async () => {
      await run(97);
      writeFileSync(progressLogPath, '- [ ] Step 1\n');
      boundary.actOut = implementStepOne;

      await run(97);

      expect(reviewLabels()).toEqual([
        'review-correctness-c1-1',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ]);
    });

    it('warns once that the implement stage changed the code after the stored review', async () => {
      await run(97);
      writeFileSync(progressLogPath, '- [ ] Step 1\n');
      boundary.actOut = implementStepOne;
      vi.mocked(console.log).mockClear();

      await run(97);

      expect(printedLines().filter((line) => line.includes('changed the code'))).toEqual([
        'WARN #97: the implement stage changed the code after the stored review — reviewing again from cycle 1',
      ]);
    });

    // The correctness fix pass writes its fix step but leaves it open, and
    // its repair sessions check nothing, so the lane gives up in that fix.
    const fixStepLeftOpen = (prompt: string): number => {
      const [kind, file] = prompt.trim().split(/\s+/);
      if (kind === 'review') reviewOneBlockingFinding(file);
      else if (kind === 'fix' && !isRepair(prompt))
        writeFileSync(progressLogPath, '- [x] Step 1\n- [ ] Fix 1 — blocking — Missing guard\n');
      else if (kind !== 'fix') return actLikeAgent(prompt);
      return 0;
    };

    it('continues a fix whose step was finished by hand without a repair session', async () => {
      boundary.actOut = fixStepLeftOpen;
      await run(97);
      writeFileSync(
        progressLogPath,
        '- [x] Step 1\n- [x] Fix 1 — blocking — Missing guard — guard added by hand\n',
      );
      // The relaunched fix finds its step written and checked: it appends none.
      boundary.actOut = (prompt) => (prompt.startsWith('fix ') ? 0 : fixStepLeftOpen(prompt));
      boundary.agentPrompts = [];

      await run(97);

      expect({
        fixes: sessionsOf('fix').length,
        repairs: boundary.agentPrompts.filter(isRepair),
        ended: (JSON.parse(readFileSync(statePath, 'utf-8')) as { end: unknown }).end !== null,
      }).toEqual({ fixes: 1, repairs: [], ended: true });
    });

    const storedState = (): { end: unknown; turns: StoredTurn[] } =>
      JSON.parse(readFileSync(statePath, 'utf-8')) as { end: unknown; turns: StoredTurn[] };

    it("stores the review's position at the turn whose fix gave up", async () => {
      boundary.actOut = fixStepLeftOpen;

      const succeeded = await run(97);

      expect({
        succeeded,
        end: storedState().end,
        turns: storedState().turns.map(
          ({ perspective, cycle, state, finished }) =>
            `${perspective} c${cycle} ${state}${finished ? ' finished' : ''}`,
        ),
      }).toEqual({ succeeded: false, end: null, turns: ['correctness c1 reviewed'] });
    });

    it('fails a continued review rather than end it with nothing to review when its committed change is gone against HEAD', async () => {
      boundary.actOut = performanceUnreadable;
      await run(97);
      // The lane's work is committed; without a remote the review base is HEAD.
      commitAll();
      boundary.actOut = actLikeAgent;

      const succeeded = await run(97);

      expect({ succeeded, end: storedState().end, reviewLabels: reviewLabels() }).toEqual({
        succeeded: false,
        end: null,
        reviewLabels: [],
      });
    });

    it('hands on the review-listing-failed cause its To-unblock line names when a continued review finds its committed change gone against HEAD', async () => {
      boundary.actOut = performanceUnreadable;
      await run(97);
      commitAll();
      boundary.actOut = actLikeAgent;

      expect(await handedOnCause()).toEqual({
        id: 'review-listing-failed',
        line: '**To unblock:** the review could not list the change: the change this review saw is gone against HEAD because the remote default branch cannot be fetched — fix the cause, then relaunch the lane',
      });
    });

    // Run 1: correctness raises a finding and its fix passes; the
    // performance review gives up.
    const fixThenPerformanceUnreadable = (prompt: string): number => {
      const [kind, file] = prompt.trim().split(/\s+/);
      return kind === 'review' && file.includes('-review-performance-')
        ? performanceUnreadable(prompt)
        : fixFindingOne(prompt);
    };

    it('reads the fix row of a continued review from the fix an earlier run made', async () => {
      boundary.actOut = fixThenPerformanceUnreadable;
      await run(97);
      boundary.actOut = actLikeAgent;

      const succeeded = await run(97);

      expect({ succeeded, fix: stageRow('fix') }).toEqual({
        succeeded: true,
        // The fix wrote no Action line, so the report counts it unresolved.
        fix: 'failed — 1 unresolved',
      });
    });

    it('reads the review and fix rows from the stored turns when a lowered reviewCycles ends the review without a session', async () => {
      // Cycle 1's fix changes the file; cycle 2's correctness review gives up.
      saveReviewSettings({ reviewCycles: 2 });
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review' && file.includes('-review-correctness-c2-')) {
          writeFileSync(file, 'no verdict here\n');
          return 0;
        }
        if (kind === 'fix') writeFileSync('feature.txt', 'implemented with a guard\n');
        return fixFindingOne(prompt);
      };
      await run(97);
      saveReviewSettings({ reviewCycles: 1 });
      boundary.actOut = actLikeAgent;
      boundary.agentPrompts = [];

      const succeeded = await run(97);

      expect({
        succeeded,
        reviewSessions: sessionsOf('review'),
        review: stageRow('review'),
        fix: stageRow('fix'),
      }).toEqual({
        succeeded: true,
        reviewSessions: [],
        review: 'failed — 1 finding(s), 1 blocking; unresolved: Missing guard (not fixed)',
        fix: 'failed — 1 unresolved',
      });
    });

    it('reviews a lane whose review ended with every perspective switched off once one is switched on', async () => {
      saveReviewSettings({ reviewPerspectives: allPerspectivesOff() });
      await run(97);
      writeFileSync(recordPath, JSON.stringify({ ...readRecord(), outcome: 'failed' }));
      saveReviewSettings({});

      await run(97);

      expect(reviewLabels()).toEqual([
        'review-correctness-c1-1',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ]);
    });
  });

  // Four sessions per perspective: a lane in parts takes longer still.
  describe('a change in parts', { timeout: 60_000 }, () => {
    // Three files of 60 KB each: past the 100 KB part limit, the run packs
    // them into three parts in path order.
    const writeLargeChange = (): void =>
      ['part-a.txt', 'part-b.txt', 'part-c.txt'].forEach((name) =>
        writeFileSync(name, 'x'.repeat(60 * 1024)),
      );
    const digest = '\n## Digest\n\nAdds one part of the feature.\n';
    const nothingToJudge =
      '# Review: #97\n\n## Verdict\n\nblocking: 0\nfindings: 0\njudged: nothing\nreviewed: all\n\nNothing to judge.\n\n## Findings\n\nNo findings.\n';
    // A part session adds its digest; the whole-change session writes a
    // clean report without one where its prompt says.
    const reviewInParts =
      (partReport: (file: string) => string) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') writeFileSync(file, `${partReport(file)}${digest}`);
        else if (kind === 'review-whole') writeFileSync(file, cleanPartReport);
        else return actLikeAgent(prompt);
        return 0;
      };
    const reviewLabels = (): string[] =>
      (
        JSON.parse(
          readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
        ) as { sessions: { session: string }[] }
      ).sessions
        .map(({ session }) => session)
        .filter((label) => label.startsWith('review-'));

    it('runs three part sessions and one whole-change session per perspective in list order', async () => {
      writeLargeChange();
      boundary.actOut = reviewInParts(() => cleanPartReport);

      await run(97);

      expect(reviewLabels()).toEqual(
        [
          'correctness',
          'security',
          'api',
          'performance',
          'accessibility',
          'maintainability',
        ].flatMap((id) => [
          `review-${id}-c1-1`,
          `review-${id}-c1-2`,
          `review-${id}-c1-3`,
          `review-${id}-c1-whole`,
        ]),
      );
    });

    it('runs no whole-change pass for an on-demand perspective whose three parts had nothing to judge', async () => {
      writeLargeChange();
      boundary.actOut = reviewInParts((file) =>
        file.includes('-review-api-') ? nothingToJudge : cleanPartReport,
      );

      await run(97);

      expect(reviewLabels().filter((label) => label.startsWith('review-api-'))).toEqual([
        'review-api-c1-1',
        'review-api-c1-2',
        'review-api-c1-3',
      ]);
    });
  });

  it('stops at run start with a re-run-setup hint when a stage has no saved agent', async () => {
    const { review: _unsaved, ...agents } = vibeStages.agents;
    saveAgents(agents);

    const succeeded = await run(97);

    expect(succeeded).toBe(false);
    expect(boundary.agentPrompts).toEqual([]);
    expect(printedLines()).toContainEqual(
      expect.stringMatching(/^FAIL .*review stage.*re-run the setup/),
    );
  });

  it('stops before the review stage naming the stage and its agent when that agent is not installed', async () => {
    saveAgents({ ...vibeStages.agents, review: 'claude' });

    const succeeded = await run(97);

    const failure = 'review stage not started: agent claude not ready — claude not installed';
    expect(succeeded).toBe(false);
    expect(sessionsOf('summarize')).toHaveLength(1);
    expect(sessionsOf('review')).toEqual([]);
    expect(printedLines()).not.toContain('yaawn-stage: 97 review');
    expect(printedLines()).toContain(`FAIL ${failure}`);
    expect(lastLineOf(laneResultText(), 97)).toBe(
      "**To unblock:** the review stage's agent claude is not ready — install it or log in to it again, then relaunch the lane",
    );
  });

  it("hands on the agent-not-ready cause its To-unblock line names when a stage's agent is not installed", async () => {
    saveAgents({ ...vibeStages.agents, review: 'claude' });

    expect(await handedOnCause()).toEqual({
      id: 'agent-not-ready',
      line: "**To unblock:** the review stage's agent claude is not ready — install it or log in to it again, then relaunch the lane",
    });
  });

  describe('a vibe signed in only through its subscription login', () => {
    let vibeHome: string;

    beforeEach(() => {
      vibeHome = mkdtempSync(path.join(tmpdir(), 'yaawn-vibe-home-'));
      vi.stubEnv('VIBE_HOME', vibeHome);
      // hasEnvValue treats an empty value as unset: no API-key signal.
      vi.stubEnv('MISTRAL_API_KEY', '');
    });

    afterEach(() => {
      rmSync(vibeHome, { recursive: true, force: true });
    });

    it('starts every stage when the sign-in file names the oidc mechanism', async () => {
      writeFileSync(
        path.join(vibeHome, 'auth_mechanism.json'),
        JSON.stringify({ mechanism: 'oidc' }),
      );

      const succeeded = await run(97);

      expect({
        succeeded,
        failures: printedLines().filter((line) => line.startsWith('FAIL ')),
      }).toEqual({ succeeded: true, failures: [] });
    });
  });

  describe('implement repairs', () => {
    const progressPath = '.yaawn/plans/yaawn-97-progress.md';
    // The repair block stub is "repair <repair-verdict>": appended to the
    // implement prompt, it marks a repair session and names its verdict file.
    const repairVerdictOf = (prompt: string): string | null =>
      /\n\nrepair (\S+)$/.exec(prompt.trim())?.[1] ?? null;

    // Implement sessions leave Step 1 unchecked; a repair session does
    // <repair> instead.
    const stuckUntilRepaired =
      (repair: (verdictPath: string) => void) =>
      (prompt: string): number => {
        const verdictPath = repairVerdictOf(prompt);
        if (prompt.startsWith('implement ') && verdictPath !== null)
          repair(verdictPath);
        return actLikeAgent(prompt);
      };

    const repairSessions = (): string[] =>
      sessionsOf('implement').filter((prompt) => repairVerdictOf(prompt) !== null);

    const checkStepOnRepair = stuckUntilRepaired(() =>
      writeFileSync(progressPath, '- [x] Step 1\n'),
    );

    beforeEach(() => {
      writeFileSync(progressPath, '- [ ] Step 1\n');
    });

    it('repairs a plan step a session left unchecked and ends the implement stage passed', async () => {
      boundary.actOut = checkStepOnRepair;

      const succeeded = await run(97);

      expect(succeeded).toBe(true);
    });

    it('runs one repair session on a plan step a session left unchecked', async () => {
      boundary.actOut = checkStepOnRepair;

      await run(97);

      expect(repairSessions()).toHaveLength(1);
    });

    it('leaves the plan step checked that its repair session checked', async () => {
      boundary.actOut = checkStepOnRepair;

      await run(97);

      expect(readFileSync(progressPath, 'utf-8')).toContain('- [x] Step 1');
    });

    it('runs a repair session on a plan step whose session checked it and then ran past the session timeout', async () => {
      boundary.actOut = (prompt) => {
        if (prompt.startsWith('implement ') && repairVerdictOf(prompt) === null)
          writeFileSync(progressPath, '- [x] Step 1\n');
        return actLikeAgent(prompt);
      };
      boundary.exitDelayMs = (prompt) =>
        prompt.startsWith('implement ') && repairVerdictOf(prompt) === null
          ? 1_500
          : 0;
      const handle: SessionHandle = {
        ...laneHandle(),
        timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 500 },
      };

      await runInOrder([target(97)], handle);

      expect(repairSessions()).toHaveLength(1);
    });

    it("skips the lane's next target after an implement repair reports an outside cause", async () => {
      boundary.actOut = stuckUntilRepaired((verdictPath) =>
        writeFileSync(verdictPath, 'outside: expired login\n'),
      );

      const outcome = await runInOrder([target(97), target(98)], laneHandle());

      expect(outcome.states.get(98)).toBe('skipped');
    });

    it('names a repair outside the issue in the lane result', async () => {
      boundary.actOut = stuckUntilRepaired((verdictPath) => {
        writeFileSync(
          verdictPath,
          'repaired\nout-of-issue: fixed a test that depended on the system language\n',
        );
        writeFileSync(progressPath, '- [x] Step 1\n');
      });

      await run(97);

      expect(readFileSync(laneResultPath(97), 'utf-8')).toContain(
        '- Also repaired outside this issue: fixed a test that depended on the system language',
      );
    });

    it('names the files a repair changed outside Files to Change when its verdict names none', async () => {
      boundary.actOut = stuckUntilRepaired(() => {
        writeFileSync('other.ts', 'export {};\n');
        writeFileSync(progressPath, '- [x] Step 1\n');
      });

      await run(97);

      expect(readFileSync(laneResultPath(97), 'utf-8')).toContain(
        '- Also repaired outside this issue: other.ts',
      );
    });

    it('gives up on a plan step after 2 repair sessions in a row that check nothing', async () => {
      boundary.actOut = stuckUntilRepaired(() => undefined);

      await run(97);

      expect(sessionsOf('implement')).toHaveLength(3);
    });

    it("ends the lane result with the plan step's To-unblock line after giving up on it", async () => {
      boundary.actOut = stuckUntilRepaired(() => undefined);

      await run(97);

      expect(lastLineOf(laneResultText(), 97)).toBe(
        '**To unblock:** plan step 1 is still unchecked — finish it by hand, then relaunch the lane',
      );
    });

    it('hands on the gave-up cause its To-unblock line names after giving up on a plan step', async () => {
      boundary.actOut = stuckUntilRepaired(() => undefined);

      expect(await handedOnCause()).toEqual({
        id: 'gave-up',
        line: '**To unblock:** plan step 1 is still unchecked — finish it by hand, then relaunch the lane',
      });
    });

    it("hands on the gh-login cause its To-unblock line names when gh's login expired", async () => {
      boundary.planFetchError =
        "the token for github.com has expired; please run 'gh auth login' to re-authenticate";
      boundary.issueViews = 1;

      expect(await handedOnCause()).toEqual({
        id: 'gh-login',
        line: '**To unblock:** gh login expired — re-authentication needed: run `gh auth login` on this machine, then relaunch the run',
      });
    });

    it("skips the lane's next target after an outside cause and ends both results with the same To-unblock line", async () => {
      boundary.planFetchError =
        "the token for github.com has expired; please run 'gh auth login' to re-authenticate";
      // runInOrder resolves no targets: every plan fetch fails.
      boundary.issueViews = 1;
      const unblock =
        '**To unblock:** gh login expired — re-authentication needed: run `gh auth login` on this machine, then relaunch the run';

      const outcome = await runInOrder([target(97), target(98)], laneHandle());
      reportFinalResult(97, outcome, 'vibe');

      const result = laneResultText();
      expect({
        second: outcome.states.get(98),
        firstEnd: lastLineOf(result, 97),
        secondEnd: lastLineOf(result, 98),
      }).toEqual({ second: 'skipped', firstEnd: unblock, secondEnd: unblock });
    });

    it("stops at once with a gh re-authentication line when the plan fetch finds gh's login expired", async () => {
      boundary.planFetchError =
        "the token for github.com has expired; please run 'gh auth login' to re-authenticate";
      boundary.actOut = stuckUntilRepaired(() => undefined);

      const succeeded = await run(97);

      expect({
        succeeded,
        implementSessions: sessionsOf('implement').length,
        reauthLine: readFileSync(laneResultPath(97), 'utf-8').includes(
          're-authentication needed: run `gh auth login` on this machine, then relaunch the run',
        ),
      }).toEqual({ succeeded: false, implementSessions: 0, reauthLine: true });
    });

    it('fails at once naming the plan step when a repair session reports it blocked', async () => {
      boundary.actOut = stuckUntilRepaired((verdictPath) =>
        writeFileSync(verdictPath, 'blocked: the plan names a missing API\n'),
      );

      await run(97);

      expect(readFileSync(laneResultPath(97), 'utf-8')).toContain(
        'plan step 1 cannot pass — rework the plan',
      );
    });

    it('fails the target on a yaawn defect a repair reports, without another repair, and still runs the next target', async () => {
      const defectFile = '.yaawn/skills/yaawn-implement/SKILL.md';
      const symptom = 'step 3 names a helper script that does not exist';
      boundary.actOut = stuckUntilRepaired((verdictPath) =>
        writeFileSync(
          verdictPath,
          `outside: yaawn defect\nyaawn-defect: ${defectFile} — ${symptom}\n`,
        ),
      );
      // Target 98's plan step is checked: it needs no repair of its own.
      writeFileSync('.yaawn/plans/yaawn-98-progress.md', '- [x] Step 1\n');

      const outcome = await runInOrder([target(97), target(98)], laneHandle());
      reportFinalResult(97, outcome, 'vibe');

      const result = laneResultText();
      expect({
        cause: targetCause(outcome.states.get(97) ?? 'pending', outcome.blockers.get(97)),
        repairs: repairSessions().length,
        second: outcome.states.get(98),
        defects: result.includes(`**yaawn defects:**\n- \`${defectFile}\` — ${symptom}`),
        unblock: lastLineOf(result, 97),
      }).toEqual({
        cause: 'yaawn-defect',
        repairs: 1,
        second: 'done',
        defects: true,
        unblock: expect.stringMatching(
          /^\*\*To unblock:\*\* .+ — report the yaawn defects listed above to yaawn, update yaawn once fixed, then relaunch the lane$/,
        ),
      });
    });

    describe('unblock marker', () => {
      const unblockLines = (): string[] =>
        printedLines().filter((line) => line.startsWith('yaawn-unblock: '));

      it("announces the failed target's own To-unblock text", async () => {
        boundary.actOut = stuckUntilRepaired(() => undefined);

        await run(97);

        expect(unblockLines()).toEqual([
          'yaawn-unblock: 97 plan step 1 is still unchecked — finish it by hand, then relaunch the lane',
        ]);
      });

      it('announces the blocker before the lane prints its final result', async () => {
        boundary.actOut = stuckUntilRepaired(() => undefined);

        await run(97);

        const lines = printedLines();
        const marker = lines.findIndex((line) => line.startsWith('yaawn-unblock: 97 '));
        const finalResult = lines.findIndex((line) => line.startsWith('\n--- summary'));
        expect({ announced: marker >= 0, beforeResult: marker < finalResult }).toEqual({
          announced: true,
          beforeResult: true,
        });
      });

      it('announces only the blocker that stopped the lane when the skipped targets carry it too', async () => {
        boundary.planFetchError =
          "the token for github.com has expired; please run 'gh auth login' to re-authenticate";
        boundary.issueViews = 1;

        await runInOrder([target(97), target(98)], laneHandle());

        expect(unblockLines()).toEqual([
          'yaawn-unblock: 97 gh login expired — re-authentication needed: run `gh auth login` on this machine, then relaunch the run',
        ]);
      });

      it('announces no blocker when every target is done', async () => {
        boundary.actOut = checkStepOnRepair;

        await run(97);

        expect(unblockLines()).toEqual([]);
      });
    });
  });

  describe('review repairs', () => {
    // A review session's prompt is the stub "review <chunk-report>"; a rerun
    // gets the failure reason appended after it.
    const isRerun = (prompt: string): boolean => prompt.trim().includes('\n');
    const reviewOnly =
      (review: (prompt: string, file: string) => void) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind !== 'review') return actLikeAgent(prompt);
        review(prompt, file);
        return 0;
      };

    it('reruns a chunk whose report is unreadable and ends the review stage passed', async () => {
      boundary.actOut = reviewOnly((prompt, file) =>
        writeFileSync(
          file,
          isRerun(prompt) ? cleanPartReport : 'no verdict here\n',
        ),
      );

      const succeeded = await run(97);

      // Each of the six perspectives: its chunk session, then one rerun.
      expect(sessionsOf('review')).toHaveLength(12);
      expect(sessionsOf('review')[1]).toContain('no ## Verdict section');
      expect(succeeded).toBe(true);
    });

    it('restores the tree a chunk session changed and reruns the chunk', async () => {
      boundary.actOut = reviewOnly((prompt, file) => {
        if (!isRerun(prompt)) writeFileSync('feature.txt', 'rewritten\n');
        writeFileSync(file, cleanPartReport);
      });

      const succeeded = await run(97);

      expect(readFileSync('feature.txt', 'utf-8')).toBe('implemented\n');
      // Each of the six perspectives: its chunk session, then one rerun.
      expect(sessionsOf('review')).toHaveLength(12);
      expect(succeeded).toBe(true);
    });

    it('gives up on a chunk after 2 reruns in a row without a readable report', async () => {
      boundary.actOut = reviewOnly((_prompt, file) =>
        writeFileSync(file, 'no verdict here\n'),
      );

      const succeeded = await run(97);

      expect(sessionsOf('review')).toHaveLength(3);
      expect(succeeded).toBe(false);
    });
  });

  describe('fix repairs', () => {
    const progressPath = '.yaawn/plans/yaawn-97-progress.md';

    // The review finds one blocking finding; the blocking fix pass adds its
    // fix step unchecked, and a fix repair session does <repair>.
    const fixStuckUntilRepaired =
      (repair: (verdictPath: string) => void) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind !== 'fix') return actLikeAgent(prompt);
        else if (isRepair(prompt))
          repair(/\n\nrepair (\S+)$/.exec(prompt.trim())?.[1] ?? '');
        else
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [ ] Fix 1 — blocking — Missing guard (`feature.txt:1`)\n',
          );
        return 0;
      };

    it('repairs a fix step the fix pass left unchecked and ends the fix stage passed', async () => {
      boundary.actOut = fixStuckUntilRepaired(() =>
        writeFileSync(
          progressPath,
          '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
        ),
      );

      const succeeded = await run(97);

      expect(sessionsOf('fix')).toHaveLength(2);
      expect(succeeded).toBe(true);
    });

    it('runs a repair session when the fix pass wrote no fix step for its finding', async () => {
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind === 'fix' && isRepair(prompt))
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
          );
        else if (kind !== 'fix') return actLikeAgent(prompt);
        return 0;
      };

      await run(97);

      expect(sessionsOf('fix')).toHaveLength(2);
    });

    it('runs a repair session on a fix pass that checked its fix step and then ran past the session timeout', async () => {
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind !== 'fix') return actLikeAgent(prompt);
        else
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
          );
        return 0;
      };
      boundary.exitDelayMs = (prompt) =>
        prompt.startsWith('fix ') && !isRepair(prompt) ? 1_500 : 0;
      const handle: SessionHandle = {
        ...laneHandle(),
        timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 500 },
      };

      await runInOrder([target(97)], handle);

      expect(sessionsOf('fix')).toHaveLength(2);
    });

    it('runs a repair session, told why, on a fix pass that checked its step but left the review report unreadable', async () => {
      const reportPath = '.yaawn/plans/yaawn-97-review.md';
      // The repair block names the failure, so the test can read it.
      writeFileSync(`${assetsDir}/repair-block.md`, '<repair-failure>\n\nrepair <repair-verdict>');
      let report = '';
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind !== 'fix') return actLikeAgent(prompt);
        else if (isRepair(prompt)) writeFileSync(reportPath, report);
        else {
          report = readFileSync(reportPath, 'utf-8');
          writeFileSync(progressPath, '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n');
          writeFileSync(reportPath, 'no verdict here\n');
        }
        return 0;
      };

      const succeeded = await run(97);

      const repairs = sessionsOf('fix').filter(isRepair);
      expect({
        succeeded,
        repairs: repairs.length,
        toldWhy: repairs.every((prompt) =>
          prompt.includes('the blocking fix pass left the review report unreadable'),
        ),
      }).toEqual({ succeeded: true, repairs: 1, toldWhy: true });
    });

    it('gives up on a fix step after 2 repair sessions in a row that check nothing', async () => {
      boundary.actOut = fixStuckUntilRepaired(() => undefined);

      const succeeded = await run(97);

      expect(sessionsOf('fix')).toHaveLength(3);
      expect(succeeded).toBe(false);
    });

    it('fails at once naming the fix step when a repair session reports it blocked', async () => {
      boundary.actOut = fixStuckUntilRepaired((verdictPath) =>
        writeFileSync(
          verdictPath,
          'blocked: the finding contradicts the plan\n',
        ),
      );

      await run(97);

      expect(sessionsOf('fix')).toHaveLength(2);
      expect(readFileSync(laneResultPath(97), 'utf-8')).toContain(
        'fix step 1 cannot pass — rework the plan',
      );
    });
  });

  describe('fix after every perspective', () => {
    const progressPath = '.yaawn/plans/yaawn-97-progress.md';
    const reversingFinding = [
      '# Review: #97',
      '',
      '## Verdict',
      '',
      'blocking: 0',
      'findings: 1',
      'judged: yes',
      'reviewed: all',
      '',
      'The new guard leaks which inputs exist.',
      '',
      '## Findings',
      '',
      '### 1. Remove the guard the correctness fix added',
      '',
      '- **Severity:** non-blocking',
      '',
    ].join('\n');
    // A fix session appends a new checked fix-step for every number its
    // prompt names.
    const fixEveryNumber = (prompt: string): void => {
      const lines = [...prompt.matchAll(/#(\d+)/g)].map(
        ([, number]) => `- [x] Fix ${number} — finding ${number} — done\n`,
      );
      writeFileSync(
        progressPath,
        `${readFileSync(progressPath, 'utf-8')}${lines.join('')}`,
      );
    };
    const actingOut =
      (review: (file: string) => void) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') review(file);
        else if (kind === 'fix') fixEveryNumber(prompt);
        else return actLikeAgent(prompt);
        return 0;
      };
    const reviewOrFixLabels = (): string[] =>
      (
        JSON.parse(
          readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
        ) as { sessions: { session: string }[] }
      ).sessions
        .map(({ session }) => session)
        .filter((label) => /^(review|fix)-/.test(label));

    it("the next perspective's review starts only after the previous fix", async () => {
      boundary.actOut = actingOut(reviewOneBlockingFinding);

      await run(97);

      expect(reviewOrFixLabels()).toEqual([
        'review-correctness-c1-1',
        'fix-correctness-c1-blocking',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
      ]);
    });

    it('reviews again in cycle 2 what a cycle-1 fix changed, while the perspectives that saw the fix sit out', async () => {
      saveReviewSettings({ reviewCycles: 2 });
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review' && file.includes('-review-correctness-c1-'))
          reviewOneBlockingFinding(file);
        else if (kind === 'review') writeFileSync(file, cleanPartReport);
        else if (kind === 'fix') {
          fixEveryNumber(prompt);
          writeFileSync('feature.txt', 'implemented with a guard\n');
        } else return actLikeAgent(prompt);
        return 0;
      };

      await run(97);

      expect(reviewOrFixLabels()).toEqual([
        'review-correctness-c1-1',
        'fix-correctness-c1-blocking',
        'review-security-c1-1',
        'review-api-c1-1',
        'review-performance-c1-1',
        'review-accessibility-c1-1',
        'review-maintainability-c1-1',
        'review-correctness-c2-1',
      ]);
    });

    it('hands a finding that reverses an earlier fix to the fix like any other', async () => {
      // Correctness raises one blocking finding; security raises a new one
      // that undoes correctness's fix; every other perspective is clean.
      boundary.actOut = actingOut((file) =>
        file.includes('-review-correctness-')
          ? reviewOneBlockingFinding(file)
          : writeFileSync(
              file,
              file.includes('-review-security-') ? reversingFinding : cleanPartReport,
            ),
      );

      await run(97);

      expect(sessionsOf('fix')).toEqual(['fix blocking #1', 'fix non-blocking #2']);
    });
  });

  describe('repair review', () => {
    const progressPath = '.yaawn/plans/yaawn-97-progress.md';
    const testFile = 'feature.test.ts';
    const strictTest = 'expect(guard()).toBe(true);\n';
    const looseTest = 'expect(guard()).toBeDefined();\n';
    const isRerun = (prompt: string): boolean => prompt.includes('runs again');
    const laneResult = (): string => readFileSync(laneResultPath(97), 'utf-8');

    const repairReviewReport = (weakened: string[]): string =>
      [
        '# Repair review: #97',
        '',
        '## Verdict',
        '',
        `weakened: ${weakened.length}`,
        '',
        'The repairs were checked.',
        '',
        '## Findings',
        '',
        ...(weakened.length === 0
          ? ['No findings.']
          : weakened.flatMap((file, index) => [
              `### ${index + 1}. Assertion loosened`,
              '',
              `- **Test file:** \`${file}\``,
              '- **Repair diff:** `.yaawn/plans/yaawn-97-fix-repair-1.diff`',
              '- **What was weakened:** toBe became toBeDefined',
              '',
            ])),
      ].join('\n');

    // Reads every saved repair diff its prompt lists, as a reviewer would,
    // and reports the test file whose assertion a repair loosened.
    const reviewingDiffs = (prompt: string, report: string): void => {
      const diffs = [...prompt.matchAll(/`([^`]+\.diff)`/g)].map(
        ([, diff]) => diff,
      );
      const weakened = diffs.some((diff) =>
        readFileSync(diff, 'utf-8').includes(`-${strictTest}`),
      );
      writeFileSync(report, repairReviewReport(weakened ? [testFile] : []));
    };

    // The review finds one blocking finding; the blocking fix pass leaves
    // its fix step unchecked, a fix repair session checks it and does
    // <repair>, and the repair review does <review>.
    const fixRepairedWith =
      (
        repair: () => void,
        review: (prompt: string, report: string) => void = reviewingDiffs,
      ) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind === 'repair-review') review(prompt, file);
        else if (kind !== 'fix') return actLikeAgent(prompt);
        else if (isRepair(prompt)) {
          repair();
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
          );
        } else
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [ ] Fix 1 — blocking — Missing guard (`feature.txt:1`)\n',
          );
        return 0;
      };

    const loosenTest = (): void => writeFileSync(testFile, looseTest);
    const fixGuard = (): void => writeFileSync('feature.txt', 'guarded\n');

    // The strict test is committed; the implemented change stays uncommitted
    // for the review to cover.
    beforeEach(() => {
      writeFileSync(testFile, strictTest);
      git(['add', testFile]);
      git([
        '-c',
        'user.name=yaawn test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-q',
        '--no-verify',
        '-m',
        'strict test',
      ]);
    });

    it('fails the lane naming the test file when a fix repair weakened a test', async () => {
      boundary.actOut = fixRepairedWith(loosenTest);

      const succeeded = await run(97);

      expect({
        succeeded,
        unblockLine: lastLineOf(laneResult(), 97),
      }).toEqual({ succeeded: false, unblockLine: weakenedUnblockLine('fix') });
    });

    it('hands on the weakened-test cause its To-unblock line names when a fix repair weakened a test', async () => {
      boundary.actOut = fixRepairedWith(loosenTest);

      expect(await handedOnCause()).toEqual({
        id: 'weakened-test',
        line: weakenedUnblockLine('fix'),
      });
    });

    it('passes the lane after one repair review when the fix repair weakened no test', async () => {
      boundary.actOut = fixRepairedWith(fixGuard);

      const succeeded = await run(97);

      expect({
        succeeded,
        repairReviews: sessionsOf('repair-review').length,
      }).toEqual({ succeeded: true, repairReviews: 1 });
    });

    it("gives the repair review the fix stage's saved repair diff", async () => {
      boundary.actOut = fixRepairedWith(fixGuard);

      await run(97);

      expect(sessionsOf('repair-review')).toEqual([
        'repair-review .yaawn/plans/yaawn-97-fix-correctness-c1-repair-review.md - `.yaawn/plans/yaawn-97-fix-repair-1.diff`',
      ]);
    });

    // The review finds one blocking finding the blocking fix pass checks at
    // once: the fix stage needs no repair session.
    const fixedWithoutRepair = (prompt: string): number => {
      const [kind, file] = prompt.trim().split(/\s+/);
      if (kind === 'review') reviewOneBlockingFinding(file);
      else if (kind === 'repair-review') reviewingDiffs(prompt, file);
      else if (kind === 'fix')
        writeFileSync(
          progressPath,
          '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
        );
      else return actLikeAgent(prompt);
      return 0;
    };
    const earlierDiff = '.yaawn/plans/yaawn-97-fix-repair-7.diff';

    it('starts no repair review when the fix stage needed no repair and no earlier repair is left', async () => {
      boundary.actOut = fixedWithoutRepair;

      const succeeded = await run(97);

      expect({
        succeeded,
        repairReviews: sessionsOf('repair-review'),
      }).toEqual({ succeeded: true, repairReviews: [] });
    });

    it('fails the lane on relaunch when a fix repair an earlier run left unreviewed weakened a test', async () => {
      writeFileSync(earlierDiff, `-${strictTest}+${looseTest}`);
      boundary.actOut = fixedWithoutRepair;

      const succeeded = await run(97);

      expect({
        succeeded,
        unblockLine: lastLineOf(laneResult(), 97),
      }).toEqual({ succeeded: false, unblockLine: weakenedUnblockLine('fix') });
    });

    it('gives the repair review the fix repairs an earlier run left unreviewed', async () => {
      writeFileSync(earlierDiff, '+guarded\n');
      boundary.actOut = fixedWithoutRepair;

      await run(97);

      expect(sessionsOf('repair-review')).toEqual([
        'repair-review .yaawn/plans/yaawn-97-fix-correctness-c1-repair-review.md - `.yaawn/plans/yaawn-97-fix-earlier-repairs.diff`',
      ]);
    });

    it("removes the earlier run's fix repair diffs once their repair review passed", async () => {
      writeFileSync(earlierDiff, '+guarded\n');
      boundary.actOut = fixedWithoutRepair;

      await run(97);

      expect(
        [earlierDiff, '.yaawn/plans/yaawn-97-fix-earlier-repairs.diff'].filter(
          (diff) => existsSync(diff),
        ),
      ).toEqual([]);
    });

    it("fails the lane without a repair review when a later fix repair deleted an earlier repair's saved diff", async () => {
      let repairs = 0;
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind === 'repair-review') reviewingDiffs(prompt, file);
        else if (kind !== 'fix') return actLikeAgent(prompt);
        else if (!isRepair(prompt))
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [ ] Fix 1 — blocking — Missing guard (`feature.txt:1`)\n',
          );
        else if (++repairs === 2) {
          rmSync('.yaawn/plans/yaawn-97-fix-repair-1.diff', { force: true });
          fixGuard();
          writeFileSync(
            progressPath,
            '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
          );
        }
        return 0;
      };

      const succeeded = await run(97);

      expect({
        succeeded,
        repairReviews: sessionsOf('repair-review'),
      }).toEqual({ succeeded: false, repairReviews: [] });
    });

    it('reruns a repair review whose report is unreadable, told why, and passes the lane', async () => {
      boundary.actOut = fixRepairedWith(fixGuard, (prompt, report) =>
        isRerun(prompt)
          ? reviewingDiffs(prompt, report)
          : writeFileSync(report, 'no verdict here\n'),
      );

      const succeeded = await run(97);

      const [, rerun = ''] = sessionsOf('repair-review');
      expect({
        succeeded,
        repairReviews: sessionsOf('repair-review').length,
        heading: rerun.includes('## Why this repair review runs again'),
        reason: rerun.includes('no weakened: N line under ## Verdict'),
      }).toEqual({
        succeeded: true,
        repairReviews: 2,
        heading: true,
        reason: true,
      });
    });

    it("records the correctness fix's repair review and its rerun as fix-correctness-c1-repair-review and its retry 1", async () => {
      boundary.actOut = fixRepairedWith(fixGuard, (prompt, report) =>
        isRerun(prompt)
          ? reviewingDiffs(prompt, report)
          : writeFileSync(report, 'no verdict here\n'),
      );

      await run(97);

      const labels = (
        JSON.parse(
          readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
        ) as { sessions: { session: string }[] }
      ).sessions
        .map(({ session }) => session)
        .filter((label) => label.includes('repair-review'));
      expect(labels).toEqual([
        'fix-correctness-c1-repair-review',
        'fix-correctness-c1-repair-review retry 1',
      ]);
    });

    it('fails the lane after 2 reruns in a row without a readable repair review report', async () => {
      boundary.actOut = fixRepairedWith(fixGuard, (_prompt, report) =>
        writeFileSync(report, 'no verdict here\n'),
      );

      const succeeded = await run(97);

      expect({
        succeeded,
        repairReviews: sessionsOf('repair-review').length,
        unblockLine: lastLineOf(laneResult(), 97),
      }).toEqual({
        succeeded: false,
        repairReviews: 3,
        unblockLine:
          "**To unblock:** the fix stage's repair review has no readable report — check the review agent's output in the session log, then relaunch the lane",
      });
    });

    it('drops the report of a repair review that changed the working tree, restores the tree, and reruns it', async () => {
      boundary.actOut = fixRepairedWith(fixGuard, (prompt, report) => {
        if (!isRerun(prompt)) writeFileSync('feature.txt', 'rewritten\n');
        reviewingDiffs(prompt, report);
      });

      const succeeded = await run(97);

      expect({
        succeeded,
        feature: readFileSync('feature.txt', 'utf-8'),
        repairReviews: sessionsOf('repair-review').length,
      }).toEqual({ succeeded: true, feature: 'guarded\n', repairReviews: 2 });
    });

    it('fails the verification and records it failed when a verify repair weakened a test', async () => {
      writeCommands(['test -f fixed.txt']);
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'repair-review') reviewingDiffs(prompt, file);
        else if (kind === 'verify-fix') {
          writeFileSync('fixed.txt', 'fixed\n');
          loosenTest();
        } else return actLikeAgent(prompt);
        return 0;
      };

      const succeeded = await run(97);

      expect({
        succeeded,
        outcome: readRecord().outcome,
        unblockLine: lastLineOf(laneResult(), 97),
      }).toEqual({
        succeeded: false,
        outcome: 'failed',
        unblockLine: weakenedUnblockLine('verify'),
      });
    });
  });

  // Conflict sessions run under the repair guard — before the first try and
  // again after a failed one — so these lanes take longer than most: each
  // test runs some 500 git processes against a cloned remote, as long as the
  // other git-heavy blocks here.
  describe('behind main', { timeout: 60_000 }, () => {
    const branch = 'yaawn/97-behind-main';
    const identity = [
      '-c',
      'user.name=yaawn test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
    ];
    let root: string;
    let remote: string;
    let worktree: string;

    const gitOut = (args: string[]): string =>
      execFileSync('git', args, {
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();

    const commitIn = (repo: string, message: string): void => {
      gitOut(['-C', repo, 'add', '-A']);
      gitOut([
        ...identity,
        '-C',
        repo,
        'commit',
        '-q',
        '--no-verify',
        '-m',
        message,
      ]);
    };

    // Someone else pushes <content> to <file> on the remote main.
    const mainMovesAhead = (file: string, content: string): void => {
      const other = path.join(root, 'other');
      gitOut(['clone', '-q', '-b', 'main', remote, other]);
      gitOut(['-C', other, 'config', 'core.hooksPath', path.join(root, 'no-hooks')]);
      writeFileSync(path.join(other, file), content);
      commitIn(other, 'fix on main');
      gitOut(['-C', other, 'push', '-q', 'origin', 'main']);
    };

    // The lane's own commit on its branch.
    const laneCommits = (files: Record<string, string>): void => {
      Object.entries(files).forEach(([file, content]) =>
        writeFileSync(file, content),
      );
      commitIn('.', 'own work');
    };

    const commits = (): string[] => gitOut(['rev-list', 'HEAD']).split('\n');

    const mergeInProgress = (): boolean =>
      existsSync(path.resolve(gitOut(['rev-parse', '--git-path', 'MERGE_HEAD'])));

    const parentsOfHead = (): number =>
      gitOut(['log', '-1', '--format=%P']).split(' ').length;

    const holdsMain = (): boolean => {
      try {
        gitOut(['merge-base', '--is-ancestor', 'refs/remotes/origin/main', 'HEAD']);
        return true;
      } catch {
        return false;
      }
    };

    const sessionLabels = (): string[] =>
      (
        JSON.parse(
          readFileSync('.yaawn/plans/yaawn-97-overnight-metrics.json', 'utf-8'),
        ) as { sessions: { session: string }[] }
      ).sessions.map(({ session }) => session);

    // A conflict session's prompt is the stub "conflict <conflict-files>",
    // one conflicted file per line as a JSON string; it does <resolve> with
    // each of them.
    const resolvingConflicts =
      (resolve: (file: string) => void) =>
      (prompt: string): number => {
        if (!prompt.startsWith('conflict ')) return actLikeAgent(prompt);
        prompt
          .trim()
          .slice('conflict '.length)
          .split('\n')
          .map((line) => JSON.parse(line) as string)
          .forEach(resolve);
        return 0;
      };

    // The main copy holds main with an upstream on a bare remote whose HEAD
    // names main; the lane runs in its own worktree on the issue branch.
    beforeEach(() => {
      writeFileSync('shared.txt', 'base\n');
      commitAll();
      git(['branch', '-M', 'main']);
      root = mkdtempSync(path.join(tmpdir(), 'yaawn-behind-main-'));
      mkdirSync(path.join(root, 'no-hooks'));
      remote = path.join(root, 'origin.git');
      git(['config', 'user.name', 'yaawn test']);
      git(['config', 'user.email', 'test@example.invalid']);
      git(['config', 'commit.gpgsign', 'false']);
      git(['config', 'core.hooksPath', path.join(root, 'no-hooks')]);
      git(['init', '-q', '--bare', remote]);
      git(['--git-dir', remote, 'symbolic-ref', 'HEAD', 'refs/heads/main']);
      git(['remote', 'add', 'origin', remote]);
      git(['push', '-q', '-u', 'origin', 'main']);
      worktree = path.join(root, 'yaawn-97-behind-main');
      git(['worktree', 'add', '-q', '-b', branch, worktree]);
      process.chdir(worktree);
    });

    afterEach(() => {
      process.chdir(previousCwd);
      rmSync(root, { recursive: true, force: true });
    });

    it("merges main and passes a verification main already fixed, without a repair session and with the branch's own commits unchanged", async () => {
      laneCommits({ 'own.txt': 'own work\n' });
      writeCommands(['test -f fix.txt']);
      commitIn('.', 'verification command');
      const ownCommits = commits();
      mainMovesAhead('fix.txt', 'fixed\n');

      const succeeded = await run(97);

      const after = commits();
      expect({
        succeeded,
        verifyFixSessions: sessionsOf('verify-fix'),
        ownCommitsKept: ownCommits.every((commit) => after.includes(commit)),
        holdsMain: holdsMain(),
      }).toEqual({
        succeeded: true,
        verifyFixSessions: [],
        ownCommitsKept: true,
        holdsMain: true,
      });
    });

    it('lets one conflict session resolve a conflict with main, commits the merge, and passes the stage', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['grep -q theirs shared.txt']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts((file) =>
        writeFileSync(file, 'ours\ntheirs\n'),
      );

      const succeeded = await run(97);

      expect({
        succeeded,
        conflictSessions: sessionsOf('conflict'),
        conflictLabels: sessionLabels().filter((label) =>
          label.includes('conflict'),
        ),
        verifyFixSessions: sessionsOf('verify-fix'),
        mergeInProgress: mergeInProgress(),
        mergeCommitParents: parentsOfHead(),
        shared: readFileSync('shared.txt', 'utf-8'),
      }).toEqual({
        succeeded: true,
        conflictSessions: ['conflict "shared.txt"'],
        conflictLabels: ['verify-conflict-1'],
        verifyFixSessions: [],
        mergeInProgress: false,
        mergeCommitParents: 2,
        shared: 'ours\ntheirs\n',
      });
    });

    it('hands on the main-conflict cause its To-unblock line names when the conflict session leaves conflict markers', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['grep -q theirs shared.txt']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts(() => undefined);

      expect(await handedOnCause()).toEqual({ id: 'main-conflict', line: conflictUnblockLine });
    });

    it('aborts the merge and fails the lane naming the conflicting files when the conflict session leaves conflict markers', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['grep -q theirs shared.txt']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts(() => undefined);

      const succeeded = await run(97);

      expect({
        succeeded,
        mergeInProgress: mergeInProgress(),
        holdsMain: holdsMain(),
        shared: readFileSync('shared.txt', 'utf-8'),
        unblockLine: lastLineOf(laneResultText(), 97),
      }).toEqual({
        succeeded: false,
        mergeInProgress: false,
        holdsMain: false,
        shared: 'ours\n',
        unblockLine: conflictUnblockLine,
      });
    });

    it('aborts the merge and fails the lane naming the conflicting files when the conflict session edits another file', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['grep -q theirs shared.txt']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts((file) => {
        writeFileSync(file, 'ours\ntheirs\n');
        writeFileSync('feature.txt', 'rewritten by the conflict session\n');
      });

      const succeeded = await run(97);

      expect({
        succeeded,
        mergeInProgress: mergeInProgress(),
        holdsMain: holdsMain(),
        unblockLine: lastLineOf(laneResultText(), 97),
      }).toEqual({
        succeeded: false,
        mergeInProgress: false,
        holdsMain: false,
        unblockLine: conflictUnblockLine,
      });
    });

    it("undoes a failed conflict session's edit of a tracked file and its added untracked file before aborting the merge, keeping untracked files that existed before", async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['grep -q theirs shared.txt']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      // Ignored, so committing the lane's work leaves it untracked.
      const exclude = path.resolve(gitOut(['rev-parse', '--git-path', 'info/exclude']));
      mkdirSync(path.dirname(exclude), { recursive: true });
      writeFileSync(exclude, 'kept.txt\n', { flag: 'a' });
      writeFileSync('kept.txt', "the human's file\n");
      boundary.actOut = resolvingConflicts((file) => {
        writeFileSync(file, 'ours\ntheirs\n');
        writeFileSync('feature.txt', 'rewritten by the conflict session\n');
        writeFileSync('stray.txt', 'added by the conflict session\n');
      });

      const succeeded = await run(97);

      expect({
        succeeded,
        mergeInProgress: mergeInProgress(),
        feature: readFileSync('feature.txt', 'utf-8'),
        shared: readFileSync('shared.txt', 'utf-8'),
        stray: existsSync('stray.txt'),
        kept: readFileSync('kept.txt', 'utf-8'),
        unblockLine: lastLineOf(laneResultText(), 97),
      }).toEqual({
        succeeded: false,
        mergeInProgress: false,
        feature: 'implemented\n',
        shared: 'ours\n',
        stray: false,
        kept: "the human's file\n",
        unblockLine: conflictUnblockLine,
      });
    });

    it('merges main before the first verification try, so the overnight record covers the merged code', async () => {
      laneCommits({ 'own.txt': 'own work\n' });
      writeCommands(['true']);
      commitIn('.', 'verification command');
      mainMovesAhead('fix.txt', 'fixed\n');

      const succeeded = await run(97);

      const record = JSON.parse(readFileSync(recordPath, 'utf-8')) as {
        outcome: string;
        fingerprint: string;
      };
      expect({
        succeeded,
        holdsMain: holdsMain(),
        outcome: record.outcome,
        recordOnMergedCode: record.fingerprint === workingTreeFingerprint(),
      }).toEqual({
        succeeded: true,
        holdsMain: true,
        outcome: 'passed',
        recordOnMergedCode: true,
      });
    });

    it('resolves a conflict with main before the first try, even when the verification passes without main', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['true']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts((file) =>
        writeFileSync(file, 'ours\ntheirs\n'),
      );

      const succeeded = await run(97);

      expect({
        succeeded,
        conflictLabels: sessionLabels().filter((label) =>
          label.includes('conflict'),
        ),
        holdsMain: holdsMain(),
        shared: readFileSync('shared.txt', 'utf-8'),
      }).toEqual({
        succeeded: true,
        conflictLabels: ['verify-conflict-1'],
        holdsMain: true,
        shared: 'ours\ntheirs\n',
      });
    });

    it('passes the lane without main when no conflict session resolves a conflict before the first try, leaving it to /yaawn-verify', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      writeCommands(['true']);
      commitIn('.', 'verification command');
      mainMovesAhead('shared.txt', 'theirs\n');
      boundary.actOut = resolvingConflicts(() => undefined);

      const succeeded = await run(97);

      expect({
        succeeded,
        conflictSessions: sessionsOf('conflict'),
        mergeInProgress: mergeInProgress(),
        holdsMain: holdsMain(),
        shared: readFileSync('shared.txt', 'utf-8'),
      }).toEqual({
        succeeded: true,
        conflictSessions: ['conflict "shared.txt"'],
        mergeInProgress: false,
        holdsMain: false,
        shared: 'ours\n',
      });
    });

    it("reviews the lane's committed work in every perspective's turn though main cannot be fetched after the first", async () => {
      laneCommits({ 'own.txt': 'own work\n' });
      boundary.actOut = (prompt) => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review' && file.includes('-review-correctness-'))
          rmSync(remote, { recursive: true, force: true });
        return actLikeAgent(prompt);
      };

      await run(97);

      expect(sessionsOf('review')).toHaveLength(6);
    });

    it("reviews the lane's committed work against main as last fetched when the review's first fetch fails", async () => {
      laneCommits({ 'own.txt': 'own work\n' });
      boundary.actOut = (prompt) => {
        if (prompt.trim().startsWith('summarize ')) rmSync(remote, { recursive: true, force: true });
        return actLikeAgent(prompt);
      };

      await run(97);

      expect(sessionsOf('review')).toHaveLength(6);
    });

    it("diffs the turns after a fix merged main against the merged branch's base", async () => {
      const progressPath = '.yaawn/plans/yaawn-97-progress.md';
      const splitPoint = gitOut(['rev-parse', 'HEAD']);
      // The review prompt names its base, so the test can read it.
      laneCommits({
        'own.txt': 'own work\n',
        [`${assetsDir}/review-prompt.md`]: 'review <chunk-report> <review-base>',
      });
      mainMovesAhead('fix.txt', 'fixed\n');
      const bases = new Map<string, string>();
      let fixes = 0;
      // The first blocking fix pass leaves its step open, so the fix stage
      // merges main before it reruns the pass, which checks the step.
      boundary.actOut = (prompt) => {
        const [kind, file, base] = prompt.trim().split(/\s+/);
        if (kind === 'review') {
          bases.set(/-review-([a-z]+)-c/.exec(file)?.[1] ?? file, base);
          reviewOneBlockingFinding(file);
        } else if (kind === 'fix') {
          fixes += 1;
          writeFileSync(
            progressPath,
            fixes === 1
              ? '- [x] Step 1\n- [ ] Fix 1 — blocking — Missing guard\n'
              : '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n',
          );
        } else return actLikeAgent(prompt);
        return 0;
      };

      await run(97);

      expect({
        correctness: bases.get('correctness'),
        security: bases.get('security'),
        merged: holdsMain(),
      }).toEqual({
        correctness: splitPoint,
        security: gitOut(['rev-parse', 'refs/remotes/origin/main']),
        merged: true,
      });
    });

    it('aborts a merge an earlier lane run left in progress before the first target runs', async () => {
      laneCommits({ 'shared.txt': 'ours\n' });
      mainMovesAhead('shared.txt', 'theirs\n');
      git(['fetch', '-q', 'origin']);
      expect(() => gitOut(['merge', '-q', 'origin/main'])).toThrow();

      const succeeded = await run(97);

      expect({
        succeeded,
        mergeInProgress: mergeInProgress(),
        warned: printedLines().some((line) =>
          line.startsWith('WARN aborted a merge'),
        ),
      }).toEqual({ succeeded: true, mergeInProgress: false, warned: true });
    });
  });

  describe('step markers', () => {
    const stepLines = (stage: string): string[] =>
      printedLines().filter((line) => line.startsWith(`yaawn-step: 97 ${stage} `));

    it('announces the plan step each implement chunk works', async () => {
      const progressLogPath = '.yaawn/plans/yaawn-97-progress.md';
      writeFileSync(progressLogPath, '- [ ] Step 1 — build the feature\n');
      boundary.actOut = (prompt) => {
        if (prompt.startsWith('implement '))
          writeFileSync(progressLogPath, '- [x] Step 1 — build the feature\n');
        return actLikeAgent(prompt);
      };

      await run(97);

      expect(stepLines('implement')).toEqual([
        'yaawn-step: 97 implement 1 build the feature',
      ]);
    });

    it('announces the summary as the one summarize step', async () => {
      await run(97);

      expect(stepLines('summarize')).toEqual([
        'yaawn-step: 97 summarize 1 writing the change summary',
      ]);
    });

    it('announces each verification command as a verify step as it starts', async () => {
      await run(97);

      expect(stepLines('verify')).toEqual([
        'yaawn-step: 97 verify 1 true',
        'yaawn-step: 97 verify 2 echo passing',
        'yaawn-step: 97 verify 3 exit 0',
      ]);
    });

    it('announces the fix session of a failed command and names the attempt of each rerun command', async () => {
      writeCommands(['true', 'test -f fixed.txt']);
      boundary.actOut = (prompt) => {
        if (prompt.startsWith('verify-fix ')) writeFileSync('fixed.txt', 'fixed\n');
        return actLikeAgent(prompt);
      };

      await run(97);

      expect(stepLines('verify')).toEqual([
        'yaawn-step: 97 verify 1 true',
        'yaawn-step: 97 verify 2 test -f fixed.txt',
        'yaawn-step: 97 verify 2 fixing the failed command, fix session 1',
        'yaawn-step: 97 verify 1 true (attempt 2)',
        'yaawn-step: 97 verify 2 test -f fixed.txt (attempt 2)',
      ]);
    });
  });

  describe('fix markers', () => {
    const reportPath = '.yaawn/plans/yaawn-97-review.md';
    const suggestedFinding = oneBlockingFinding.replace(
      '- **Severity:** blocking\n',
      '- **Severity:** blocking\n- **Suggested change:** add the guard\n',
    );
    const twoSuggestedFindings = [
      '# Review: #97',
      '',
      '## Verdict',
      '',
      'blocking: 2',
      'findings: 2',
      'judged: yes',
      'reviewed: all',
      '',
      'A guard is missing and a comment is stale.',
      '',
      '## Findings',
      '',
      '### 1. Missing guard',
      '',
      '- **Severity:** blocking',
      '- **Suggested change:** add the guard',
      '',
      '### 2. Stale comment',
      '',
      '- **Severity:** blocking',
      '- **Suggested change:** update the comment',
      '',
    ].join('\n');
    // The correctness review raises <report>'s findings, every other
    // perspective's review is clean, and the fix session checks <fixSteps>.
    const reviewAndFix =
      (report: string, fixSteps: string) =>
      (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review')
          writeFileSync(
            file,
            file.includes('-review-correctness-') ? report : cleanPartReport,
          );
        else if (kind === 'fix')
          writeFileSync('.yaawn/plans/yaawn-97-progress.md', `- [x] Step 1\n${fixSteps}`);
        else return actLikeAgent(prompt);
        return 0;
      };
    const fixFindingOne = reviewAndFix(
      suggestedFinding,
      '- [x] Fix 1 — Missing guard — guard added\n',
    );
    // The first <count> fix, stage, turn, and finding markers from the fix line on.
    const fixTurnLines = (count: number): string[] => {
      const lines = printedLines();
      const start = lines.findIndex((line) => line.startsWith('yaawn-fix: 97 '));
      return lines
        .slice(start)
        .filter((line) => /^yaawn-(fix|stage|review-turn|finding): 97 /.test(line))
        .slice(0, count);
    };
    const findingLines = (): string[] =>
      printedLines().filter((line) => line.startsWith('yaawn-finding: 97 '));

    it("announces the turn's counts before the fix stage and one bullet per finding after its turn", async () => {
      boundary.actOut = fixFindingOne;

      await run(97);

      expect(fixTurnLines(4)).toEqual([
        'yaawn-fix: 97 1 1',
        'yaawn-stage: 97 fix',
        'yaawn-review-turn: 97 correctness 1 1',
        'yaawn-finding: 97 1 Missing guard — fix: add the guard',
      ]);
    });

    it('announces one bullet per finding of the turn in number order', async () => {
      boundary.actOut = reviewAndFix(
        twoSuggestedFindings,
        '- [x] Fix 1 — Missing guard — guard added\n- [x] Fix 2 — Stale comment — comment updated\n',
      );

      await run(97);

      expect(fixTurnLines(5)).toEqual([
        'yaawn-fix: 97 2 2',
        'yaawn-stage: 97 fix',
        'yaawn-review-turn: 97 correctness 1 1',
        'yaawn-finding: 97 1 Missing guard — fix: add the guard',
        'yaawn-finding: 97 2 Stale comment — fix: update the comment',
      ]);
    });

    it('still announces the fix and runs its session without bullets when the review report is unreadable as the fix starts', async () => {
      // The report is moved aside as the fix stage starts, so the bullets
      // cannot read it, and back once the fix session runs, so the fix
      // stage's own report check still reads it.
      const asidePath = `${reportPath}.aside`;
      vi.mocked(console.log).mockImplementation((line: unknown) => {
        if (line === 'yaawn-stage: 97 fix') renameSync(reportPath, asidePath);
      });
      boundary.actOut = (prompt) => {
        if (prompt.startsWith('fix ') && existsSync(asidePath))
          renameSync(asidePath, reportPath);
        return fixFindingOne(prompt);
      };

      const succeeded = await run(97);

      expect({
        succeeded,
        markers: fixTurnLines(3),
        findings: findingLines(),
        fixSessions: sessionsOf('fix').length,
      }).toEqual({
        succeeded: true,
        markers: [
          'yaawn-fix: 97 1 1',
          'yaawn-stage: 97 fix',
          'yaawn-review-turn: 97 correctness 1 1',
        ],
        findings: [],
        fixSessions: 1,
      });
    });
  });

  describe('stage progress', () => {
    const laneResult = (): string => readFileSync(laneResultPath(97), 'utf-8');
    const progressPath = '.yaawn/plans/yaawn-97-progress.md';

    const allStagesNotRun = (reason: string): object[] =>
      Array(5).fill({ ran: false, reason });

    const stageStates = (
      ...stages: string[]
    ): Record<string, string | undefined> =>
      Object.fromEntries(stages.map((stage) => [stage, stageRow(stage)]));

    it("records why a prototype's review, fix, and verify did not run", async () => {
      boundary.issueLabels = ['Yaawn: Prototype'];
      // A checked prototype counts as done at launch: implement checks the step.
      writeFileSync(progressPath, '- [ ] Step 1\n');
      boundary.actOut = (prompt) => {
        if (prompt.startsWith('implement '))
          writeFileSync(progressPath, '- [x] Step 1\n');
        return actLikeAgent(prompt);
      };

      await run(97);

      expect(stageStates('review', 'fix', 'verify')).toEqual({
        review: 'not run — prototypes skip review, fix, and verify',
        fix: 'not run — prototypes skip review, fix, and verify',
        verify: 'not run — prototypes skip review, fix, and verify',
      });
    });

    it('records that verify did not run without verification commands', async () => {
      rmSync(suitesPath);

      await run(97);

      expect(stageRow('verify')).toBe(
        'not run — no verification commands configured',
      );
    });

    it("records review and fix as not run and ends the result with the review's ending when there is nothing to review", async () => {
      // Everything outside the plans directory is committed: no change.
      commitAll();

      await run(97);

      expect({
        reviewSessions: sessionsOf('review'),
        review: stageRow('review'),
        fix: stageRow('fix'),
        ending: laneResult().includes(
          '## Review perspectives\n\nReview ended: nothing to review (0 of 1 cycle(s) run)',
        ),
      }).toEqual({
        reviewSessions: [],
        review: 'not run — nothing to review',
        fix: 'not run — nothing to review',
        ending: true,
      });
    });

    it('records that fix did not run when the review found nothing', async () => {
      await run(97);

      expect(stageRow('fix')).toBe('not run — no findings');
    });

    it('records the stages done at launch as not run when only verify reruns', async () => {
      await run(97);
      writeFileSync(
        recordPath,
        JSON.stringify({ ...readRecord(), outcome: 'failed' }),
      );

      await run(97);

      expect(
        stageStates('implement', 'summarize', 'review', 'fix', 'verify'),
      ).toEqual({
        implement: 'not run — already done at launch',
        summarize: 'not run — already done at launch',
        review: 'not run — already done at launch',
        fix: 'not run — already done at launch',
        verify: 'passed — 3/3 commands passed',
      });
    });

    it('marks the stage a failed target stopped in as failed and the later stages as not run', async () => {
      writeFileSync(progressPath, '- [ ] Step 1\n');

      await run(97);

      expect(
        stageStates('implement', 'summarize', 'review', 'fix', 'verify'),
      ).toEqual({
        implement: 'failed — stopped with 1 unchecked progress-log step(s)',
        summarize: 'not run — lane failed in implement',
        review: 'not run — lane failed in implement',
        fix: 'not run — lane failed in implement',
        verify: 'not run — lane failed in implement',
      });
    });

    it('notes on the review row that a stopped review wrote no valid report', async () => {
      boundary.actOut = () => 0;

      await run(97);

      expect(stageRow('review')).toBe(
        'failed — stopped: the review wrote no valid report',
      );
    });

    describe('a change the review cannot list', () => {
      const unlistableFile = 'my file.txt';
      // A raw git error with a local path, which the To-unblock line keeps out.
      const listingError = 'git diff broke in /Users/someone/worktree';
      // The correctness review raises one blocking finding; its fix adds a
      // file whose name the next perspective's listing cannot take.
      const fixAddsUnlistableFile = (prompt: string): number => {
        const [kind, file] = prompt.trim().split(/\s+/);
        if (kind === 'review') reviewOneBlockingFinding(file);
        else if (kind === 'fix') {
          writeFileSync(progressPath, '- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n');
          writeFileSync(unlistableFile, 'added by the fix\n');
        } else return actLikeAgent(prompt);
        return 0;
      };
      // The start and the correctness turn list the change; the security
      // turn's listing, the third, fails.
      const failFromSecondTurn = (listing: number): string | null =>
        listing >= 3 ? listingError : null;

      it('notes on the review row that a changed file name stopped the review at its start', async () => {
        writeFileSync(unlistableFile, 'untracked\n');

        await run(97);

        expect(stageRow('review')).toBe(
          'failed — stopped: changed file names the review cannot list',
        );
      });

      it('hands on the unlistable-files cause its To-unblock line names when a changed file name stopped the review at its start', async () => {
        writeFileSync(unlistableFile, 'untracked\n');

        expect(await handedOnCause()).toEqual({
          id: 'unlistable-files',
          line: '**To unblock:** changed file names outside the reviewable character set: my file.txt — rename them, then relaunch the lane',
        });
      });

      it("notes on the review row that a changed file name stopped a later perspective's turn", async () => {
        boundary.actOut = fixAddsUnlistableFile;

        await run(97);

        expect(stageRow('review')).toBe(
          'failed — 1 finding(s), 1 blocking; unresolved: Missing guard (not fixed); stopped: changed file names the review cannot list',
        );
      });

      it("hands on the unlistable-files cause its To-unblock line names when a changed file name stopped a later perspective's turn", async () => {
        boundary.actOut = fixAddsUnlistableFile;

        expect(await handedOnCause()).toEqual({
          id: 'unlistable-files',
          line: '**To unblock:** changed file names outside the reviewable character set: my file.txt — rename them, then relaunch the lane',
        });
      });

      it('notes on the review row that a failed listing stopped the review at its start', async () => {
        boundary.listingFailure = () => listingError;

        await run(97);

        expect(stageRow('review')).toBe(
          'failed — stopped: the review could not list the change',
        );
      });

      it('hands on the review-listing-failed cause its To-unblock line names when a failed listing stopped the review at its start', async () => {
        boundary.listingFailure = () => listingError;

        expect(await handedOnCause()).toEqual({
          id: 'review-listing-failed',
          line: '**To unblock:** the review could not list the change: git could not list the changed files — fix the cause, then relaunch the lane',
        });
      });

      it("notes on the review row that a failed listing stopped a later perspective's turn", async () => {
        boundary.listingFailure = failFromSecondTurn;

        await run(97);

        expect(stageRow('review')).toBe(
          'failed — no findings; stopped: the review could not list the change',
        );
      });

      it("hands on the review-listing-failed cause its To-unblock line names when a failed listing stopped a later perspective's turn", async () => {
        boundary.listingFailure = failFromSecondTurn;

        expect(await handedOnCause()).toEqual({
          id: 'review-listing-failed',
          line: '**To unblock:** the review could not list the change: git could not list the changed files — fix the cause, then relaunch the lane',
        });
      });
    });

    it('records a stage whose agent was not ready as not run', async () => {
      saveAgents({ ...vibeStages.agents, review: 'claude' });

      await run(97);

      expect(
        stageStates('implement', 'summarize', 'review', 'fix', 'verify'),
      ).toEqual({
        implement: 'passed',
        summarize: 'passed',
        review: 'not run — stage agent not ready',
        fix: 'not run — lane failed in review',
        verify: 'not run — lane failed in review',
      });
    });

    it('records every stage of a target blocked by a failed target as skipped', async () => {
      const outcome = await runInOrder(
        [target(98), target(99, [98])],
        laneHandle(),
      );

      expect([...(outcome.progress.get(99)?.values() ?? [])]).toEqual(
        allStagesNotRun('target skipped: blocked by #98'),
      );
    });

    it('records every stage of a target after a stopped run as skipped', async () => {
      saveAgents({ ...vibeStages.agents, review: 'claude' });

      const outcome = await runInOrder([target(97), target(98)], laneHandle());

      expect([...(outcome.progress.get(98)?.values() ?? [])]).toEqual(
        allStagesNotRun('target skipped: run stopped'),
      );
    });
  });
});

describe('laneResult without a lane result file', () => {
  const failedLane = (stage: LaneRun['stage']): LaneRun => ({
    lane: { issue: 97, targets: [], title: 'Issue 97', labels: [] },
    agents: everyStage('vibe'),
    worktree: '/nonexistent',
    branch: 'yaawn/97-slug',
    state: 'failed',
    stage,
    printer: createLanePrinter(),
    tail: ['review crashed'],
    result: '',
    startedAt: null,
    mainLines: [],
  });

  it('marks the stage the lane died in unresolved, dashes the agent, time, and tokens it holds no session data for, and ends with its To-unblock line instead of an output tail', () => {
    const result = failedLaneResult(failedLane('review'), null);

    expect(result).toBe(
      [
        '#97 failed',
        '',
        '## Stages',
        '',
        '| Stage      | State                           | Agent | Time | Tokens processed |',
        '| ---------- | ------------------------------- | ----- | ---- | ---------------- |',
        '| implement  | passed                          | —     | —    | —                |',
        '| summarize  | passed                          | —     | —    | —                |',
        '| review     | unresolved                      | —     | —    | —                |',
        '| fix        | not run — lane failed in review | —     | —    | —                |',
        '| verify     | not run — lane failed in review | —     | —    | —                |',
        '| lane total | —                               | —     | —    | —                |',
        '',
        '**To unblock:** the lane ended without a result in the review stage — relaunch the lane',
      ].join('\n'),
    );
  });

  it("puts a prototype lane's note directly before its To-unblock line", () => {
    const lane = failedLane('review');
    lane.lane.labels = ['Yaawn: Prototype'];

    expect(failedLaneResult(lane, null).split('\n').slice(-3)).toEqual([
      'prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings 97',
      '',
      '**To unblock:** the lane ended without a result in the review stage — relaunch the lane',
    ]);
  });

  it('adds no second prototype note to the result a prototype lane wrote', () => {
    const lane = failedLane('verify');
    lane.state = 'done';
    lane.lane.labels = ['Yaawn: Prototype'];
    const written = [
      '--- summary',
      '#97 done',
      'prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings 97',
      'run result: all 1 targets done',
    ].join('\n\n');

    expect(failedLaneResult(lane, written)).toBe(written);
  });

  it('shows every stage as not run when the lane died before its first stage', () => {
    const result = failedLaneResult(failedLane('started'), null);
    const stateOf = (stage: string): string | undefined => {
      const row = result
        .split('\n')
        .find((line) => line.startsWith(`| ${stage} `));
      return row === undefined ? undefined : tableCells(row)[1];
    };

    expect(
      Object.fromEntries(
        ['implement', 'summarize', 'review', 'fix', 'verify'].map((stage) => [
          stage,
          stateOf(stage),
        ]),
      ),
    ).toEqual({
      implement: 'not run — lane failed before its first stage',
      summarize: 'not run — lane failed before its first stage',
      review: 'not run — lane failed before its first stage',
      fix: 'not run — lane failed before its first stage',
      verify: 'not run — lane failed before its first stage',
    });
  });

  const allDoneResult = ['--- summary', '#97 done', 'run result: all 1 targets done'].join('\n\n');

  it('ends an all-done result with a To-unblock line when the lane failed after writing it', () => {
    const result = failedLaneResult(failedLane('verify'), allDoneResult);

    expect(result.split('\n').at(-1)).toBe(
      "**To unblock:** the lane failed after its result reported every target done — check the lane's output for the error, then relaunch the lane",
    );
  });

  it('keeps the all-done result a failed lane wrote above its To-unblock line', () => {
    const result = failedLaneResult(failedLane('verify'), allDoneResult);

    expect(result.startsWith(`${allDoneResult}\n\n`)).toBe(true);
  });

  it('hands on the unknown cause of a lane that ended without a result, whose To-unblock line names no cause', () => {
    const lane = failedLane('review');

    expect({
      id: failedLaneCause(lane, null),
      line: failedLaneResult(lane, null).split('\n').at(-1),
    }).toEqual({
      id: 'unknown',
      line: '**To unblock:** the lane ended without a result in the review stage — relaunch the lane',
    });
  });

  it('hands on the unknown cause of a lane that failed after its all-done result', () => {
    expect(failedLaneCause(failedLane('verify'), allDoneResult)).toBe('unknown');
  });

  it('hands on no cause for a failed result the lane wrote, which names its own causes', () => {
    const written = ['--- summary', '#97 failed', 'run result: 0 done, 1 failed (#97), 0 skipped'].join('\n\n');

    expect(failedLaneCause(failedLane('implement'), written)).toBeNull();
  });

  it('hands on no cause for a done lane', () => {
    const lane = failedLane('verify');
    lane.state = 'done';

    expect(failedLaneCause(lane, allDoneResult)).toBeNull();
  });

  it('returns a failed result the lane wrote unchanged', () => {
    const written = [
      '--- summary',
      '#97 failed',
      '**To unblock:** plan step 2 cannot pass — rework the plan',
      'run result: 0 done, 1 failed (#97), 0 skipped',
    ].join('\n\n');

    expect(failedLaneResult(failedLane('implement'), written)).toBe(written);
  });
});
