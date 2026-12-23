import { type ExecFileOptionsWithStringEncoding, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StageAgents, StageAgentsRead } from './agent.js';
import type { LaunchRequest } from './launch-request.js';
import {
  type BareLayoutProject,
  bareLayoutProject,
  gitIn,
  publishBranch,
} from '../../../lib/yaawn-bare-layout.fixture.js';
import { settingsPath } from '../../../lib/yaawn-paths.js';
import { checkedLanes, preflightMany } from './preflight.js';

interface FakeIssue {
  ready: boolean;
  state: 'OPEN' | 'CLOSED';
  blockedBy: number[];
  // "me" is the authenticated user; null means nobody is assigned.
  assignee: string | null;
}

// A running process as ps and lsof report it.
interface FakeProcess {
  pid: number;
  executable: string;
  cwd: string;
}

type ExecFileCallback = (error: Error | null, stdout: string, stderr: string) => void;

// The issues of the fake repository, keyed by issue number, and its labels.
const fakeRepository = vi.hoisted(() => ({
  issues: new Map<number, FakeIssue>(),
  labels: new Set<string>(),
}));

// The process table the leftover-session scan reads.
const processTable = vi.hoisted(() => ({
  processes: [] as FakeProcess[],
}));

// What the fake agy prints for --version (null: the flag fails), and the
// exit code of its auth smoke `agy models`. No real agy ever runs.
const fakeAgy = vi.hoisted(() => ({
  versionOutput: null as string | null,
  modelsExitCode: 0,
}));

// The keep-awake check's boundaries: the kernel release node:os reports (a
// WSL2 release makes the check ask Windows through PowerShell), the commands
// `which` finds, and what a PowerShell wake holder prints on stderr before it
// exits with code 1 unconfirmed. No real keep-awake tool or PowerShell runs.
const keepAwake = vi.hoisted(() => ({
  kernelRelease: '',
  installed: [] as string[],
  holderStderr: '',
}));

// The keyring services the fake keychain lookups find.
const fakeKeyring = vi.hoisted(() => ({
  services: new Set<string>(),
}));

// git runs for real against the temporary repository; ps and lsof read the
// fake process table; agy is the fake above; `which` and the PowerShell wake
// holders are the keep-awake fakes above; the keychain lookups ask the fake
// keyring above; any other command fails, so no test reaches the system.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  const { EventEmitter } = await import('node:events');
  const { fakeKeychainLookup, isKeychainLookup } = await import('./fake-keychain.fixture.js');

  const fakeStdout = (command: string, args: readonly string[]): string => {
    if (command === 'agy' && args.join(' ') === '--version' && fakeAgy.versionOutput !== null) {
      return fakeAgy.versionOutput;
    }
    if (command === 'ps') {
      return processTable.processes.map(({ pid, executable }) => `${pid} ${executable}`).join('\n');
    }
    const pid = Number(args[args.indexOf('-p') + 1]);
    const running = processTable.processes.find((entry) => entry.pid === pid);
    if (command === 'lsof' && running) return `p${pid}\nfcwd\nn${running.cwd}\n`;
    throw new Error(`unexpected command: ${command} ${args.join(' ')}`);
  };

  const execFile = (
    command: string,
    args: readonly string[],
    options: ExecFileOptionsWithStringEncoding,
    callback: ExecFileCallback,
  ): { stdin: { end: () => void } | null } => {
    if (command === 'git') return actual.execFile(command, args, options, callback);
    try {
      const stdout = fakeStdout(command, args);
      queueMicrotask(() => callback(null, stdout, ''));
    } catch (error) {
      queueMicrotask(() => callback(error as Error, '', ''));
    }
    // Like a real child process: the agy version probe closes its stdin.
    return { stdin: { end: () => undefined } };
  };

  const execFileAsync = (
    command: string,
    args: readonly string[],
    options: ExecFileOptionsWithStringEncoding,
  ): Promise<{ stdout: string; stderr: string }> =>
    new Promise((resolve, reject) => {
      execFile(command, args, options, (error, stdout, stderr) =>
        error ? reject(error) : resolve({ stdout, stderr }),
      );
    });

  const wakeHolderExitingUnconfirmed = () => {
    const holder = Object.assign(new EventEmitter(), {
      stdin: { end: () => undefined },
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
    queueMicrotask(() => {
      holder.stderr.emit('data', keepAwake.holderStderr);
      holder.emit('close', 1, null);
    });
    return holder;
  };

  const spawn = ((command: string, ...rest: unknown[]) => {
    if (command === 'pwsh.exe' || command === 'powershell.exe') return wakeHolderExitingUnconfirmed();
    if (isKeychainLookup(command)) return fakeKeychainLookup(rest[0] as string[], fakeKeyring.services);
    if (command !== 'agy') return (actual.spawn as (...all: unknown[]) => unknown)(command, ...rest);
    const smoke = new EventEmitter();
    queueMicrotask(() => smoke.emit('close', fakeAgy.modelsExitCode));
    return smoke;
  }) as typeof actual.spawn;

  const spawnSync = ((command: string, args: readonly string[]) => {
    if (command !== 'which') throw new Error(`unexpected command: ${command} ${args.join(' ')}`);
    return { status: keepAwake.installed.includes(String(args[0])) ? 0 : 1 };
  }) as unknown as typeof actual.spawnSync;

  return {
    ...actual,
    execFile: Object.assign(execFile, { [promisify.custom]: execFileAsync }),
    spawn,
    spawnSync,
  };
});

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  release: () => keepAwake.kernelRelease,
}));

vi.mock('../../../lib/yaawn-gh.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/yaawn-gh.js')>();
  const plannedBody = (issue: number): string =>
    `### Files to Change\n\n- \`src/file-${issue}.ts\`\n\n### LLM Plan\n\n1. Do it.\n`;

  const gh = async (args: string[]): Promise<string> => {
    // The run-start wipe of the group labels lists every open issue; none
    // carries a group label yet.
    if (args[0] === 'issue' && args[1] === 'list' && args.includes('number,labels')) {
      return JSON.stringify(
        [...fakeRepository.issues]
          .filter(([, issue]) => issue.state === 'OPEN')
          .map(([number]) => ({ number, labels: [] })),
      );
    }
    if (args[0] === 'issue' && args[1] === 'list') {
      // The assigned query carries --assignee @me; the unassigned one asks
      // for the assignees field instead.
      const assignedToMe = args.includes('--assignee');
      return [...fakeRepository.issues]
        .filter(([, issue]) => issue.ready && issue.state === 'OPEN')
        .filter(([, issue]) =>
          assignedToMe ? issue.assignee === 'me' : issue.assignee === null,
        )
        .map(([number]) => number)
        .join('\n');
    }
    if (args[0] === 'issue' && args[1] === 'view') {
      const number = Number(args[2]);
      return JSON.stringify({ number, title: `Issue ${number}`, body: plannedBody(number), labels: [] });
    }
    if (args[0] === 'issue' && args[1] === 'edit') return '';
    if (args[0] === 'label' && args[1] === 'list') return [...fakeRepository.labels].join('\n');
    if (args[0] === 'label' && args[1] === 'create') {
      fakeRepository.labels.add(String(args[2]));
      return '';
    }
    throw new Error(`unexpected gh call: gh ${args.join(' ')}`);
  };

  const aliasedIssue = (number: number) => {
    const issue = fakeRepository.issues.get(number);
    if (!issue) return null;
    return {
      number,
      state: issue.state,
      blockedBy: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: issue.blockedBy.map((blocker) => ({
          number: blocker,
          state: fakeRepository.issues.get(blocker)?.state,
          repository: { nameWithOwner: 'owner/repo' },
        })),
      },
    };
  };

  const ghRepositoryGraphql = async (
    _query: string,
    variables: Record<string, number | string>,
  ): Promise<unknown> => ({
    data: {
      repository: {
        nameWithOwner: 'owner/repo',
        ...Object.fromEntries(
          Object.entries(variables)
            .filter(([name]) => /^n\d+$/.test(name))
            .map(([name, number]) => [`i${name.slice(1)}`, aliasedIssue(Number(number))]),
        ),
      },
    },
  });

  return { ...actual, gh, ghRepositoryGraphql, succeeds: async () => true };
});

// The real output() runs git, so the layout check reads the temporary repository.
vi.mock('./active-runs.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./active-runs.js')>()),
  otherActiveRuns: async () => [],
  activeRunFailures: () => [],
}));

vi.mock('../../../lib/yaawn-main-copy-sync.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/yaawn-main-copy-sync.js')>()),
  fetchMainCopy: async () => ({ ok: true, state: { kind: 'up-to-date' } }),
}));

// The issue-worktree resolver and its remote listing are not replaced: they
// run real git against the temporary repository.
vi.mock('../../../lib/yaawn-worktrees.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/yaawn-worktrees.js')>()),
  uncommittedChanges: async () => '',
  registeredWorktrees: () => new Set<string>(),
}));

const readyLaunch: LaunchRequest = { issues: [], ready: true, maxParallel: null };
const explicitLaunch = (...issues: number[]): LaunchRequest => ({ ...readyLaunch, issues, ready: false });
const stagesOn = (agents: Partial<StageAgents>): Extract<StageAgentsRead, { ok: true }> => ({
  ok: true,
  agents: { implement: 'vibe', summarize: 'vibe', review: 'vibe', fix: 'vibe', verify: 'vibe', ...agents },
});
const agent = stagesOn({});
const macosRelease = '24.1.0';
const wsl2Release = '5.15.153.1-microsoft-standard-WSL2';

// The bare-repo layout: the project root holds the bare .git.
let projectRoot: string;
// The main copy of the bare-repo layout, where the settings file lives.
let mainCopyDir: string;
let printed: string[] = [];

beforeAll(() => {
  projectRoot = mkdtempSync(path.join(tmpdir(), 'yaawn-preflight-project-'));
  execFileSync('git', ['init', '--bare', '-q', path.join(projectRoot, '.git')], { stdio: 'ignore' });
  mainCopyDir = path.join(projectRoot, 'main');
});

afterAll(() => {
  rmSync(projectRoot, { recursive: true, force: true });
});

beforeEach(() => {
  printed = [];
  keepAwake.kernelRelease = macosRelease;
  keepAwake.installed = ['caffeinate'];
  keepAwake.holderStderr = '';
  fakeKeyring.services = new Set<string>();
  fakeRepository.labels = new Set<string>();
  // An agent session of another project: running, but outside every lane worktree.
  processTable.processes = [
    { pid: 424242, executable: '/usr/local/bin/vibe', cwd: '/elsewhere/another-project' },
  ];
  vi.stubEnv('GIT_DIR', path.join(projectRoot, '.git'));
  // Signed in through the environment, so no sign-in probe reaches the system.
  vi.stubEnv('MISTRAL_API_KEY', 'test-token');
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    printed.push(String(line));
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const laneIssues = (checked: Awaited<ReturnType<typeof checkedLanes>>): number[] | null =>
  checked?.lanes.map((lane) => lane.issue) ?? null;

describe('pre-flight of the stage agents', () => {
  beforeEach(() => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
  });

  it("fails with the re-run-setup hint when a stage has no saved agent in the main copy's settings", async () => {
    const { review: _unsaved, ...agents } = stagesOn({}).agents;
    mkdirSync(path.join(mainCopyDir, '.yaawn'), { recursive: true });
    writeFileSync(path.join(mainCopyDir, settingsPath), JSON.stringify({ agents }));

    const launched = await preflightMany(readyLaunch);

    expect(launched).toBe(false);
    expect(printed).toEqual([
      `FAIL ${settingsPath}: no agent saved for the review stage — re-run the setup (npx @yaawn/workflow)`,
    ]);
  });

  it("checks each distinct stage agent's tool and names the stages of one that is not ready", async () => {
    const checked = await checkedLanes(readyLaunch, stagesOn({ summarize: 'claude', fix: 'claude' }));

    expect(checked).toBeNull();
    expect(printed).toEqual(['FAIL summarize, fix stages: agent claude — unreadable claude version']);
  });
});

describe('pre-flight of the keep-awake tool', () => {
  beforeEach(() => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
  });

  it('launches when a keep-awake tool is installed', async () => {
    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
  });

  it('blocks the launch with the keep-awake refusal naming the cause', async () => {
    keepAwake.kernelRelease = wsl2Release;
    keepAwake.installed = [];

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toEqual([
      expect.stringMatching(/^FAIL no keep-awake tool found: overnight runs in WSL2 need pwsh\.exe or powershell\.exe/),
    ]);
  });

  it('blocks the launch when the installed PowerShell cannot hold the wake request', async () => {
    keepAwake.kernelRelease = wsl2Release;
    keepAwake.installed = ['pwsh.exe'];
    keepAwake.holderStderr = 'SetThreadExecutionState refused the wake request\r\n';

    await checkedLanes(readyLaunch, agent);

    expect(printed).toEqual([
      'FAIL keep-awake check failed: pwsh.exe could not keep Windows awake (exited with code 1: SetThreadExecutionState refused the wake request)',
    ]);
  });
});

describe('pre-flight with native blocking links', () => {
  it('skips blocked ready issues, names their blockers and the chain, and launches the rest', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
      [10, { ready: true, state: 'OPEN', blockedBy: [5], assignee: 'me' }],
      [12, { ready: true, state: 'OPEN', blockedBy: [10], assignee: 'me' }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed).toContain('#10 — blocked by open #5 (picked up once #5 closes)');
    expect(printed).toContain('#12 — blocked by open #10 (picked up once #10 closes)');
    expect(printed).toContain('  #5 → #10 → #12');
    expect(printed).toContain('added label "Yaawn: implementation-group-1" on #5');
    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });

  it('launches the unblocked issues of an explicit run with one blocked issue', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: 'OPEN', blockedBy: [], assignee: null }],
      [7, { ready: false, state: 'OPEN', blockedBy: [], assignee: null }],
      [10, { ready: false, state: 'OPEN', blockedBy: [5], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(7, 10), agent);

    expect(laneIssues(checked)).toEqual([7]);
    expect(printed).toContain('#10 — blocked by open #5 (picked up once #5 closes)');
  });

  it('reports nothing to launch when every ready issue is blocked', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: 'OPEN', blockedBy: [], assignee: null }],
      [10, { ready: true, state: 'OPEN', blockedBy: [5], assignee: 'me' }],
      [12, { ready: true, state: 'OPEN', blockedBy: [5], assignee: 'me' }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toContain('#10 — blocked by open #5 (picked up once #5 closes)');
    expect(printed).toContain('#12 — blocked by open #5 (picked up once #5 closes)');
    expect(printed).toContain('FAIL nothing to launch: every issue is blocked by an open issue');
  });

  it('reports nothing to launch when the single named issue is blocked', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: 'OPEN', blockedBy: [], assignee: null }],
      [10, { ready: false, state: 'OPEN', blockedBy: [5], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(10), agent);

    expect(checked).toBeNull();
    expect(printed).toEqual([
      '#10 — blocked by open #5 (picked up once #5 closes)',
      'blocking chains:',
      '  #5 → #10',
      'FAIL nothing to launch: every issue is blocked by an open issue',
    ]);
  });

  it('picks up a ready issue once its blocker is closed', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: 'CLOSED', blockedBy: [], assignee: null }],
      [10, { ready: true, state: 'OPEN', blockedBy: [5], assignee: 'me' }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([10]);
    expect(printed.join('\n')).not.toMatch(/blocked/);
  });

  it('stops the launch with a failure naming a blocking cycle', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [10, { ready: true, state: 'OPEN', blockedBy: [12], assignee: 'me' }],
      [12, { ready: true, state: 'OPEN', blockedBy: [10], assignee: 'me' }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/^FAIL blocking cycle #(10 → #12 → #10|12 → #10 → #12)$/);
  });

  it('stops a --ready launch when a ready issue has no assignee, naming it', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
      [10, { ready: true, state: 'OPEN', blockedBy: [], assignee: null }],
      [12, { ready: true, state: 'OPEN', blockedBy: [], assignee: null }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toContain(
      'FAIL nothing to launch: open issues labelled "Yaawn: To Be Implemented" with no assignee: #10, #12 — run /yaawn-implement <issue> for each one first',
    );
  });

  it('skips ready issues assigned to someone else without failing', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
      [10, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'teammate' }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });

  it('never looks at assignees for an explicit run', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [7, { ready: false, state: 'OPEN', blockedBy: [], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(7), agent);

    expect(laneIssues(checked)).toEqual([7]);
    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });
});

// A bare-layout project of its own, with a real upstream remote: the
// launcher runs in its main copy, and each test puts the issue branches
// where the case needs them.
describe('pre-flight of the issue worktrees', () => {
  let scratch: string;
  let previousCwd: string;
  let layout: BareLayoutProject;

  const projectFolder = (name: string): string => path.join(layout.project, name);
  const checkOut = (branch: string, folder: string): void => {
    gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', branch, folder]);
  };
  const makeRemoteUnreachable = (): void => {
    gitIn(layout.mainCopy, ['remote', 'set-url', 'origin', path.join(scratch, 'missing.git')]);
  };

  // #5 is checked out under its old name and has its title's branch on origin.
  const giveIssue5TwoBranches = (): void => {
    checkOut('yaawn/5-old-name', projectFolder('yaawn-5-old-name'));
    publishBranch(layout.publisher, 'yaawn/5-issue-5');
  };
  const twoBranchesLine = (): string =>
    `#5 not launched — #5 has more than one branch — yaawn/5-old-name (worktree ${projectFolder('yaawn-5-old-name')}), yaawn/5-issue-5 (on origin only); keep one`;

  beforeEach(() => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
      [6, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
    // git finds the project from the main copy, not from the shared bare repo.
    vi.stubEnv('GIT_DIR', undefined);
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-preflight-worktrees-')));
    previousCwd = process.cwd();
    layout = bareLayoutProject(scratch);
    process.chdir(layout.mainCopy);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it('skips an issue with two branches with its not-launched line and launches the other issue', async () => {
    giveIssue5TwoBranches();

    const checked = await checkedLanes(readyLaunch, agent);

    expect({ lanes: laneIssues(checked), notLaunched: checked?.notLaunched }).toEqual({
      lanes: [6],
      notLaunched: [twoBranchesLine()],
    });
  });

  it('skips only the issue whose worktree folder exists but is not a git worktree', async () => {
    const takenFolder = projectFolder('yaawn-5-issue-5');
    mkdirSync(takenFolder);

    const checked = await checkedLanes(readyLaunch, agent);

    expect({ lanes: laneIssues(checked), notLaunched: checked?.notLaunched }).toEqual({
      lanes: [6],
      notLaunched: [
        `#5 not launched — ${takenFolder} exists but is not a git worktree of this repository; move the folder away`,
      ],
    });
  });

  it('runs the lane of a renamed issue in the checkout found under its old name', async () => {
    checkOut('yaawn/5-old-name', projectFolder('yaawn-5-old-name'));

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked?.lanes.find((lane) => lane.issue === 5)).toMatchObject({
      worktree: projectFolder('yaawn-5-old-name'),
      branch: 'yaawn/5-old-name',
    });
  });

  it("keeps the remote a lane's remote-only branch was found on, so the lane start opens it from there", async () => {
    publishBranch(layout.publisher, 'yaawn/5-old-name');

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked?.lanes.find((lane) => lane.issue === 5)).toMatchObject({
      foundBranch: { remote: 'origin' },
    });
  });

  it('prints the not-launched lines and launches nothing when every issue is skipped', async () => {
    giveIssue5TwoBranches();
    const missingCheckout = projectFolder('yaawn-6-old');
    checkOut('yaawn/6-old', missingCheckout);
    rmSync(missingCheckout, { recursive: true, force: true });

    const checked = await checkedLanes(readyLaunch, agent);

    expect({ checked, printed }).toEqual({
      checked: null,
      printed: [
        twoBranchesLine(),
        `#6 not launched — the worktree ${missingCheckout} of yaawn/6-old is missing; restore it or run \`git worktree prune\``,
      ],
    });
  });

  it('blocks the whole launch when the remote cannot be listed', async () => {
    makeRemoteUnreachable();

    const checked = await checkedLanes(readyLaunch, agent);

    expect({ checked, printed }).toEqual({
      checked: null,
      printed: [
        expect.stringMatching(
          /^FAIL could not list the issue branches on origin — remote unreachable: .+; check the network connection and the remote, then rerun$/,
        ),
      ],
    });
  });
});

interface QuotaWindow {
  used_percent: number;
  window_minutes: number;
  resets_at?: number;
  resets_in_seconds?: number;
}

const pad = (value: number): string => String(value).padStart(2, '0');
const epochSeconds = (at: Date): number => Math.floor(at.getTime() / 1000);
const shownTime = (seconds: number): string =>
  new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');

// A rollout in today's date folder whose token_count events carry the given
// rate-limit snapshots, oldest first.
function writeRollout(
  home: string,
  snapshots: { primary: QuotaWindow | null; secondary: QuotaWindow | null }[],
): void {
  const now = new Date();
  const dayDir = path.join(
    home,
    'sessions',
    String(now.getFullYear()),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  );
  mkdirSync(dayDir, { recursive: true });
  const timestamp = now.toISOString();
  const lines = [
    { timestamp, type: 'session_meta', payload: { cwd: '/wt/a', timestamp } },
    ...snapshots.map((rateLimits) => ({
      timestamp,
      type: 'event_msg',
      payload: { type: 'token_count', info: null, rate_limits: rateLimits },
    })),
  ];
  writeFileSync(
    path.join(dayDir, 'rollout-2026-11-14T01-02-03-0199a7c2-3b1e-7d40-9a51-3c2b1f0e4d5a.jsonl'),
    lines.map((line) => JSON.stringify(line)).join('\n') + '\n',
  );
}

describe('pre-flight with codex', () => {
  let codexHome: string;
  const codex = stagesOn({ implement: 'codex', summarize: 'codex', review: 'codex', fix: 'codex', verify: 'codex' });

  beforeEach(() => {
    codexHome = mkdtempSync(path.join(tmpdir(), 'yaawn-codex-home-'));
    vi.stubEnv('CODEX_HOME', codexHome);
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(codexHome, { recursive: true, force: true });
  });

  it('blocks the launch naming the missing codex sign-in, and launches once signed in', async () => {
    const blocked = await checkedLanes(readyLaunch, codex);

    expect(blocked).toBeNull();
    expect(printed).toContain(
      `FAIL implement, summarize, review, fix, verify stages: agent codex — codex not signed in: no readable ${path.join(codexHome, 'auth.json')} (run codex login)`,
    );

    printed = [];
    writeFileSync(path.join(codexHome, 'auth.json'), '{}');
    const checked = await checkedLanes(readyLaunch, codex);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });

  it('warns before the launch when the last codex session used most of a quota window, and still launches', async () => {
    writeFileSync(path.join(codexHome, 'auth.json'), '{}');
    const resetsAt = epochSeconds(new Date()) + 2 * 3600;
    writeRollout(codexHome, [
      {
        primary: { used_percent: 91.6, window_minutes: 300, resets_at: resetsAt },
        secondary: { used_percent: 85, window_minutes: 10080, resets_in_seconds: 3600 },
      },
    ]);

    const checked = await checkedLanes(readyLaunch, codex);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed).toContain(
      `WARN codex quota: 92% of the 5h limit used (resets ${shownTime(resetsAt)}) — the run may hit the cap mid-run`,
    );
    expect(printed.find((line) => line.includes('of the weekly limit used'))).toMatch(
      /^WARN codex quota: 85% of the weekly limit used \(resets \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\) — the run may hit the cap mid-run$/,
    );
    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });

  it('does not warn about a window that has reset, a lower use, or an older snapshot', async () => {
    writeFileSync(path.join(codexHome, 'auth.json'), '{}');
    const now = epochSeconds(new Date());
    writeRollout(codexHome, [
      {
        primary: { used_percent: 99, window_minutes: 300, resets_at: now + 3600 },
        secondary: null,
      },
      {
        primary: { used_percent: 40, window_minutes: 300, resets_at: now + 3600 },
        secondary: { used_percent: 97, window_minutes: 10080, resets_at: now - 60 },
      },
    ]);

    const checked = await checkedLanes(readyLaunch, codex);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.join('\n')).not.toMatch(/WARN|FAIL/);
  });
});

describe('pre-flight with vibe signed in through the subscription login', () => {
  let vibeHome: string;

  beforeEach(() => {
    vibeHome = mkdtempSync(path.join(tmpdir(), 'yaawn-vibe-home-'));
    vi.stubEnv('VIBE_HOME', vibeHome);
    vi.stubEnv('MISTRAL_API_KEY', '');
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(vibeHome, { recursive: true, force: true });
  });

  it('launches with no API-key signal when the sign-in file names the oidc mechanism', async () => {
    writeFileSync(path.join(vibeHome, 'auth_mechanism.json'), JSON.stringify({ mechanism: 'oidc' }));

    await checkedLanes(readyLaunch, agent);

    expect(printed.join('\n')).not.toMatch(/FAIL/);
  });
});

describe('pre-flight with antigravity', () => {
  const antigravity = stagesOn({ review: 'antigravity' });
  const quotaWarning =
    'WARN antigravity quota: Google AI plans cap usage in rolling 5-hour and weekly windows that parallel lanes share — a lane that hits a cap waits until it resets; check /usage in agy before a long run';

  beforeEach(() => {
    vi.stubEnv('AGY_ADC_AUTH', 'true');
    fakeAgy.versionOutput = 'agy 1.5.19\n';
    fakeAgy.modelsExitCode = 0;
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: 'OPEN', blockedBy: [], assignee: 'me' }],
    ]);
  });

  it('warns about the Google AI plan quota before the lanes start, and still launches', async () => {
    const checked = await checkedLanes(readyLaunch, antigravity);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.slice(0, 3)).toEqual([
      'mode: parallel lanes (all at once, one worktree each)',
      '#5 — Issue 5',
      quotaWarning,
    ]);
  });

  it('warns about an agy below the pinned version, and still launches', async () => {
    fakeAgy.versionOutput = 'agy 1.5.10\n';

    const checked = await checkedLanes(readyLaunch, antigravity);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed).toContain(
      "WARN antigravity: agy 1.5.19+ recommended for yaawn's experimental Antigravity support (found 1.5.10)",
    );
  });

  it('blocks the launch when the auth smoke of a signed-in agy fails', async () => {
    fakeAgy.modelsExitCode = 1;

    const checked = await checkedLanes(readyLaunch, antigravity);

    expect(checked).toBeNull();
    expect(printed).toEqual([
      'FAIL review stage: agent antigravity — antigravity sign-in not working: agy models failed (run agy and sign in again, or check the AGY_ADC_AUTH credentials)',
    ]);
  });

  describe('with an effort saved for an antigravity stage', () => {
    const settingsFile = () => path.join(mainCopyDir, settingsPath);

    beforeEach(() => {
      mkdirSync(path.join(mainCopyDir, '.yaawn'), { recursive: true });
    });

    afterEach(() => {
      rmSync(settingsFile(), { force: true });
    });

    it('warns once per stage whose model slug overrides the saved effort, and still launches', async () => {
      writeFileSync(settingsFile(), JSON.stringify({ effort: { review: { default: 'low' } } }));

      const checked = await checkedLanes(readyLaunch, antigravity);

      expect(laneIssues(checked)).toEqual([5]);
      expect(printed.filter((line) => line.includes('names its own effort'))).toEqual([
        'WARN antigravity review stage: model gemini-4-neon-high names its own effort high, which wins over the effort low set for it — pick a slug ending in -low to run at low',
      ]);
    });

    it("prints no effort warning when the saved effort matches the model slug's", async () => {
      writeFileSync(settingsFile(), JSON.stringify({ effort: { review: { default: 'high' } } }));

      await checkedLanes(readyLaunch, antigravity);

      expect(printed.join('\n')).not.toMatch(/names its own effort/);
    });

    it('prints no effort warning for a stage on another agent', async () => {
      writeFileSync(settingsFile(), JSON.stringify({ effort: { implement: { default: 'low' } } }));

      await checkedLanes(readyLaunch, antigravity);

      expect(printed.join('\n')).not.toMatch(/names its own effort/);
    });
  });

  it('prints no antigravity warning for a launch without antigravity', async () => {
    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.join('\n')).not.toMatch(/WARN|antigravity/);
  });
});
