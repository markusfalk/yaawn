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

export const yaawnLabelPrefix = "Yaawn: ";
export const valueLabelPrefix = `${yaawnLabelPrefix}Value: `;
export const valueTypes = ["Commercial", "Efficiency", "Market", "Customer", "Future"] as const;
export type ValueType = (typeof valueTypes)[number];
const valueLabelColor = "1D76DB";

const valueLabelDescription = (type: ValueType): string =>
  `${type} value — the value type decided in refinement, set by /yaawn-save-plan`;

export const valueLabel = (type: ValueType): string => `${valueLabelPrefix}${type}`;

export const groupLabel = (group: number): string => `${groupLabelPrefix}${group}`;

export const isGroupLabel = (label: string): boolean => label.startsWith(groupLabelPrefix);

// Only well-formed group labels count: "Yaawn: implementation-group-01" is not one.
export function groupLabelRemovals(issue: number, labels: string[]): LabelAction[] {
  return labels
    .filter((label) => groupLabelPattern.test(label))
    .map((label): LabelAction => ({ issue, label, kind: "remove" }));
}

// The issue carries one value class: a re-save with another value type swaps
// the label. The new label is added before the old one goes, so a failure
// in between never leaves the issue without a class.
export function valueLabelChanges(issue: number, labels: string[], type: ValueType): LabelAction[] {
  const wanted = valueLabel(type);
  const additions: LabelAction[] = labels.includes(wanted) ? [] : [{ issue, label: wanted, kind: "add" }];
  const removals = labels
    .filter((label) => label.startsWith(valueLabelPrefix) && label !== wanted)
    .map((label): LabelAction => ({ issue, label, kind: "remove" }));
  return [...additions, ...removals];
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

// Creates the value-class label if missing and makes it the issue's only one.
// Returns the changes made.
export async function applyValueLabel(issue: number, type: ValueType): Promise<LabelAction[]> {
  await ensureLabel(valueLabel(type), valueLabelColor, valueLabelDescription(type));
  const changes = valueLabelChanges(issue, await issueLabels(issue), type);
  for (const { label, kind } of changes) {
    if (kind === "add") await addLabel(issue, label);
    else await removeLabel(issue, label);
  }
  return changes;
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
