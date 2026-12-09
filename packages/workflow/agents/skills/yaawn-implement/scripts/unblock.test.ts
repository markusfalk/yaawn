import { describe, expect, it } from 'vitest';
import {
  type Blocker,
  blockerCause,
  isOutsideBlocker,
  unblockLine,
  unblockLineNote,
  verdictBlocker,
} from './unblock.js';

describe('unblockLine for an outside cause', () => {
  it('names the expired agent login and its login command', () => {
    expect(
      unblockLine({
        kind: 'outside',
        cause: { kind: 'expired-login', tool: 'claude' },
      }),
    ).toBe(
      '**To unblock:** claude login expired — re-authentication needed: run `claude auth login` on this machine, then relaunch the run',
    );
  });

  it('names the expired gh login and its login command', () => {
    expect(
      unblockLine({ kind: 'outside', cause: { kind: 'expired-login', tool: 'gh' } }),
    ).toBe(
      '**To unblock:** gh login expired — re-authentication needed: run `gh auth login` on this machine, then relaunch the run',
    );
  });

  it('names the undeclared tool and what needs it', () => {
    expect(
      unblockLine({
        kind: 'outside',
        cause: { kind: 'undeclared-tool', tool: 'shellcheck' },
        subject: 'npm run lint',
      }),
    ).toBe(
      '**To unblock:** npm run lint needs shellcheck, which the project declares nowhere — install it, then relaunch the lane',
    );
  });

  it('asks to free disk space on a full disk', () => {
    expect(unblockLine({ kind: 'outside', cause: { kind: 'full-disk' } })).toBe(
      '**To unblock:** the disk is full — free space on this machine, then relaunch the run',
    );
  });

  it('names the tool that stayed unreachable through a lasting outage', () => {
    expect(
      unblockLine({
        kind: 'outside',
        cause: { kind: 'lasting-outage', tool: 'codex' },
      }),
    ).toBe(
      "**To unblock:** codex stayed unreachable for about an hour — check its service status and this machine's network, then relaunch the run",
    );
  });

  it('keeps a command that needs an undeclared tool one plain line', () => {
    expect(
      unblockLine({
        kind: 'outside',
        cause: { kind: 'undeclared-tool', tool: 'shellcheck' },
        subject: 'npm `run` | *lint*\u001b[2J\nrm',
      }),
    ).toBe(
      '**To unblock:** npm run lint 2J rm needs shellcheck, which the project declares nowhere — install it, then relaunch the lane',
    );
  });
});

describe('unblockLine for an outside cause a repair verdict names', () => {
  it('asks to log in to the coding agent again on an expired login', () => {
    expect(
      unblockLine({
        kind: 'outside-verdict',
        verdict: { status: 'outside', cause: 'expired login' },
      }),
    ).toBe(
      '**To unblock:** a repair found an expired login — log in to the coding agent again, then relaunch the lane',
    );
  });

  it('asks to free disk space on a full disk', () => {
    expect(
      unblockLine({
        kind: 'outside-verdict',
        verdict: { status: 'outside', cause: 'full disk' },
      }),
    ).toBe(
      '**To unblock:** the disk is full — free space on this machine, then relaunch the run',
    );
  });

  it('asks to install the undeclared tool, keeping the agent-named tool plain', () => {
    expect(
      unblockLine({
        kind: 'outside-verdict',
        verdict: {
          status: 'outside',
          cause: 'undeclared tool',
          tool: 'shell`check`<b>',
        },
      }),
    ).toBe(
      '**To unblock:** a repair needs shellcheckb, which the project declares nowhere — install it, then relaunch the lane',
    );
  });
});

describe('unblockLine for a failure inside the issue', () => {
  const abortedConflict = (files: string[]) =>
    ({ kind: 'conflict', files, ref: 'refs/remotes/origin/main', aborted: true }) as const;
  const abortedConflictAction =
    'the run aborted that merge: merge refs/remotes/origin/main into the branch again, resolve the conflicts by hand, commit the merge, then relaunch the lane';

  it('names the conflicting files of an unresolvable main conflict', () => {
    expect(unblockLine(abortedConflict(['shared.txt', 'src/a.ts']))).toBe(
      `**To unblock:** merging main into the branch conflicts in shared.txt, src/a.ts — ${abortedConflictAction}`,
    );
  });

  it('names at most 5 conflicting files and counts the rest', () => {
    expect(
      unblockLine(abortedConflict(['a', 'b', 'c', 'd', 'e', 'f', 'g'])),
    ).toBe(
      `**To unblock:** merging main into the branch conflicts in a, b, c, d, e and 2 more files — ${abortedConflictAction}`,
    );
  });

  it('keeps a conflicting file name one plain line', () => {
    expect(unblockLine(abortedConflict(['sha`red\n.txt']))).toBe(
      `**To unblock:** merging main into the branch conflicts in shared .txt — ${abortedConflictAction}`,
    );
  });

  it('asks to resolve and commit the merge still in progress when the run could not abort it', () => {
    expect(
      unblockLine({
        kind: 'conflict',
        files: ['shared.txt'],
        ref: 'refs/remotes/origin/main',
        aborted: false,
      }),
    ).toBe(
      '**To unblock:** merging main into the branch conflicts in shared.txt — resolve the conflict by hand, commit the merge, then relaunch the lane',
    );
  });

  it('names the test file a repair weakened', () => {
    expect(
      unblockLine({ kind: 'weakened-test', stage: 'fix', files: ['feature.test.ts'] }),
    ).toBe(
      "**To unblock:** a repair weakened a test in feature.test.ts — restore its checks by hand, delete the fix stage's saved repair diffs in .yaawn/plans/, then relaunch the lane",
    );
  });

  it('names the changed files the review cannot list', () => {
    expect(unblockLine({ kind: 'unlistable-files', files: ['my file.ts', 'src/$x.ts'] })).toBe(
      '**To unblock:** changed file names outside the reviewable character set: my file.ts, src/$x.ts — rename them, then relaunch the lane',
    );
  });

  it('names at most 5 files the review cannot list and counts the rest', () => {
    const files = ['a b', 'c d', 'e f', 'g h', 'i j', 'k l', 'm n'];

    expect(unblockLine({ kind: 'unlistable-files', files })).toBe(
      '**To unblock:** changed file names outside the reviewable character set: a b, c d, e f, g h, i j and 2 more files — rename them, then relaunch the lane',
    );
  });

  it('keeps a file name the review cannot list one plain line', () => {
    expect(unblockLine({ kind: 'unlistable-files', files: ['a\nb `<x>`.ts'] })).toBe(
      '**To unblock:** changed file names outside the reviewable character set: a b x.ts — rename them, then relaunch the lane',
    );
  });

  it('names the error of a change listing that failed', () => {
    expect(
      unblockLine({ kind: 'review-listing-failed', message: 'git diff exited with code 128' }),
    ).toBe(
      '**To unblock:** the review could not list the change: git diff exited with code 128 — fix the cause, then relaunch the lane',
    );
  });

  it('cuts a listing error longer than 150 characters', () => {
    expect(unblockLine({ kind: 'review-listing-failed', message: 'x'.repeat(200) })).toBe(
      `**To unblock:** the review could not list the change: ${'x'.repeat(150)}… — fix the cause, then relaunch the lane`,
    );
  });

  it('asks to rework the plan for a blocked plan step', () => {
    expect(
      unblockLine({ kind: 'blocked', at: { kind: 'plan-step', step: 3 } }),
    ).toBe('**To unblock:** plan step 3 cannot pass — rework the plan');
  });

  it('asks to rework the plan for a blocked fix step', () => {
    expect(
      unblockLine({ kind: 'blocked', at: { kind: 'fix-step', step: 2 } }),
    ).toBe('**To unblock:** fix step 2 cannot pass — rework the plan');
  });

  it('asks to rework the plan for a blocked verification command', () => {
    expect(
      unblockLine({
        kind: 'blocked',
        at: { kind: 'verification-command', step: 2, command: 'npm test' },
      }),
    ).toBe(
      '**To unblock:** verification command 2 (npm test) cannot pass — rework the plan',
    );
  });

  it("asks to install or log in to the stage's agent when it is not ready", () => {
    expect(
      unblockLine({ kind: 'agent-not-ready', stage: 'review', agent: 'claude' }),
    ).toBe(
      "**To unblock:** the review stage's agent claude is not ready — install it or log in to it again, then relaunch the lane",
    );
  });

  it('names the stage of a failure without a named cause', () => {
    expect(unblockLine({ kind: 'stage-failed', stage: 'summarize' })).toBe(
      '**To unblock:** the summarize stage failed — fix the cause, then relaunch the lane',
    );
  });

  it('names the stage a lane ended in without a result', () => {
    expect(unblockLine({ kind: 'lane-ended', stage: 'review' })).toBe(
      '**To unblock:** the lane ended without a result in the review stage — relaunch the lane',
    );
  });

  it('says a lane ended before its first stage without a result', () => {
    expect(unblockLine({ kind: 'lane-ended', stage: 'started' })).toBe(
      '**To unblock:** the lane ended without a result before its first stage — relaunch the lane',
    );
  });
});

describe('a yaawn defect a repair verdict names', () => {
  const defects = [
    { file: '.yaawn/skills/yaawn-implement/SKILL.md', symptom: 'step 3 names a missing script' },
  ];
  const blocker = verdictBlocker(
    { status: 'outside', cause: 'yaawn defect', outOfIssue: [], yaawnDefects: defects },
    { kind: 'plan-step', step: 3 },
  );

  it('fails the target with the yaawn-defect cause', () => {
    expect({
      blocker,
      cause: blocker === null ? null : blockerCause(blocker),
    }).toEqual({
      blocker: { kind: 'yaawn-defect', at: { kind: 'plan-step', step: 3 } },
      cause: 'yaawn-defect',
    });
  });

  it('is no outside blocker, so the lane still runs its next targets', () => {
    expect(blocker === null ? null : isOutsideBlocker(blocker)).toBe(false);
  });

  it('asks to report the listed defects to yaawn', () => {
    expect(blocker === null ? null : unblockLine(blocker)).toBe(
      '**To unblock:** plan step 3 is blocked by a defect in an installed yaawn file — report the yaawn defects listed above to yaawn, update yaawn once fixed, then relaunch the lane',
    );
  });
});

describe('unblockLine for a stage that gave up', () => {
  const gaveUp = (at: Extract<Blocker, { kind: 'gave-up' }>['at']): string =>
    unblockLine({ kind: 'gave-up', at });

  it('names the plan step implement stuck on', () => {
    expect(gaveUp({ kind: 'plan-step', step: 3 })).toBe(
      '**To unblock:** plan step 3 is still unchecked — finish it by hand, then relaunch the lane',
    );
  });

  it('names the fix step the fix stage stuck on', () => {
    expect(gaveUp({ kind: 'fix-step', step: 2 })).toBe(
      '**To unblock:** fix step 2 is still unchecked — finish it by hand, then relaunch the lane',
    );
  });

  it('names the fix steps when the fix pass names no step number', () => {
    expect(gaveUp({ kind: 'fix-step', step: null })).toBe(
      '**To unblock:** the fix steps are still unchecked — finish them by hand, then relaunch the lane',
    );
  });

  it('names the perspective, the cycle, and the part of a review without a readable report', () => {
    expect(
      gaveUp({
        kind: 'review-chunk',
        perspective: 'Security & privacy',
        cycle: 1,
        part: { index: 2, count: 3 },
      }),
    ).toBe(
      "**To unblock:** the Security & privacy review (cycle 1, part 2 of 3) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });

  it('names the whole-change pass of a review without a readable report', () => {
    expect(
      gaveUp({
        kind: 'review-chunk',
        perspective: 'API & contract design',
        cycle: 2,
        part: 'whole',
      }),
    ).toBe(
      "**To unblock:** the API & contract design review (cycle 2, whole-change pass) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });

  it('names the stage whose repair review has no readable report', () => {
    expect(gaveUp({ kind: 'repair-review', stage: 'fix' })).toBe(
      "**To unblock:** the fix stage's repair review has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });

  it('names the verification command and its number verify stuck on', () => {
    expect(
      gaveUp({ kind: 'verification-command', step: 2, command: 'npm test' }),
    ).toBe(
      '**To unblock:** verification command 2 (npm test) still fails — fix it by hand, then relaunch the lane',
    );
  });

  it('keeps the command one plain line without markdown structure', () => {
    expect(
      gaveUp({
        kind: 'verification-command',
        step: 2,
        command: 'npm `test` | *x*\u001b[2J\nrm',
      }),
    ).toBe(
      '**To unblock:** verification command 2 (npm test x 2J rm) still fails — fix it by hand, then relaunch the lane',
    );
  });

  it('caps a long command so the line stays at most 300 characters and keeps its action', () => {
    const line = gaveUp({
      kind: 'verification-command',
      step: 2,
      command: 'x'.repeat(500),
    });

    expect({
      short: line.length <= 300,
      action: line.endsWith('still fails — fix it by hand, then relaunch the lane'),
    }).toEqual({ short: true, action: true });
  });
});

describe('unblockLineNote', () => {
  it('is the To-unblock text as its cause and its hint', () => {
    expect(unblockLineNote({ kind: 'blocked', at: { kind: 'plan-step', step: 3 } })).toEqual({
      cause: 'plan step 3 cannot pass',
      hint: 'rework the plan',
    });
  });

  it('keeps a cause whose command holds the separator whole, apart from the hint', () => {
    const blocker: Blocker = {
      kind: 'gave-up',
      at: { kind: 'verification-command', step: 2, command: 'npm test — --run' },
    };

    expect(unblockLineNote(blocker)).toEqual({
      cause: 'verification command 2 (npm test — --run) still fails',
      hint: 'fix it by hand, then relaunch the lane',
    });
  });

  it('keeps a cause whose conflict files hold the separator whole, apart from the hint', () => {
    const blocker: Blocker = { kind: 'conflict', files: ['a — b.ts'], ref: 'origin/main', aborted: false };

    expect(unblockLineNote(blocker)).toEqual({
      cause: 'merging main into the branch conflicts in a — b.ts',
      hint: 'resolve the conflict by hand, commit the merge, then relaunch the lane',
    });
  });

  it.each<[string, Blocker]>([
    ["an agent's expired login", { kind: 'outside', cause: { kind: 'expired-login', tool: 'claude' } }],
    ['a full disk', { kind: 'outside', cause: { kind: 'full-disk' } }],
    ['a main conflict', { kind: 'conflict', files: ['a.ts'], ref: 'origin/main', aborted: true }],
    ['a weakened test', { kind: 'weakened-test', stage: 'fix', files: ['a.test.ts'] }],
    ['changed files the review cannot list', { kind: 'unlistable-files', files: ['a b.ts'] }],
    ['a change listing that failed', { kind: 'review-listing-failed', message: 'git failed' }],
    ['an agent that is not ready', { kind: 'agent-not-ready', stage: 'review', agent: 'claude' }],
    ['a lane that ended without a result', { kind: 'lane-ended', stage: 'review' }],
    ['a lane that failed after its result', { kind: 'lane-failed-after-result' }],
  ])('joins to the To-unblock text of %s', (_name, blocker) => {
    const { cause, hint } = unblockLineNote(blocker);

    expect(unblockLine(blocker)).toBe(`**To unblock:** ${cause} — ${hint}`);
  });
});

describe('blockerCause', () => {
  it.each<[string, Blocker, string]>([
    ["an agent's expired login", { kind: 'outside', cause: { kind: 'expired-login', tool: 'claude' } }, 'agent-login'],
    ["gh's expired login", { kind: 'outside', cause: { kind: 'expired-login', tool: 'gh' } }, 'gh-login'],
    ["an agent's lasting outage", { kind: 'outside', cause: { kind: 'lasting-outage', tool: 'codex' } }, 'agent-outage'],
    ["gh's lasting outage", { kind: 'outside', cause: { kind: 'lasting-outage', tool: 'gh' } }, 'github-outage'],
    ['a full disk', { kind: 'outside', cause: { kind: 'full-disk' } }, 'disk-full'],
    ['an undeclared tool', { kind: 'outside', cause: { kind: 'undeclared-tool', tool: 'jq' } }, 'undeclared-tool'],
    ["a repair's expired login", { kind: 'outside-verdict', verdict: { status: 'outside', cause: 'expired login' } }, 'agent-login'],
    ["a repair's full disk", { kind: 'outside-verdict', verdict: { status: 'outside', cause: 'full disk' } }, 'disk-full'],
    [
      "a repair's undeclared tool",
      { kind: 'outside-verdict', verdict: { status: 'outside', cause: 'undeclared tool', tool: 'jq' } },
      'undeclared-tool',
    ],
    ['a main conflict', { kind: 'conflict', files: ['a.ts'], ref: 'origin/main', aborted: true }, 'main-conflict'],
    ['a weakened test', { kind: 'weakened-test', stage: 'fix', files: ['a.test.ts'] }, 'weakened-test'],
    ['changed files the review cannot list', { kind: 'unlistable-files', files: ['a b.ts'] }, 'unlistable-files'],
    ['a change listing that failed', { kind: 'review-listing-failed', message: 'git failed' }, 'review-listing-failed'],
    ['a blocked plan step', { kind: 'blocked', at: { kind: 'plan-step', step: 2 } }, 'blocked-step'],
    ['a stage that gave up', { kind: 'gave-up', at: { kind: 'review-chunk', perspective: 'Correctness & robustness', cycle: 1, part: { index: 1, count: 2 } } }, 'gave-up'],
    ['a yaawn defect', { kind: 'yaawn-defect', at: { kind: 'plan-step', step: 2 } }, 'yaawn-defect'],
    ['an agent that is not ready', { kind: 'agent-not-ready', stage: 'review', agent: 'claude' }, 'agent-not-ready'],
    ['a stage failure without a named cause', { kind: 'stage-failed', stage: 'implement' }, 'unknown'],
    ['a lane that ended without a result', { kind: 'lane-ended', stage: 'review' }, 'unknown'],
    ['a lane that failed after its result', { kind: 'lane-failed-after-result' }, 'unknown'],
  ])('hands on the cause id of %s', (_name, blocker, id) => {
    expect(blockerCause(blocker)).toBe(id);
  });
});
