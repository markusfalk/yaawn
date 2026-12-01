import { describe, expect, it } from 'vitest';
import {
  type MainSyncOutcome,
  type RepairOutcome,
  type RepairStage,
  freshRepairBudget,
  runRepairLoop,
} from './repair-loop.js';

interface ScriptedStage {
  stage: RepairStage<number, string>;
  sessions: number[];
  undoneSeen: string[][];
  attempts: () => number;
}

const repaired: RepairOutcome<string> = { end: 'repaired' };
const undone = (violations: string[]): RepairOutcome<string> => ({
  end: 'undone',
  violations,
});

// A fake stage whose tries return the scripted failures in order — a number
// for how far the try got, null for a pass; the last entry repeats. A repair
// makes progress when the next try gets further. Repair sessions end with the
// scripted outcomes in order, "repaired" once the script runs out.
const scriptedStage = (
  tries: (number | null)[],
  outcomes: RepairOutcome<string>[] = [],
): ScriptedStage => {
  const sessions: number[] = [];
  const undoneSeen: string[][] = [];
  let tried = 0;
  const stage: RepairStage<number, string> = {
    attempt: async () => {
      const failure = tries[Math.min(tried, tries.length - 1)] ?? null;
      tried += 1;
      return { passed: failure === null, failure };
    },
    stopBeforeRepair: () => null,
    repair: async (_failure, session, undoneBefore) => {
      sessions.push(session);
      undoneSeen.push(undoneBefore);
      return outcomes[session - 1] ?? repaired;
    },
    progressed: (before, after) => after > before,
  };
  return { stage, sessions, undoneSeen, attempts: () => tried };
};

const steps = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

describe('runRepairLoop give-up rule', () => {
  it('starts no repair session when the first try passes', async () => {
    const { stage, sessions } = scriptedStage([null]);

    expect(await runRepairLoop(stage)).toEqual({ end: 'finished', passed: true });
    expect(sessions).toEqual([]);
  });

  it('gives up after 2 repair sessions in a row without progress', async () => {
    const { stage, sessions } = scriptedStage([1]);

    expect(await runRepairLoop(stage)).toEqual({
      end: 'gave-up',
      failure: 1,
      reason: 'no-progress',
      repairs: 2,
    });
    expect(sessions).toEqual([1, 2]);
  });

  it('resets the streak when a repair session makes progress', async () => {
    // Repair 1: no progress; repair 2: progress; repairs 3 and 4: none.
    const { stage, sessions } = scriptedStage([1, 1, 2]);

    expect(await runRepairLoop(stage)).toEqual({
      end: 'gave-up',
      failure: 2,
      reason: 'no-progress',
      repairs: 4,
    });
    expect(sessions).toEqual([1, 2, 3, 4]);
  });

  it('keeps repairing while every repair session makes progress, and the 10th is the last', async () => {
    const { stage, sessions } = scriptedStage(steps(1, 20));

    expect(await runRepairLoop(stage)).toEqual({
      end: 'gave-up',
      failure: 11,
      reason: 'budget',
      repairs: 10,
    });
    expect(sessions).toEqual(steps(1, 10));
  });

  it('passes the stage when the try after the 10th repair session passes', async () => {
    const { stage, sessions } = scriptedStage([...steps(1, 10), null]);

    expect(await runRepairLoop(stage)).toEqual({ end: 'finished', passed: true });
    expect(sessions).toHaveLength(10);
  });
});

describe('runRepairLoop with a shared repair budget', () => {
  it('leaves the repair sessions and streak it spent in the budget', async () => {
    // Repair 1 makes progress, repair 2 none, repair 3 passes the stage.
    const { stage } = scriptedStage([1, 2, 2, null]);
    const budget = freshRepairBudget();

    await runRepairLoop(stage, budget);

    expect(budget).toEqual({ repairs: 3, withoutProgress: 0 });
  });

  it('starts no more repair sessions than the budget has left', async () => {
    const { stage, sessions } = scriptedStage(steps(1, 20));

    expect(
      await runRepairLoop(stage, { repairs: 9, withoutProgress: 0 }),
    ).toEqual({ end: 'gave-up', failure: 2, reason: 'budget', repairs: 10 });
    expect(sessions).toEqual([10]);
  });

  it('continues the streak without progress the budget carries', async () => {
    const { stage, sessions } = scriptedStage([1]);

    expect(
      await runRepairLoop(stage, { repairs: 4, withoutProgress: 1 }),
    ).toEqual({ end: 'gave-up', failure: 1, reason: 'no-progress', repairs: 5 });
    expect(sessions).toEqual([5]);
  });
});

describe('runRepairLoop with sessions the repair guard undid', () => {
  it('skips the rerun after an undone session', async () => {
    // Repair 1: undone; repairs 2 and 3 make progress, then the try passes.
    const { stage, sessions, attempts } = scriptedStage(
      [1, 2, null],
      [undone(['deleted the test file a.test.ts'])],
    );

    await runRepairLoop(stage);

    expect({ sessions, attempts: attempts() }).toEqual({
      sessions: [1, 2, 3],
      attempts: 3,
    });
  });

  it('counts an undone session as one without progress', async () => {
    // Repair 1: undone; repair 2: no progress — 2 in a row.
    const { stage, attempts } = scriptedStage([1], [undone(['changed x'])]);

    expect({ result: await runRepairLoop(stage), attempts: attempts() }).toEqual(
      {
        result: {
          end: 'gave-up',
          failure: 1,
          reason: 'no-progress',
          repairs: 2,
        },
        attempts: 2,
      },
    );
  });

  it("hands the undone session's violations to the next repair only", async () => {
    const { stage, undoneSeen } = scriptedStage(
      [1, 2, 3, null],
      [repaired, undone(['changed the CI config ci.yml'])],
    );

    await runRepairLoop(stage);

    expect(undoneSeen).toEqual([[], [], ['changed the CI config ci.yml'], []]);
  });

  it('gives up after 2 undone sessions in a row without rerunning', async () => {
    const { stage, attempts } = scriptedStage(
      [1, null],
      [undone(['changed x']), undone(['changed x'])],
    );

    expect({ result: await runRepairLoop(stage), attempts: attempts() }).toEqual(
      {
        result: {
          end: 'gave-up',
          failure: 1,
          reason: 'no-progress',
          repairs: 2,
        },
        attempts: 1,
      },
    );
  });
});

describe('runRepairLoop bringing main in before a repair session', () => {
  const merged: MainSyncOutcome<string> = { end: 'merged' };
  const resolved: MainSyncOutcome<string> = { end: 'resolved' };

  // The scripted stage with a main sync that ends with the scripted outcomes
  // in order, "skipped" once the script runs out; it records the conflict
  // session number each call was offered.
  const syncingStage = (
    tries: (number | null)[],
    syncs: MainSyncOutcome<string>[],
  ): ScriptedStage & { offered: (number | null)[] } => {
    const scripted = scriptedStage(tries);
    const offered: (number | null)[] = [];
    scripted.stage.syncMain = async (_failure, conflictSession) => {
      offered.push(conflictSession);
      return syncs[offered.length - 1] ?? { end: 'skipped' };
    };
    return { ...scripted, offered };
  };

  it('reruns the stage after merging main without starting a repair session', async () => {
    const { stage, sessions, attempts } = syncingStage([1, null], [merged]);

    expect({
      result: await runRepairLoop(stage),
      sessions,
      attempts: attempts(),
    }).toEqual({
      result: { end: 'finished', passed: true },
      sessions: [],
      attempts: 2,
    });
  });

  it('counts a resolved conflict with main as one repair session', async () => {
    // The conflict session is repair 1 without progress, repair 2 neither.
    const { stage, sessions } = syncingStage([1], [resolved]);

    expect({ result: await runRepairLoop(stage), sessions }).toEqual({
      result: {
        end: 'gave-up',
        failure: 1,
        reason: 'no-progress',
        repairs: 2,
      },
      sessions: [2],
    });
  });

  it('ends the loop when bringing main in stops the stage', async () => {
    const { stage, sessions } = syncingStage(
      [1],
      [{ end: 'stopped', reason: 'main conflict' }],
    );

    expect({ result: await runRepairLoop(stage), sessions }).toEqual({
      result: { end: 'stopped', failure: 1, reason: 'main conflict' },
      sessions: [],
    });
  });

  it('offers the next repair session number for a conflict session, and none once the budget is spent', async () => {
    const { stage, offered } = syncingStage([1], []);

    await runRepairLoop(stage);

    expect(offered).toEqual([1, 2, null]);
  });

  it('keeps the no-progress streak across a merge with main', async () => {
    // Repair 1: no progress; the merge's rerun changes nothing; repair 2:
    // no progress — 2 in a row.
    const { stage, sessions, attempts } = syncingStage([1], [
      { end: 'skipped' },
      merged,
    ]);

    expect({
      result: await runRepairLoop(stage),
      sessions,
      attempts: attempts(),
    }).toEqual({
      result: {
        end: 'gave-up',
        failure: 1,
        reason: 'no-progress',
        repairs: 2,
      },
      sessions: [1, 2],
      attempts: 4,
    });
  });

  it('brings main in before every repair session, but once only, when main moves on every rerun', async () => {
    const { stage, offered, sessions } = syncingStage(
      [1],
      Array(20).fill(merged),
    );

    await runRepairLoop(stage);

    expect({ offered, sessions }).toEqual({
      offered: [1, 2, null],
      sessions: [1, 2],
    });
  });

  it('checks main before every later repair session after more than 3 merges', async () => {
    // Every repair makes progress, so the stage keeps repairing; main moves
    // on before each of the first 5 repair sessions.
    const { stage, offered } = syncingStage(
      steps(1, 30),
      Array(5).fill(merged),
    );

    await runRepairLoop(stage);

    expect(offered).toEqual([...steps(1, 10), null]);
  });
});
