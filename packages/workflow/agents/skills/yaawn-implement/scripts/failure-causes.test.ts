import { describe, expect, it } from 'vitest';
import { agentNames } from '../../../lib/yaawn-agents.js';
import {
  FAILURE_CAUSES,
  type UnblockCall,
  isFailureCause,
  unblockText,
} from './failure-causes.js';

// One call per id, with plain sample values for its variable parts.
const sampleCalls: readonly UnblockCall[] = [
  { cause: 'agent-login', params: { agent: 'claude' } },
  { cause: 'gh-login', params: {} },
  { cause: 'undeclared-tool', params: { tool: 'shellcheck', subject: 'npm run lint' } },
  { cause: 'disk-full', params: {} },
  { cause: 'agent-outage', params: { agent: 'codex' } },
  { cause: 'github-outage', params: {} },
  {
    cause: 'main-conflict',
    params: { files: 'shared.txt', ref: 'refs/remotes/origin/main', aborted: true },
  },
  { cause: 'weakened-test', params: { files: 'feature.test.ts', stage: 'fix' } },
  { cause: 'blocked-step', params: { point: 'plan step 2' } },
  { cause: 'gave-up', params: { point: 'plan step 3', wording: 'unchecked' } },
  { cause: 'agent-not-ready', params: { stage: 'review', agent: 'claude' } },
  { cause: 'unlistable-files', params: { files: 'app/my file.ts' } },
  { cause: 'review-listing-failed', params: { message: 'git diff failed' } },
  { cause: 'yaawn-defect', params: { point: 'plan step 1' } },
  { cause: 'unknown', params: { where: 'stage-failed', stage: 'implement' } },
];

describe('FAILURE_CAUSES', () => {
  it('lists the fourteen cause ids in their fixed order', () => {
    expect(FAILURE_CAUSES).toEqual([
      'agent-login',
      'gh-login',
      'undeclared-tool',
      'disk-full',
      'agent-outage',
      'github-outage',
      'main-conflict',
      'weakened-test',
      'blocked-step',
      'gave-up',
      'agent-not-ready',
      'unlistable-files',
      'review-listing-failed',
      'yaawn-defect',
    ]);
  });
});

describe('unblockText', () => {
  it.each([
    'agent-login',
    'gh-login',
    'undeclared-tool',
    'disk-full',
    'agent-outage',
    'github-outage',
    'main-conflict',
    'weakened-test',
    'blocked-step',
    'gave-up',
    'agent-not-ready',
    'unlistable-files',
    'review-listing-failed',
    'yaawn-defect',
    'unknown',
  ])('gives %s a To-unblock text', (cause) => {
    const call = sampleCalls.find((sample) => sample.cause === cause);

    expect(call === undefined ? '' : unblockText(call)).not.toBe('');
  });
});

describe('unblockText for an expired login of a registry agent', () => {
  it.each(agentNames)('names how to sign in to %s again', (agent) => {
    expect(unblockText({ cause: 'agent-login', params: { agent } })).toContain(
      're-authentication needed: ',
    );
  });
});

describe('unblockText for an expired vibe login', () => {
  it('asks to sign in to Vibe with any sign-in method', () => {
    expect(unblockText({ cause: 'agent-login', params: { agent: 'vibe' } })).toBe(
      'vibe login expired — re-authentication needed: sign in to Vibe with any sign-in method on this machine, then relaunch the run',
    );
  });
});

describe('unblockText for an expired antigravity login', () => {
  it('asks to run agy and sign in again', () => {
    expect(unblockText({ cause: 'agent-login', params: { agent: 'antigravity' } })).toBe(
      'antigravity login expired — re-authentication needed: run `agy` and sign in again on this machine, then relaunch the run',
    );
  });
});

describe('unblockText for an expired login of an agent without a login command', () => {
  it('names the agent and asks to log in to it again', () => {
    expect(unblockText({ cause: 'agent-login', params: { agent: 'retired-agent' } })).toBe(
      'retired-agent login expired — log in to it again on this machine, then relaunch the run',
    );
  });
});

describe('unblockText for a review without a readable report', () => {
  it('names the perspective, the cycle, and part i of n', () => {
    expect(
      unblockText({
        cause: 'gave-up',
        params: {
          point: 'the Security & privacy review (cycle 1, part 2 of 3)',
          wording: 'no-report',
        },
      }),
    ).toBe(
      "the Security & privacy review (cycle 1, part 2 of 3) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });

  it('names the whole-change pass where the part is named', () => {
    expect(
      unblockText({
        cause: 'gave-up',
        params: {
          point: 'the Security & privacy review (cycle 1, whole-change pass)',
          wording: 'no-report',
        },
      }),
    ).toBe(
      "the Security & privacy review (cycle 1, whole-change pass) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });
});

describe('unblockText for changed file names the review cannot list', () => {
  it('names the files and asks to rename them', () => {
    expect(
      unblockText({ cause: 'unlistable-files', params: { files: 'app/my file.ts, docs/a$b.md' } }),
    ).toBe(
      'changed file names outside the reviewable character set: app/my file.ts, docs/a$b.md — rename them, then relaunch the lane',
    );
  });
});

describe('unblockText for a change the review could not list', () => {
  it('names the error message and asks to fix the cause', () => {
    expect(
      unblockText({
        cause: 'review-listing-failed',
        params: { message: 'git diff exited with code 128' },
      }),
    ).toBe(
      'the review could not list the change: git diff exited with code 128 — fix the cause, then relaunch the lane',
    );
  });
});

describe('unblockText for a yaawn defect', () => {
  it('names where the stage stuck and asks to report the listed defects to yaawn', () => {
    expect(unblockText({ cause: 'yaawn-defect', params: { point: 'plan step 2' } })).toBe(
      'plan step 2 is blocked by a defect in an installed yaawn file — report the yaawn defects listed above to yaawn, update yaawn once fixed, then relaunch the lane',
    );
  });
});

describe('isFailureCause', () => {
  it('accepts a listed cause id', () => {
    expect(isFailureCause('main-conflict')).toBe(true);
  });

  it.each(['unlistable-files', 'review-listing-failed'])(
    'accepts the review listing cause %s',
    (cause) => {
      expect(isFailureCause(cause)).toBe(true);
    },
  );

  it('rejects unknown, which no failure path names', () => {
    expect(isFailureCause('unknown')).toBe(false);
  });

  it('rejects an unlisted string', () => {
    expect(isFailureCause('claude login expired')).toBe(false);
  });

  it('rejects an inherited object property name', () => {
    expect(isFailureCause('constructor')).toBe(false);
  });

  it('rejects a value that is no string', () => {
    expect(isFailureCause({ cause: 'gave-up' })).toBe(false);
  });
});
