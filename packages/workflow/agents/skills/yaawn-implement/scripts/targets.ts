import { type Issue, issueRefs } from "../../../lib/yaawn-issues.js";
import { sectionContent, unansweredQuestions } from "../../../lib/yaawn-markdown.js";
import { plansDir } from "../../../lib/yaawn-paths.js";

// The lane's targets: their run files and readiness checks.

// The reported result of a lane, written by the parent run into the lane's
// worktree; the agent reads and posts it.
export const resultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-result.md`;

// The lane's own final block, written by the lane process in its worktree and
// read by the parent run, which reports it in resultPath.
export const laneResultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-lane-result.md`;

function missingPlanFailures(issue: Issue): string[] {
  return sectionContent(issue.body, "LLM Plan")
    ? []
    : [`#${issue.number} has no saved plan (run yaawn-document)`];
}

function unansweredQuestionFailures(issue: Issue): string[] {
  const missing = unansweredQuestions(issue.body);
  return missing.length === 0
    ? []
    : [`#${issue.number} unanswered questions: ${issueRefs(missing, "Q#")}`];
}

// The readiness checks of yaawn-implement's pre-flight.
export function issueFailures(issue: Issue): string[] {
  return [
    ...missingPlanFailures(issue),
    ...unansweredQuestionFailures(issue),
  ];
}
