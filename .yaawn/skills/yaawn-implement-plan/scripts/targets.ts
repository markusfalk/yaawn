import { errorMessage, firstLine } from "../../../lib/yaawn-errors.js";
import { type Issue, isOpen, issueRefs } from "../../../lib/yaawn-issues.js";
import { sectionContent, unansweredQuestions } from "../../../lib/yaawn-markdown.js";
import { plansDir } from "../../../lib/yaawn-paths.js";

// The lane's targets: their run files, execution order and readiness checks.

// The reported result of a lane, written by the parent run into the lane's
// worktree; the agent reads and posts it.
export const resultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-result.md`;

// The lane's own final block, written by the lane process in its worktree and
// read by the parent run, which reports it in resultPath.
export const laneResultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-lane-result.md`;

// Dependencies first; issues whose dependencies are equally settled keep
// ascending issue-number order.
export function executionOrder(issues: Issue[]): Issue[] {
  const placed = new Set<number>();
  const ordered: Issue[] = [];
  let remaining = [...issues].sort((a, b) => a.number - b.number);
  while (remaining.length > 0) {
    const ready = remaining.filter((issue) =>
      issue.dependsOn.every((dep) => placed.has(dep)),
    );
    if (ready.length === 0) {
      throw new Error(
        `Circular dependency among ${issueRefs(remaining.map((issue) => issue.number))}`,
      );
    }
    ready.forEach((issue) => placed.add(issue.number));
    ordered.push(...ready);
    remaining = remaining.filter((issue) => !placed.has(issue.number));
  }
  return ordered;
}

function missingPlanFailures(issue: Issue): string[] {
  return sectionContent(issue.body, "LLM Plan")
    ? []
    : [`#${issue.number} has no saved plan (run yaawn-save-plan)`];
}

function unansweredQuestionFailures(issue: Issue): string[] {
  const missing = unansweredQuestions(issue.body);
  return missing.length === 0
    ? []
    : [`#${issue.number} unanswered questions: ${issueRefs(missing, "Q#")}`];
}

type DependencyState = "open" | "closed" | { failure: string };

// Fails closed: a dependency whose state cannot be read blocks the issue.
async function dependencyState(issue: Issue, dependency: number): Promise<DependencyState> {
  try {
    return (await isOpen(dependency)) ? "open" : "closed";
  } catch (error) {
    return {
      failure: `#${issue.number} could not check dependency #${dependency}: ${firstLine(errorMessage(error))}`,
    };
  }
}

// Every dependency lookup runs to completion, so all failures show at once.
async function openExternalDependencyFailures(issue: Issue): Promise<string[]> {
  const states = await Promise.all(
    issue.externalDependsOn.map((dependency) => dependencyState(issue, dependency)),
  );
  const openExternal = issue.externalDependsOn.filter((_, index) => states[index] === "open");
  const lookupFailures = states.flatMap((state) =>
    typeof state === "object" ? [state.failure] : [],
  );
  return openExternal.length === 0
    ? lookupFailures
    : [
        `#${issue.number} depends on open issues outside this run: ${issueRefs(openExternal)}`,
        ...lookupFailures,
      ];
}

// The readiness checks of implement-plan's pre-flight.
export async function issueFailures(issue: Issue): Promise<string[]> {
  return [
    ...missingPlanFailures(issue),
    ...unansweredQuestionFailures(issue),
    ...(await openExternalDependencyFailures(issue)),
  ];
}
