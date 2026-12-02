// The repair loop every lane stage runs in: try the stage, and while a try
// fails, start a repair session and try again. A session the repair guard
// undid counts as one without progress; the stage is not retried after it,
// and the next session is told why it was undone. A stage gives up after
// maxRepairsWithoutProgress repair sessions in a row without progress, or
// after maxRepairSessions repair sessions. The counts live in the stage's
// RepairBudget: each stage of a lane run starts with a fresh one, and a
// stage that runs a second loop after its own (the repair review's reruns)
// passes the same budget, so the caps and the streak hold across both.
//
// A stage with syncMain brings the remote default branch in before each
// repair session: a merge reruns the stage and counts as no repair session
// and leaves the no-progress streak as it was; a conflict session counts as
// one repair session, its progress measured on the rerun like a repair's.
// After a merge the next failure goes to its repair session without a
// second check, so a main that moves on after every rerun cannot keep the
// stage from its repair sessions, and the loop still ends within the
// repair budget.

export const maxRepairSessions = 10;
export const maxRepairsWithoutProgress = 2;

// What bringing main in did: "skipped" (not behind, no remote, a failed
// fetch) goes on to the repair session, "merged" reruns the stage, a
// "resolved" conflict was the repair session, "stopped" ends the loop.
export type MainSyncOutcome<StopReason> =
  | { end: 'skipped' }
  | { end: 'merged' }
  | { end: 'resolved' }
  | { end: 'stopped'; reason: StopReason };

export interface StageAttempt<Failure> {
  passed: boolean;
  // Null: nothing left to repair — the try's outcome is final.
  failure: Failure | null;
}

export interface RepairStage<Failure, StopReason> {
  attempt: () => Promise<StageAttempt<Failure>>;
  // A cause no repair session can fix ends the loop before one starts.
  stopBeforeRepair: (failure: Failure) => StopReason | null;
  // Runs repair session <session>; <undone> holds the violations of the
  // previous session when the repair guard undid it, else it is empty.
  repair: (
    failure: Failure,
    session: number,
    undone: string[],
  ) => Promise<RepairOutcome<StopReason>>;
  // Whether the failure after a repair is further along than before it.
  progressed: (before: Failure, after: Failure) => boolean;
  // Brings main in before a repair session. <conflictSession> is the repair
  // session number a conflict session would take, or null when the budget
  // is spent — a conflict then must not start one.
  syncMain?: (
    failure: Failure,
    conflictSession: number | null,
  ) => Promise<MainSyncOutcome<StopReason>>;
}

// "stopped" ends the loop; "undone" means the repair guard restored the
// worktree to its state before the session.
export type RepairOutcome<StopReason> =
  | { end: 'stopped'; reason: StopReason }
  | { end: 'repaired' }
  | { end: 'undone'; violations: string[] };

export type GiveUpReason = 'no-progress' | 'budget';

export interface RepairBudget {
  repairs: number;
  withoutProgress: number;
}

export const freshRepairBudget = (): RepairBudget => ({
  repairs: 0,
  withoutProgress: 0,
});

export type RepairLoopResult<Failure, StopReason> =
  | { end: 'finished'; passed: boolean }
  | { end: 'stopped'; failure: Failure; reason: StopReason }
  | {
      end: 'gave-up';
      failure: Failure;
      reason: GiveUpReason;
      repairs: number;
    };

export const repairsGivenUpAfter = (reason: GiveUpReason): string =>
  reason === 'no-progress'
    ? `${maxRepairsWithoutProgress} repair sessions in a row without progress`
    : `${maxRepairSessions} repair sessions`;

function giveUpReason({
  repairs,
  withoutProgress,
}: RepairBudget): GiveUpReason | null {
  if (withoutProgress >= maxRepairsWithoutProgress) return 'no-progress';
  if (repairs >= maxRepairSessions) return 'budget';
  return null;
}

async function syncMain<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  failure: Failure,
  mergedSinceRepair: boolean,
  conflictSession: number | null,
): Promise<MainSyncOutcome<StopReason>> {
  if (stage.syncMain === undefined || mergedSinceRepair)
    return { end: 'skipped' };
  return stage.syncMain(failure, conflictSession);
}

// What one turn of the loop did before the stage's next try: the loop is
// "done", main was "merged" in, the repair guard "undone" the session, or
// a repair or conflict session "repaired" the stage.
type RepairTurn<Failure, StopReason> =
  | { kind: 'done'; result: RepairLoopResult<Failure, StopReason> }
  | { kind: 'merged' }
  | { kind: 'undone'; violations: string[] }
  | { kind: 'repaired' };

// What the checks before a repair session decided: a turn that already
// ended without one, or "needs-repair" — the repair session runs next.
type PreparedTurn<Failure, StopReason> =
  | RepairTurn<Failure, StopReason>
  | { kind: 'needs-repair' };

interface LoopPosition<Failure> {
  failure: Failure;
  mergedSinceRepair: boolean;
  undone: string[];
}

const stopped = <Failure, StopReason>(
  failure: Failure,
  reason: StopReason,
): RepairTurn<Failure, StopReason> => ({
  kind: 'done',
  result: { end: 'stopped', failure, reason },
});

const gaveUp = <Failure, StopReason>(
  failure: Failure,
  reason: GiveUpReason,
  repairs: number,
): RepairTurn<Failure, StopReason> => ({
  kind: 'done',
  result: { end: 'gave-up', failure, reason, repairs },
});

// Runs the checks before a repair session: a stop, bringing main in, and
// the repair budget.
async function prepareRepair<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  budget: RepairBudget,
  { failure, mergedSinceRepair }: LoopPosition<Failure>,
): Promise<PreparedTurn<Failure, StopReason>> {
  const outside = stage.stopBeforeRepair(failure);
  if (outside !== null) return stopped(failure, outside);
  const giveUp = giveUpReason(budget);
  const synced = await syncMain(
    stage,
    failure,
    mergedSinceRepair,
    giveUp === null ? budget.repairs + 1 : null,
  );
  if (synced.end === 'stopped') return stopped(failure, synced.reason);
  // A merge is no repair: the stage reruns, the streak stays as it was.
  if (synced.end === 'merged') return { kind: 'merged' };
  if (synced.end === 'resolved') {
    // The conflict session was this repair session.
    budget.repairs += 1;
    return { kind: 'repaired' };
  }
  if (giveUp !== null) return gaveUp(failure, giveUp, budget.repairs);
  return { kind: 'needs-repair' };
}

async function repairSession<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  budget: RepairBudget,
  { failure, undone }: LoopPosition<Failure>,
): Promise<RepairTurn<Failure, StopReason>> {
  budget.repairs += 1;
  const outcome = await stage.repair(failure, budget.repairs, undone);
  if (outcome.end === 'stopped') return stopped(failure, outcome.reason);
  // An undone session left the tree as it was: no rerun, same failure.
  if (outcome.end === 'undone') {
    budget.withoutProgress += 1;
    return { kind: 'undone', violations: outcome.violations };
  }
  return { kind: 'repaired' };
}

// Tries the stage again after a repair and updates the no-progress streak.
async function attemptAfterRepair<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  budget: RepairBudget,
  failure: Failure,
): Promise<StageAttempt<Failure>> {
  const next = await stage.attempt();
  budget.withoutProgress =
    next.failure === null || stage.progressed(failure, next.failure)
      ? 0
      : budget.withoutProgress + 1;
  return next;
}

export async function runRepairLoop<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  budget: RepairBudget = freshRepairBudget(),
): Promise<RepairLoopResult<Failure, StopReason>> {
  let { passed, failure } = await stage.attempt();
  let mergedSinceRepair = false;
  let undone: string[] = [];
  while (failure !== null) {
    const position: LoopPosition<Failure> = {
      failure,
      mergedSinceRepair,
      undone,
    };
    const prepared: PreparedTurn<Failure, StopReason> = await prepareRepair(
      stage,
      budget,
      position,
    );
    const turn: RepairTurn<Failure, StopReason> =
      prepared.kind === 'needs-repair'
        ? await repairSession(stage, budget, position)
        : prepared;
    if (turn.kind === 'done') return turn.result;
    mergedSinceRepair = turn.kind === 'merged';
    if (turn.kind === 'undone') {
      undone = turn.violations;
    } else if (turn.kind === 'merged') {
      ({ passed, failure } = await stage.attempt());
    } else {
      undone = [];
      ({ passed, failure } = await attemptAfterRepair(stage, budget, failure));
    }
  }
  return { end: 'finished', passed };
}
