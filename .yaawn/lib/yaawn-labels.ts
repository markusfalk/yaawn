import { errorMessage, firstLine } from './yaawn-errors.js';
import { gh } from './yaawn-gh.js';
import { prototypeLabel } from './yaawn-worktree-names.js';

// The GitHub labels the yaawn skills set and reset on issues.

export interface LabelAction {
  issue: number;
  label: string;
  kind: 'add' | 'remove';
}

const groupLabelPrefix = 'Yaawn: implementation-group-';
const groupLabelPattern = /^Yaawn: implementation-group-([1-9]\d*)$/;
const groupLabelColor = '5319E7';
const groupLabelDescription = 'Issues with this label can be implemented together in parallel';

export const yaawnLabelPrefix = 'Yaawn: ';
export const valueLabelPrefix = `${yaawnLabelPrefix}Value: `;
export const valueTypes = ['Commercial', 'Efficiency', 'Market', 'Customer', 'Future'] as const;
export type ValueType = (typeof valueTypes)[number];
const valueLabelColor = '1D76DB';

const valueLabelDescription = (type: ValueType): string =>
  `${type} value — the value type decided in refinement, set by /yaawn-document`;

export const valueLabel = (type: ValueType): string => `${valueLabelPrefix}${type}`;

export const groupLabel = (group: number): string => `${groupLabelPrefix}${group}`;

export const isGroupLabel = (label: string): boolean => label.startsWith(groupLabelPrefix);

// Only well-formed group labels count: "Yaawn: implementation-group-01" is not one.
export function groupLabelRemovals(issue: number, labels: string[]): LabelAction[] {
  return labels
    .filter((label) => groupLabelPattern.test(label))
    .map((label): LabelAction => ({ issue, label, kind: 'remove' }));
}

// The issue carries one value class: a re-save with another value type swaps
// the label. The new label is added before the old one goes, so a failure
// in between never leaves the issue without a class.
export function valueLabelChanges(issue: number, labels: string[], type: ValueType): LabelAction[] {
  const wanted = valueLabel(type);
  const additions: LabelAction[] = labels.includes(wanted) ? [] : [{ issue, label: wanted, kind: 'add' }];
  const removals = labels
    .filter((label) => label.startsWith(valueLabelPrefix) && label !== wanted)
    .map((label): LabelAction => ({ issue, label, kind: 'remove' }));
  return [...additions, ...removals];
}

// --- state labels

// Every issue carries one state label: it names the pipeline step the issue
// waits for next. A step moves it forward when it finishes; a send-back
// moves it back to the step the issue waits for again.
export const pipelineSteps = ['refine', 'design', 'document', 'implement', 'verify', 'extract'] as const;
export type PipelineStep = (typeof pipelineSteps)[number];

export const isPipelineStep = (value: string): value is PipelineStep =>
  (pipelineSteps as readonly string[]).includes(value);

const stateLabels: Record<PipelineStep, string> = {
  refine: `${yaawnLabelPrefix}To Be Refined`,
  design: `${yaawnLabelPrefix}To Be Designed`,
  document: `${yaawnLabelPrefix}To Be Documented`,
  implement: `${yaawnLabelPrefix}To Be Implemented`,
  verify: `${yaawnLabelPrefix}To Be Verified`,
  extract: `${yaawnLabelPrefix}To Be Extracted`,
};
const stateSkills: Record<PipelineStep, string> = {
  refine: '/yaawn-refine',
  design: '/yaawn-design',
  document: '/yaawn-document',
  implement: '/yaawn-implement',
  verify: '/yaawn-verify',
  extract: '/yaawn-extract-learnings',
};
const stateLabelColor = 'febc2e';
const spikeLabel = `${yaawnLabelPrefix}Spike`;

// The label of an issue that waits for the step — the label a send-back sets.
export const stateLabelFor = (step: PipelineStep): string => stateLabels[step];

export const isStateLabel = (label: string): boolean =>
  Object.values(stateLabels).includes(label);

const stateStepOf = (label: string): PipelineStep | undefined =>
  pipelineSteps.find((step) => stateLabels[step] === label);

// The state label after the step finished, or null when the issue leaves the
// pipeline. A refined spike keeps To Be Refined — a human answers it; an
// implemented prototype waits for /yaawn-extract-learnings, not verification.
export function nextStateLabel(finishedStep: PipelineStep, labels: string[]): string | null {
  const next: Record<PipelineStep, PipelineStep | null> = {
    refine: labels.includes(spikeLabel) ? 'refine' : 'design',
    design: 'document',
    document: 'implement',
    implement: labels.includes(prototypeLabel) ? 'extract' : 'verify',
    verify: null,
    extract: null,
  };
  const step = next[finishedStep];
  return step === null ? null : stateLabels[step];
}

// Makes the wanted label the issue's only state label — none when null. The
// new label is added before the others go, so the issue never has zero state
// labels in between. Touches no type, value or group label.
export function stateLabelChanges(issue: number, labels: string[], wanted: string | null): LabelAction[] {
  const additions: LabelAction[] =
    wanted === null || labels.includes(wanted) ? [] : [{ issue, label: wanted, kind: 'add' }];
  const removals = labels
    .filter((label) => isStateLabel(label) && label !== wanted)
    .map((label): LabelAction => ({ issue, label, kind: 'remove' }));
  return [...additions, ...removals];
}

// --- gh

const labelNames = (output: string): string[] =>
  output.split('\n').map((name) => name.trim()).filter(Boolean);

export async function issueLabels(issue: number): Promise<string[]> {
  return labelNames(
    await gh(['issue', 'view', String(issue), '--json', 'labels', '--jq', '.labels[].name']),
  );
}

export async function addLabel(issue: number, label: string): Promise<void> {
  await gh(['issue', 'edit', String(issue), '--add-label', label]);
}

export async function removeLabel(issue: number, label: string): Promise<void> {
  await gh(['issue', 'edit', String(issue), '--remove-label', label]);
}

async function labelExists(label: string): Promise<boolean> {
  return labelNames(
    await gh(['label', 'list', '--search', label, '--limit', '100', '--json', 'name', '--jq', '.[].name']),
  ).includes(label);
}

// Creates the label in the repository unless it exists.
export async function ensureLabel(label: string, color: string, description: string): Promise<void> {
  if (await labelExists(label)) return;
  try {
    await gh(['label', 'create', label, '--color', color, '--description', description]);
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
  await applyLabelChanges(changes);
  return changes;
}

async function applyLabelChanges(changes: LabelAction[]): Promise<void> {
  for (const { issue, label, kind } of changes) {
    if (kind === 'add') await addLabel(issue, label);
    else await removeLabel(issue, label);
  }
}

// Creates the state label if missing and makes it the issue's only one.
// Idempotent. Returns the changes made.
export async function setStateLabel(issue: number, label: string): Promise<LabelAction[]> {
  const step = stateStepOf(label);
  if (step === undefined) throw new Error(`not a state label: ${JSON.stringify(label)}`);
  await ensureLabel(label, stateLabelColor, `Waiting for ${stateSkills[step]}`);
  const changes = stateLabelChanges(issue, await issueLabels(issue), label);
  await applyLabelChanges(changes);
  return changes;
}

// Removes every state label: the issue left the pipeline.
export async function clearStateLabels(issue: number): Promise<LabelAction[]> {
  const changes = stateLabelChanges(issue, await issueLabels(issue), null);
  await applyLabelChanges(changes);
  return changes;
}

export type StateMove = { finished: PipelineStep } | { back: PipelineStep };

const stateMoveArguments = (move: StateMove): string =>
  'finished' in move ? move.finished : `back ${move.back}`;

// The command that redoes the move — named in the warning when it fails.
export const stateLabelCommand = (issue: number, move: StateMove): string =>
  `npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts ${issue} ${stateMoveArguments(move)}`;

// Moves the state label after a step finished (or back to a step that runs
// again) and prints the new state. It only warns: GitHub cannot save a body
// and its labels together, so a failed move never fails the step that already
// saved — the warning names the exact command to rerun. Returns that printed
// warning, or null once the label moved, so a caller can also save it.
export async function moveStateLabel(issue: number, move: StateMove): Promise<string | null> {
  if (!Number.isSafeInteger(issue) || issue < 1) {
    return warnStateLabel(`invalid issue ${JSON.stringify(issue)}`);
  }
  try {
    const wanted =
      'finished' in move ? nextStateLabel(move.finished, await issueLabels(issue)) : stateLabelFor(move.back);
    if (wanted === null) await clearStateLabels(issue);
    else await setStateLabel(issue, wanted);
    console.log(`state label: #${issue} → ${wanted ?? 'none'}`);
    return null;
  } catch (error) {
    return warnStateLabel(
      `${firstLine(errorMessage(error))}; rerun: ${stateLabelCommand(issue, move)}`,
    );
  }
}

function warnStateLabel(reason: string): string {
  const warning = `WARN state label not moved — ${reason}`;
  console.log(warning);
  return warning;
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
