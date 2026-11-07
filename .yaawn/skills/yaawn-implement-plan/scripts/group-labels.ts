import { errorMessage } from "../../../lib/yaawn-errors.js";
import { gh } from "../../../lib/yaawn-gh.js";
import {
  type LabelAction,
  addLabel,
  ensureGroupLabel,
  groupLabel,
  groupLabelRemovals,
  removeGroupLabels,
  removeLabel,
} from "../../../lib/yaawn-labels.js";
import {
  type ImplementationGroup,
  type Lane,
  assignGroups,
  groupsOf,
  labelActions,
} from "./groups.js";
import { issueListLimit, readyLaneIssues, resolvedLane } from "./lanes.js";
import type { LaunchRequest } from "./launch-request.js";

// Labels the implementation groups on GitHub at the start of a --ready or
// multi-issue run.

interface OpenIssue {
  number: number;
  labels: { name: string }[];
}

const isSingleIssueRun = (request: LaunchRequest): boolean =>
  !request.ready && request.issues.length === 1;
const isIssueNumber = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

async function openIssues(): Promise<OpenIssue[]> {
  const raw = JSON.parse(
    await gh([
      "issue",
      "list",
      "--state",
      "open",
      "--json",
      "number,labels",
      "--limit",
      issueListLimit,
    ]),
  ) as unknown;
  return Array.isArray(raw) ? (raw as OpenIssue[]) : [];
}

function hasGroupLabel({ number, labels }: OpenIssue): boolean {
  const names = Array.isArray(labels) ? labels.map(({ name }) => name) : [];
  return groupLabelRemovals(number, names).length > 0;
}

// Closed issues keep their labels: they record the group they ran in.
async function wipeGroupLabels(): Promise<void> {
  const labelled = (await openIssues())
    .filter(({ number }) => isIssueNumber(number))
    .filter(hasGroupLabel);
  for (const { number } of labelled) await removeGroupLabels(number);
}

// Groups span every ready lane issue, not only the lanes of this run.
async function readyLanes(
  request: LaunchRequest,
  runLanes: Lane[],
): Promise<Lane[]> {
  if (request.ready) return runLanes;
  const known = new Map(runLanes.map((lane) => [lane.issue, lane]));
  const lanes: Lane[] = [];
  for (const issue of await readyLaneIssues()) {
    lanes.push(known.get(issue) ?? (await resolvedLane(issue)));
  }
  return lanes;
}

// A failed action only warns.
async function applyLabelActions(actions: LabelAction[]): Promise<void> {
  for (const { issue, label, kind } of actions) {
    try {
      if (kind === "add") await addLabel(issue, label);
      else await removeLabel(issue, label);
      console.log(
        `${kind === "add" ? "added" : "removed"} label "${label}" on #${issue}`,
      );
    } catch (error) {
      console.log(
        `WARN could not ${kind} label "${label}" on #${issue}: ${errorMessage(error)}`,
      );
    }
  }
}

async function ensuredGroupLabels(
  groups: ImplementationGroup[],
): Promise<Set<string>> {
  const ensured = new Set<string>();
  for (const label of groups.map(({ number }) => groupLabel(number))) {
    try {
      await ensureGroupLabel(label);
      ensured.add(label);
    } catch (error) {
      console.log(
        `WARN could not create label "${label}": ${errorMessage(error)}`,
      );
    }
  }
  return ensured;
}

// Every group label was just wiped, so the lanes start without any.
async function labelGroups(lanes: Lane[]): Promise<ImplementationGroup[]> {
  const assignment = assignGroups(lanes);
  const groups = groupsOf(assignment);
  const ensured = await ensuredGroupLabels(groups);
  await applyLabelActions(
    labelActions(assignment, new Map()).filter(({ label }) =>
      ensured.has(label),
    ),
  );
  return groups;
}

// At every --ready or multi-issue run start, all group labels are wiped and
// recalculated from scratch; single-issue runs leave them untouched. Labeling
// never blocks a launch: on any failure it warns and returns null, as it does
// for runs without ready lane issues.
export async function implementationGroups(
  request: LaunchRequest,
  lanes: Lane[],
): Promise<ImplementationGroup[] | null> {
  if (isSingleIssueRun(request)) return null;
  try {
    await wipeGroupLabels();
    const ready = await readyLanes(request, lanes);
    return ready.length === 0 ? null : await labelGroups(ready);
  } catch (error) {
    console.log(
      `WARN implementation groups not labeled: ${errorMessage(error)}`,
    );
    return null;
  }
}

export function printImplementationGroups(groups: ImplementationGroup[]): void {
  console.log("");
  console.log(
    "Implementation groups (the issues of a group can be implemented together):",
  );
  groups.forEach(({ number, issues }) =>
    console.log(`  ${number}. /yaawn-implement-plan ${issues.join(" ")}`),
  );
}
