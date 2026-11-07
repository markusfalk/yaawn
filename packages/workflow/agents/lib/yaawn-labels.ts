import { errorMessage, firstLine } from "./yaawn-errors.js";
import { gh } from "./yaawn-gh.js";

// The GitHub labels the yaawn skills set and reset on issues.

export interface LabelAction {
  issue: number;
  label: string;
  kind: "add" | "remove";
}

export const readyLabel = "Yaawn: Ready To Implement";
const groupLabelPrefix = "Yaawn: implementation-group-";
const groupLabelPattern = /^Yaawn: implementation-group-([1-9]\d*)$/;
const groupLabelColor = "5319E7";
const groupLabelDescription = "Issues with this label can be implemented together in parallel";

export const groupLabel = (group: number): string => `${groupLabelPrefix}${group}`;

export const isGroupLabel = (label: string): boolean => label.startsWith(groupLabelPrefix);

// Only well-formed group labels count: "Yaawn: implementation-group-01" is not one.
export function groupLabelRemovals(issue: number, labels: string[]): LabelAction[] {
  return labels
    .filter((label) => groupLabelPattern.test(label))
    .map((label): LabelAction => ({ issue, label, kind: "remove" }));
}

// --- gh

const labelNames = (output: string): string[] =>
  output.split("\n").map((name) => name.trim()).filter(Boolean);

export async function issueLabels(issue: number): Promise<string[]> {
  return labelNames(
    await gh(["issue", "view", String(issue), "--json", "labels", "--jq", ".labels[].name"]),
  );
}

export async function addLabel(issue: number, label: string): Promise<void> {
  await gh(["issue", "edit", String(issue), "--add-label", label]);
}

export async function removeLabel(issue: number, label: string): Promise<void> {
  await gh(["issue", "edit", String(issue), "--remove-label", label]);
}

async function labelExists(label: string): Promise<boolean> {
  return labelNames(
    await gh(["label", "list", "--search", label, "--limit", "100", "--json", "name", "--jq", ".[].name"]),
  ).includes(label);
}

// Creates the label in the repository unless it exists.
export async function ensureLabel(label: string, color: string, description: string): Promise<void> {
  if (await labelExists(label)) return;
  try {
    await gh(["label", "create", label, "--color", color, "--description", description]);
    console.log(`created label "${label}"`);
  } catch (error) {
    // Another run may have created it in the meantime ("already exists").
    if (!(await labelExists(label))) throw error;
  }
}

export async function ensureGroupLabel(label: string): Promise<void> {
  await ensureLabel(label, groupLabelColor, groupLabelDescription);
}

// The one reset of the implementation-group labels, shared by every skill that
// changes a plan. It only warns: a failed reset never blocks the caller.
export async function removeGroupLabels(issue: number): Promise<void> {
  if (!Number.isSafeInteger(issue) || issue < 1) {
    console.log(`WARN group labels not reset: invalid issue ${JSON.stringify(issue)}`);
    return;
  }
  try {
    for (const { label } of groupLabelRemovals(issue, await issueLabels(issue))) {
      await removeLabel(issue, label);
      console.log(`removed label "${label}" on #${issue}`);
    }
  } catch (error) {
    console.log(`WARN could not reset group labels on #${issue}: ${firstLine(errorMessage(error))}`);
  }
}
