// The steps of a progress log. A step is a line that starts with a checkbox:
// "- [ ]" while it is open, "- [x]" once it is done. One definition for the
// overnight run, which works the next open step, and for every check whether
// an issue's plan is fully executed — the two can never disagree.

const uncheckedStepPattern = /^\s*- \[ \] (.*)$/;
const checkedStepPattern = /^\s*- \[x\]/;

export function progressLines(progressLog: string): string[] {
  return progressLog.replace(/\r\n/g, "\n").split("\n");
}

export function parseUncheckedSteps(progressLog: string): string[] {
  return progressLines(progressLog)
    .map((line) => uncheckedStepPattern.exec(line)?.[1].trim())
    .filter((step): step is string => step !== undefined && step !== "");
}

export function checkedStepCount(progressLog: string): number {
  return progressLines(progressLog).filter((line) =>
    checkedStepPattern.test(line),
  ).length;
}

// Done: at least one step is checked and none is open. A checkbox that is
// only mentioned inside a line — a note, inline code — is not a step.
export function allStepsChecked(progressLog: string): boolean {
  return (
    checkedStepCount(progressLog) > 0 &&
    parseUncheckedSteps(progressLog).length === 0
  );
}
