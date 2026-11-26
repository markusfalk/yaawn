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
  | { end: "skipped" }
  | { end: "merged" }
  | { end: "resolved" }
  | { end: "stopped"; reason: StopReason };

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
  | { end: "stopped"; reason: StopReason }
  | { end: "repaired" }
  | { end: "undone"; violations: string[] };

export type GiveUpReason = "no-progress" | "budget";

export interface RepairBudget {
  repairs: number;
  withoutProgress: number;
}

export const freshRepairBudget = (): RepairBudget => ({
  repairs: 0,
  withoutProgress: 0,
});

export type RepairLoopResult<Failure, StopReason> =
  | { end: "finished"; passed: boolean }
  | { end: "stopped"; failure: Failure; reason: StopReason }
  | {
      end: "gave-up";
      failure: Failure;
      reason: GiveUpReason;
      repairs: number;
    };

export const repairsGivenUpAfter = (reason: GiveUpReason): string =>
  reason === "no-progress"
    ? `${maxRepairsWithoutProgress} repair sessions in a row without progress`
    : `${maxRepairSessions} repair sessions`;

function giveUpReason({
  repairs,
  withoutProgress,
}: RepairBudget): GiveUpReason | null {
  if (withoutProgress >= maxRepairsWithoutProgress) return "no-progress";
  if (repairs >= maxRepairSessions) return "budget";
  return null;
}

async function syncMain<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  failure: Failure,
  mergedSinceRepair: boolean,
  conflictSession: number | null,
): Promise<MainSyncOutcome<StopReason>> {
  if (stage.syncMain === undefined || mergedSinceRepair)
    return { end: "skipped" };
  return stage.syncMain(failure, conflictSession);
}

export async function runRepairLoop<Failure, StopReason>(
  stage: RepairStage<Failure, StopReason>,
  budget: RepairBudget = freshRepairBudget(),
): Promise<RepairLoopResult<Failure, StopReason>> {
  let { passed, failure } = await stage.attempt();
  let mergedSinceRepair = false;
  let undone: string[] = [];
  while (failure !== null) {
    const outside = stage.stopBeforeRepair(failure);
    if (outside !== null) return { end: "stopped", failure, reason: outside };
    const giveUp = giveUpReason(budget);
    const synced = await syncMain(
      stage,
      failure,
      mergedSinceRepair,
      giveUp === null ? budget.repairs + 1 : null,
    );
    if (synced.end === "stopped")
      return { end: "stopped", failure, reason: synced.reason };
    // A merge is no repair: the stage reruns, the streak stays as it was.
    if (synced.end === "merged") {
      mergedSinceRepair = true;
      ({ passed, failure } = await stage.attempt());
      continue;
    }
    mergedSinceRepair = false;
    if (synced.end === "resolved") {
      // The conflict session was this repair session.
      budget.repairs += 1;
    } else {
      if (giveUp !== null)
        return {
          end: "gave-up",
          failure,
          reason: giveUp,
          repairs: budget.repairs,
        };
      budget.repairs += 1;
      const outcome = await stage.repair(failure, budget.repairs, undone);
      if (outcome.end === "stopped")
        return { end: "stopped", failure, reason: outcome.reason };
      // An undone session left the tree as it was: no rerun, same failure.
      if (outcome.end === "undone") {
        budget.withoutProgress += 1;
        undone = outcome.violations;
        continue;
      }
    }
    undone = [];
    const next = await stage.attempt();
    budget.withoutProgress =
      next.failure === null || stage.progressed(failure, next.failure)
        ? 0
        : budget.withoutProgress + 1;
    ({ passed, failure } = next);
  }
  return { end: "finished", passed };
}
