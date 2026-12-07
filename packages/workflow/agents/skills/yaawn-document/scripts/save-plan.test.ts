import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  type WorktreeSearch,
  findPlanFiles,
  groupingInputsChanged,
  inferIssue,
  inferenceCandidates,
  issueWorktreeOf,
  parseIssue,
  planCandidates,
  planPath,
  recordValueClass,
  resolvePlanDir,
  save,
} from './save-plan.js';
import {
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
  warnings,
} from '../../yaawn-implement/scripts/temp-git.fixture.js';
import { fakeIssue } from '../../../lib/yaawn-gh.fixture.js';
import {
  type BareLayoutProject,
  bareLayoutProject,
  gitIn as gitInLayout,
  publishBranch,
} from '../../../lib/yaawn-bare-layout.fixture.js';
import { plansDir } from '../../../lib/yaawn-paths.js';

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock('../../../lib/yaawn-gh.js', () => ({ gh: ghMock }));

const projectRoot = '/home/dev/repo';
const mainCopy = '/home/dev/repo/main';
const ownWorktree = '/home/dev/repo/yaawn-55-save-plan';
const otherWorktree = '/home/dev/repo/yaawn-7-other-issue';

const porcelain = [
  `worktree ${projectRoot}`,
  'bare',
  '',
  `worktree ${mainCopy}`,
  'HEAD 1111111111111111111111111111111111111111',
  'branch refs/heads/main',
  '',
  `worktree ${ownWorktree}`,
  'HEAD 2222222222222222222222222222222222222222',
  'branch refs/heads/yaawn/55-save-plan',
  '',
  `worktree ${otherWorktree}`,
  'HEAD 3333333333333333333333333333333333333333',
  'branch refs/heads/yaawn/7-other-issue',
  '',
].join('\n');

const search = (currentToplevel: string): WorktreeSearch => ({
  porcelain,
  currentToplevel,
  defaultBranches: ['main'],
});

const holding =
  (...worktrees: string[]) =>
  (file: string): boolean =>
    worktrees.some((worktree) => file === planPath(worktree, 55));

const plansBy =
  (plans: Record<string, string[]>) =>
  (worktree: string): string[] =>
    plans[worktree] ?? [];

describe('parseIssue', () => {
  it('accepts a positive integer', () => {
    expect(parseIssue('55')).toBe(55);
  });

  it('rejects zero', () => {
    expect(parseIssue('0')).toBeNull();
  });

  it('rejects a path traversal attempt', () => {
    expect(parseIssue('../55')).toBeNull();
  });

  it('rejects a missing argument', () => {
    expect(parseIssue(undefined)).toBeNull();
  });
});

describe('issueWorktreeOf', () => {
  it("searches the issue's checkout", () => {
    expect(
      issueWorktreeOf({ kind: 'checkout', path: ownWorktree, branch: 'yaawn/55-save-plan', locked: false }),
    ).toEqual({ ok: true, value: ownWorktree });
  });

  it('searches no issue worktree when the branch has no checkout', () => {
    expect(
      issueWorktreeOf({ kind: 'open', path: ownWorktree, branch: 'yaawn/55-save-plan', remote: 'origin' }),
    ).toEqual({ ok: true, value: null });
  });

  it('searches no issue worktree when the issue has no branch', () => {
    expect(issueWorktreeOf({ kind: 'none' })).toEqual({ ok: true, value: null });
  });

  it("stops with the resolver's reason and fix when the lookup fails", () => {
    expect(
      issueWorktreeOf({ kind: 'fail', reason: 'remote unreachable', fix: 'check the network' }),
    ).toEqual({ ok: false, reason: 'remote unreachable; check the network' });
  });
});

describe('planCandidates', () => {
  it("orders the issue's own worktree, the current one, then the main copy", () => {
    expect(planCandidates(ownWorktree, search(otherWorktree))).toEqual([
      ownWorktree,
      otherWorktree,
      mainCopy,
    ]);
  });

  it("lists the current worktree once when it is the issue's own", () => {
    expect(planCandidates(ownWorktree, search(ownWorktree))).toEqual([
      ownWorktree,
      mainCopy,
    ]);
  });

  it("skips the issue's own worktree when the issue has none", () => {
    expect(planCandidates(null, search(mainCopy))).toEqual([mainCopy]);
  });
});

describe('resolvePlanDir', () => {
  const candidates = planCandidates(ownWorktree, search(otherWorktree));

  it("uses the issue's own worktree when it holds the plan", () => {
    expect(
      resolvePlanDir(55, candidates, holding(otherWorktree, ownWorktree, mainCopy)),
    ).toEqual({ ok: true, value: ownWorktree });
  });

  it('finds the plan in the current worktree', () => {
    expect(resolvePlanDir(55, candidates, holding(otherWorktree))).toEqual({
      ok: true,
      value: otherWorktree,
    });
  });

  it('finds the plan in the main copy', () => {
    expect(resolvePlanDir(55, candidates, holding(mainCopy))).toEqual({
      ok: true,
      value: mainCopy,
    });
  });

  it('tells the user to run /yaawn-design when no worktree holds the plan', () => {
    const resolution = resolvePlanDir(55, candidates, holding());
    expect(resolution.ok ? '' : resolution.reason).toContain(
      'run /yaawn-design 55 first',
    );
  });

  it('names every holder when several worktrees hold the plan', () => {
    const resolution = resolvePlanDir(
      55,
      candidates,
      holding(otherWorktree, mainCopy),
    );
    expect(resolution.ok ? '' : resolution.reason).toMatch(
      new RegExp(`${otherWorktree}[\\s\\S]*${mainCopy}`),
    );
  });

  it('searches only the current directory when git is unavailable', () => {
    expect(resolvePlanDir(55, ['/work'], holding('/work'))).toEqual({
      ok: true,
      value: '/work',
    });
  });
});

describe('findPlanFiles after a rename', () => {
  let scratch: string;
  let previousCwd: string;
  let project: BareLayoutProject;

  const oldBranch = 'yaawn/5-old-title';
  const oldFolder = (): string => path.join(project.project, 'yaawn-5-old-title');

  const writePlan = (worktree: string): void => {
    mkdirSync(path.join(worktree, plansDir), { recursive: true });
    writeFileSync(planPath(worktree, 5), '# plan\n');
  };

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-save-plan-')));
    previousCwd = process.cwd();
    project = bareLayoutProject(scratch);
    process.chdir(project.mainCopy);
    gitInLayout(project.mainCopy, ['worktree', 'add', '-q', '-b', oldBranch, oldFolder()]);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it("finds the plan in the renamed issue's old checkout", () => {
    writePlan(oldFolder());
    expect(findPlanFiles(5).worktree).toBe(oldFolder());
  });

  it('stops with the two-branch message when the issue has two branches', () => {
    writePlan(oldFolder());
    publishBranch(project.publisher, 'yaawn/5-new-title');
    expect(() => findPlanFiles(5)).toThrow(
      `#5 has more than one branch — ${oldBranch} (worktree ${oldFolder()}), yaawn/5-new-title (on origin only); keep one, then rerun`,
    );
  });
});

describe('inferenceCandidates', () => {
  it('lists the current worktree, every issue worktree, then the main copy', () => {
    expect(inferenceCandidates(search(mainCopy))).toEqual([
      mainCopy,
      ownWorktree,
      otherWorktree,
    ]);
  });
});

describe('inferIssue', () => {
  const candidates = inferenceCandidates(search(otherWorktree));

  it('uses the only plan file found', () => {
    expect(
      inferIssue(candidates, plansBy({ [ownWorktree]: ['yaawn-55-plan.md'] })),
    ).toEqual({ ok: true, value: 55 });
  });

  it('asks which issue when the current worktree and another one hold different plans', () => {
    const resolution = inferIssue(
      candidates,
      plansBy({
        [otherWorktree]: ['yaawn-7-plan.md'],
        [ownWorktree]: ['yaawn-55-plan.md'],
      }),
    );
    expect(resolution.ok ? '' : resolution.reason).toContain('several plan files found');
  });

  it('counts the same issue in several worktrees as one match', () => {
    expect(
      inferIssue(
        candidates,
        plansBy({
          [otherWorktree]: ['yaawn-55-plan.md'],
          [ownWorktree]: ['yaawn-55-plan.md'],
        }),
      ),
    ).toEqual({ ok: true, value: 55 });
  });

  it('ignores files that are not plan files', () => {
    expect(
      inferIssue(
        candidates,
        plansBy({
          [ownWorktree]: ['yaawn-55-plan.md', 'yaawn-55-human-readable.md'],
        }),
      ),
    ).toEqual({ ok: true, value: 55 });
  });

  it('asks which issue when several plan files are found', () => {
    const resolution = inferIssue(
      candidates,
      plansBy({
        [ownWorktree]: ['yaawn-55-plan.md'],
        [mainCopy]: ['yaawn-12-plan.md'],
      }),
    );
    expect(resolution.ok ? '' : resolution.reason).toContain('#12 in');
  });

  it('asks for the issue number when no plan file is found', () => {
    expect(inferIssue(candidates, plansBy({})).ok).toBe(false);
  });
});

describe('groupingInputsChanged', () => {
  const body = '## Implementation Plan\n\n### Files to Change\n\n- `a.ts`\n';

  it('reports a change of the native blockedBy set, but not a new order of the same blockers', () => {
    expect(groupingInputsChanged({ body, blockedBy: [3, 4] }, { body, blockedBy: [3, 5] })).toBe(true);
    expect(groupingInputsChanged({ body, blockedBy: [3, 4] }, { body, blockedBy: [4, 3] })).toBe(false);
  });

  it('reports a change when either blockedBy set could not be read', () => {
    expect(groupingInputsChanged({ body, blockedBy: null }, { body, blockedBy: [3] })).toBe(true);
    expect(groupingInputsChanged({ body, blockedBy: [3] }, { body, blockedBy: null })).toBe(true);
  });

  it('ignores a Depends-on line in the body', () => {
    const withLine = `**Depends on:** #9\n\n${body}`;
    expect(groupingInputsChanged({ body, blockedBy: [] }, { body: withLine, blockedBy: [] })).toBe(false);
  });
});

describe('recordValueClass', () => {
  const now = new Date('2026-11-17T10:00:00.000Z');
  let worktree = '';

  const bodyWithDecisions = (...rows: string[]): string =>
    [
      '## Implementation Plan',
      '',
      '### Design Decisions',
      '',
      '| #   | Decision | Choice | Rationale |',
      '| --- | -------- | ------ | --------- |',
      ...rows,
      '',
      '### LLM Plan',
      '',
      '1. Build it',
      '',
    ].join('\n');

  const bodyDeciding = (valueType: string): string =>
    bodyWithDecisions(`| 1   | Value type | ${valueType} | Users asked for it |`);

  const undecided = bodyWithDecisions('| 1   | Rollout strategy | Ship directly | CLI orchestrator |');

  const logPath = (): string => path.join(worktree, '.yaawn', 'metrics', 'runs', 'yaawn-55.jsonl');

  const loggedLines = (): unknown[] =>
    readFileSync(logPath(), 'utf-8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as unknown);

  const valueClassLine = (label: string): unknown => ({
    type: 'outcome',
    timestamp: now.toISOString(),
    issue: 55,
    kind: 'value-class',
    label,
  });

  const addedLabels = (): string[] =>
    ghMock.mock.calls
      .map(([args]) => args as string[])
      .filter((args) => args[0] === 'issue' && args[3] === '--add-label')
      .map((args) => args[4] ?? '');

  const silenceConsole = (): void => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  };

  const loggedWarnings = (): string[] =>
    vi
      .mocked(console.log)
      .mock.calls.map((call) => String(call[0]))
      .filter((line) => line.startsWith('WARN'));

  afterEach(() => {
    ghMock.mockReset();
    vi.restoreAllMocks();
    if (worktree) rmSync(worktree, { recursive: true, force: true });
    worktree = '';
  });

  it("commits the value-class line and pushes it to the branch's upstream", async () => {
    worktree = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-')));
    const repo = path.join(worktree, 'yaawn-55-worktree');
    initGitRepo(repo);
    initRemote(repo);
    silenceConsole();
    ghMock.mockResolvedValue('');

    await recordValueClass(55, { before: undecided, after: bodyDeciding('Customer') }, repo, now);

    expect(lastMessage(repo)).toBe('chore(yaawn): record value class outcome for #55\n\nrefs #55');
    expect(pushedHead(repo)).toBe(head(repo));
    expect(warnings()).toEqual([]);
    expect(console.log).toHaveBeenCalledWith(
      `value class recorded, committed and pushed: ${path.join(repo, '.yaawn', 'metrics', 'runs', 'yaawn-55.jsonl')}`,
    );
  });

  it("labels the issue with its value class, creating the label, and records it in the issue's log", async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();
    ghMock.mockImplementation(async (args: string[]) =>
      args[0] === 'issue' && args[1] === 'view' ? 'bug\nYaawn: Value: Efficiency\n' : '',
    );

    await recordValueClass(55, { before: undecided, after: bodyDeciding('Customer') }, worktree, now);

    const calls = ghMock.mock.calls.map(([args]) => args as string[]);
    expect(calls).toContainEqual(expect.arrayContaining(['label', 'create', 'Yaawn: Value: Customer']));
    expect(calls).toContainEqual(['issue', 'edit', '55', '--add-label', 'Yaawn: Value: Customer']);
    expect(calls).toContainEqual(['issue', 'edit', '55', '--remove-label', 'Yaawn: Value: Efficiency']);
    expect(loggedLines()).toEqual([valueClassLine('Yaawn: Value: Customer')]);
  });

  it('keeps the value-class line and warns once when the push is rejected', async () => {
    worktree = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-')));
    const repo = path.join(worktree, 'yaawn-55-worktree');
    initGitRepo(repo);
    initRemote(repo);
    rejectPushes(repo);
    silenceConsole();
    ghMock.mockResolvedValue('');

    await recordValueClass(55, { before: undecided, after: bodyDeciding('Customer') }, repo, now);

    expect(lastMessage(repo)).toBe('chore(yaawn): record value class outcome for #55\n\nrefs #55');
    expect(pushedHead(repo)).not.toBe(head(repo));
    expect([...warnings(), ...loggedWarnings()]).toEqual([
      `WARN value class recorded, not committed and pushed: ${path.join(repo, '.yaawn', 'metrics', 'runs', 'yaawn-55.jsonl')} — auto-push skipped (remote: push rejected)`,
    ]);
  });

  it('still records the value class when the label cannot be set', async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();
    ghMock.mockRejectedValue(new Error('gh: not logged in'));

    await recordValueClass(55, { before: undecided, after: bodyDeciding('Customer') }, worktree, now);

    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Yaawn: Value: Customer'));
    expect(loggedLines()).toEqual([valueClassLine('Yaawn: Value: Customer')]);
  });

  it('neither labels the issue nor writes its log when the plan decided no value type', async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();

    await recordValueClass(55, { before: undecided, after: bodyDeciding('Fun') }, worktree, now);

    expect(ghMock).not.toHaveBeenCalled();
    expect(() => readFileSync(logPath())).toThrow();
  });

  it('carries the value type decided in refinement forward when the new plan has no value type row', async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();
    ghMock.mockResolvedValue('');

    await recordValueClass(55, { before: bodyDeciding('Future value'), after: undecided }, worktree, now);

    expect(addedLabels()).toEqual(['Yaawn: Value: Future']);
    expect(loggedLines()).toEqual([valueClassLine('Yaawn: Value: Future')]);
  });

  it("records the new plan's value type over the one decided in refinement", async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();
    ghMock.mockResolvedValue('');

    await recordValueClass(55, { before: bodyDeciding('Future'), after: bodyDeciding('Market') }, worktree, now);

    expect(addedLabels()).toEqual(['Yaawn: Value: Market']);
    expect(loggedLines()).toEqual([valueClassLine('Yaawn: Value: Market')]);
  });

  it("does not fall back to the refinement's value type when the new plan's choice is ambiguous", async () => {
    worktree = mkdtempSync(path.join(tmpdir(), 'yaawn-value-class-'));
    silenceConsole();

    await recordValueClass(55, { before: bodyDeciding('Future'), after: bodyDeciding('Customer/Future') }, worktree, now);

    expect(ghMock).not.toHaveBeenCalled();
    expect(() => readFileSync(logPath())).toThrow();
  });
});

describe('save', () => {
  let worktree = '';

  const plan = [
    '### Questions',
    '',
    '| #   | Questions | Owner | Answer |',
    '| --- | --------- | ----- | ------ |',
    '',
    '### Design Decisions',
    '',
    '| #   | Decision | Choice | Rationale |',
    '| --- | -------- | ------ | --------- |',
    '| 1   | Rollout strategy | Ship directly | small change |',
    '',
    '### Files to Change',
    '',
    '- `src/a.ts`',
    '',
    '### LLM Plan',
    '',
    '1. Build it',
    '',
  ].join('\n');

  afterEach(() => {
    ghMock.mockReset();
    vi.restoreAllMocks();
    if (worktree) rmSync(worktree, { recursive: true, force: true });
    worktree = '';
  });

  // Writes the plan files of issue 55 into a fresh worktree and returns them.
  const planFiles = () => {
    worktree = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-save-')));
    const humanReadable = path.join(path.dirname(planPath(worktree, 55)), 'yaawn-55-human-readable.md');
    mkdirSync(path.dirname(planPath(worktree, 55)), { recursive: true });
    writeFileSync(planPath(worktree, 55), plan);
    writeFileSync(humanReadable, 'It changes.\n');
    return { worktree, plan: planPath(worktree, 55), humanReadable };
  };

  const printed = (): string[] =>
    vi.mocked(console.log).mock.calls.map((call) => call.map(String).join(' '));

  it('moves an issue labelled To Be Documented to To Be Implemented', async () => {
    const files = planFiles();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const labels = fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Documented']);

    await save(55, files);

    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Implemented']);
  });

  it('leaves only To Be Implemented on an issue that carried To Be Refined and To Be Documented', async () => {
    const files = planFiles();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const labels = fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Refined', 'Yaawn: To Be Documented']);

    await save(55, files);

    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Implemented']);
  });

  it('still saves the plan and warns with the rerun command when the label move fails', async () => {
    const files = planFiles();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const labels = fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Documented']);
    const fakeGh = ghMock.getMockImplementation();
    ghMock.mockImplementation(async (args: string[]) => {
      if (args.includes('--add-label')) throw new Error('HTTP 502: Bad Gateway\nretry later');
      return fakeGh?.(args);
    });

    await expect(save(55, files)).resolves.toBeUndefined();

    expect(ghMock).toHaveBeenCalledWith(['issue', 'edit', '55', '--body-file', expect.any(String)]);
    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Documented']);
    expect(printed()).toContain(
      'WARN state label not moved — HTTP 502: Bad Gateway; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 55 document',
    );
  });
});
