import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bareLayoutProject, gitIn } from '../../../lib/yaawn-bare-layout.fixture.js';
import { listQuestions, main } from './overnight.js';

interface FakeIssue {
  state: 'OPEN' | 'CLOSED';
  blockedBy: number[];
  question: string | null;
}

// The ready issues of the fake repository, keyed by issue number.
const fakeRepository = vi.hoisted(() => ({
  issues: new Map<number, FakeIssue>(),
}));

vi.mock('../../../lib/yaawn-gh.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/yaawn-gh.js')>();
  const body = (question: string | null): string =>
    question === null
      ? '### LLM Plan\n\n1. Do it.\n'
      : `### Questions\n\n| # | Questions | Owner | Answer |\n| --- | --- | --- | --- |\n| 1 | ${question} | me | |\n`;

  const gh = async (args: string[]): Promise<string> => {
    if (args[0] === 'issue' && args[1] === 'list') {
      return [...fakeRepository.issues]
        .filter(([, issue]) => issue.state === 'OPEN')
        .map(([number]) => number)
        .join('\n');
    }
    if (args[0] === 'issue' && args[1] === 'view') {
      const number = Number(args[2]);
      const question = fakeRepository.issues.get(number)?.question ?? null;
      return JSON.stringify({ number, title: `Issue ${number}`, body: body(question), labels: [] });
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

  return { ...actual, gh, ghRepositoryGraphql };
});

let printed: string[] = [];

beforeEach(() => {
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    printed.push(String(line));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('questions overview with native blocking links', () => {
  it('lists blocked ready issues as blocked and skips their questions', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { state: 'OPEN', blockedBy: [], question: 'Which port?' }],
      [10, { state: 'OPEN', blockedBy: [5], question: 'Which colour?' }],
    ]);

    await listQuestions(['--ready']);

    expect(printed).toContain('#10 — blocked by open #5 (picked up once #5 closes)');
    expect(printed).toContain('#5 1 Which port?');
    expect(printed.join('\n')).not.toMatch(/Which colour\?|FAIL/);
  });
});

describe('the removed --agent flag', () => {
  it('errors with a hint to re-run the setup instead of choosing a run-wide agent', async () => {
    fakeRepository.issues = new Map<number, FakeIssue>();

    await expect(main(['questions', '--ready', '--agent', 'claude'])).rejects.toThrow(
      /--agent is no longer supported.*re-run the setup \(npx @yaawn\/workflow\)/,
    );
  });
});

describe('the lane command after the issue was renamed', () => {
  let scratch: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-overnight-lane-')));
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  // The fake issue's title is `Issue 203`, which slugs to `issue-203`; the
  // checkout keeps the name it got before the rename.
  it('runs in the old checkout instead of refusing it as the wrong worktree', async () => {
    const { project, mainCopy } = bareLayoutProject(scratch);
    const oldCheckout = path.join(project, 'yaawn-203-old-name');
    gitIn(mainCopy, ['worktree', 'add', '-q', '-b', 'yaawn/203-old-name', oldCheckout]);
    process.chdir(oldCheckout);

    const lane = main(['lane', '203']);

    // The next guard — the worktree's own orchestrator copy — is reached.
    await expect(lane).rejects.toThrow(/must run its own worktree's/);
    await expect(lane).rejects.not.toThrow(/must run in its worktree/);
  });

  it('still refuses to run in the main copy', async () => {
    const { project, mainCopy } = bareLayoutProject(scratch);
    gitIn(mainCopy, [
      'worktree', 'add', '-q', '-b', 'yaawn/203-old-name', path.join(project, 'yaawn-203-old-name'),
    ]);
    process.chdir(mainCopy);

    await expect(main(['lane', '203'])).rejects.toThrow(
      /lane #203 must run in its worktree .*yaawn-203-old-name/,
    );
  });
});
