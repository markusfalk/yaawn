import path from "node:path";
import { type Issue, sectionContent } from "./targets.js";

// Lane and conflict planning: which lanes conflict, which can run together,
// and which Yaawn: implementation-group label each ready lane issue carries. Pure —
// no gh, file system, or process access — so it is unit tested directly.

export interface Lane {
  issue: number;
  targets: Issue[];
}

export interface FilesToChange {
  files: string[];
  invalid: string[];
}

// What the state file remembers per lane issue from the last labeling.
export interface LaneRecord {
  files: string[];
  group: number;
}

export type GroupsState = Map<number, LaneRecord>;

export interface ImplementationGroup {
  number: number;
  issues: number[];
}

export interface LabelAction {
  issue: number;
  label: string;
  kind: "add" | "remove";
}

export const filesToChangeHeading = "Files to Change";
const bulletPattern = /^[-*+]\s+(.*)$/;
const groupLabelPrefix = "Yaawn: implementation-group-";
const groupLabelPattern = /^Yaawn: implementation-group-([1-9]\d*)$/;
const issueKeyPattern = /^[1-9]\d*$/;

// --- lanes

export function laneIssueNumbers(lane: Lane): number[] {
  return [...new Set([lane.issue, ...lane.targets.map((target) => target.number)])];
}

function normalizedRepoPath(entry: string): string | null {
  const raw = entry.replaceAll("`", "").trim();
  if (!raw || path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw)) return null;
  if (raw.split(/[\\/]/).includes("..")) return null;
  const normalized = path.posix.normalize(raw).replace(/\/+$/, "");
  return normalized && normalized !== "." ? normalized : null;
}

export function filesToChange(issue: Issue): FilesToChange {
  const result: FilesToChange = { files: [], invalid: [] };
  sectionContent(issue.body, filesToChangeHeading)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const entry = bulletPattern.exec(line)?.[1];
      const file = entry === undefined ? null : normalizedRepoPath(entry);
      if (file) result.files.push(file);
      else result.invalid.push(line);
    });
  return result;
}

export function laneFiles(lane: Lane): Set<string> {
  return new Set(lane.targets.flatMap((target) => filesToChange(target).files));
}

export function lanePairs(lanes: Lane[]): [Lane, Lane][] {
  return lanes.flatMap((first, index) =>
    lanes.slice(index + 1).map((second): [Lane, Lane] => [first, second]),
  );
}

// Every issue a lane covers — its own number and its targets — mapped to the
// lanes that cover it.
export function laneOwners(lanes: Lane[]): Map<number, number[]> {
  const owners = new Map<number, number[]>();
  lanes.forEach((lane) =>
    laneIssueNumbers(lane).forEach((issue) =>
      owners.set(issue, [...(owners.get(issue) ?? []), lane.issue]),
    ),
  );
  return owners;
}

// --- conflicts

// Adjacency map: lane issue → set of lane issues it conflicts with.
export function conflictGraph(lanes: Lane[]): Map<number, Set<number>> {
  const graph = new Map<number, Set<number>>();
  lanes.forEach((lane) => graph.set(lane.issue, new Set()));
  const addEdge = (a: number, b: number): void => {
    if (a === b) return;
    graph.get(a)?.add(b);
    graph.get(b)?.add(a);
  };

  const owners = laneOwners(lanes);
  const files = new Map(lanes.map((lane) => [lane.issue, laneFiles(lane)]));

  lanePairs(lanes).forEach(([first, second]) => {
    const shared = [...(files.get(first.issue) ?? [])].filter((file) =>
      files.get(second.issue)?.has(file),
    );
    if (shared.length > 0) addEdge(first.issue, second.issue);
  });

  [...owners].forEach(([, laneIssues]) => {
    for (let i = 0; i < laneIssues.length; i++) {
      for (let j = i + 1; j < laneIssues.length; j++) {
        addEdge(laneIssues[i], laneIssues[j]);
      }
    }
  });

  lanes.forEach((lane) => {
    lane.targets.forEach((target) => {
      target.externalDependsOn.forEach((dependency) => {
        (owners.get(dependency) ?? [])
          .filter((owner) => owner !== lane.issue)
          .forEach((owner) => addEdge(lane.issue, owner));
      });
    });
  });

  return graph;
}

// Every maximal independent set in the conflict graph — each is a group of
// lanes that can run together (no shared files, targets, or cross-lane deps).
// Recursive: pick a vertex v; every MIS either contains v (recurse on the
// rest minus v's neighbours) or excludes v (recurse on the rest, keep only
// sets that touch a neighbour of v so they stay maximal in the full graph).
export function allCompatibleGroups(
  vertices: number[],
  graph: Map<number, Set<number>>,
): number[][] {
  if (vertices.length === 0) return [[]];
  const [v, ...rest] = vertices;
  const neighbors = graph.get(v) ?? new Set<number>();
  const withoutNeighbors = rest.filter((u) => !neighbors.has(u));
  const withV = allCompatibleGroups(withoutNeighbors, graph).map((s) => [v, ...s]);
  const withoutV = allCompatibleGroups(rest, graph).filter((s) =>
    s.some((u) => neighbors.has(u)),
  );
  return [...withV, ...withoutV];
}

// --- group identification

// Larger sets first; equal sizes by their members in ascending order, so the
// set with the smallest member issue number wins.
function compareSets(first: number[], second: number[]): number {
  if (first.length !== second.length) return second.length - first.length;
  const differing = first.findIndex((issue, index) => issue !== second[index]);
  return differing === -1 ? 0 : first[differing] - second[differing];
}

function bestCompatibleSet(issues: number[], graph: Map<number, Set<number>>): number[] {
  return allCompatibleGroups(issues, graph)
    .map((set) => [...set].sort((a, b) => a - b))
    .sort(compareSets)[0];
}

// Partitions the lane issues: the best-ranked maximal set among the still
// unassigned issues becomes the next group, until every issue has one. Picking
// per issue instead would split overlapping sets into needless singletons.
function partitionIntoSets(lanes: Lane[]): number[][] {
  const graph = conflictGraph(lanes);
  const sets: number[][] = [];
  let unassigned = lanes.map((lane) => lane.issue).sort((a, b) => a - b);
  while (unassigned.length > 0) {
    const set = bestCompatibleSet(unassigned, graph);
    sets.push(set);
    unassigned = unassigned.filter((issue) => !set.includes(issue));
  }
  return sets;
}

// Groups are numbered 1..k by set size descending, ties by smallest member, so
// the numbering is deterministic while membership is unchanged.
export function assignGroups(lanes: Lane[]): Map<number, number> {
  const sets = partitionIntoSets(lanes).sort(compareSets);
  return new Map(
    sets.flatMap((set, index) => set.map((issue): [number, number] => [issue, index + 1])),
  );
}

export function groupsOf(assignment: Map<number, number>): ImplementationGroup[] {
  const members = new Map<number, number[]>();
  [...assignment]
    .sort(([a], [b]) => a - b)
    .forEach(([issue, group]) => members.set(group, [...(members.get(group) ?? []), issue]));
  return [...members]
    .sort(([a], [b]) => a - b)
    .map(([number, issues]) => ({ number, issues }));
}

// --- labels

export const groupLabel = (group: number): string => `${groupLabelPrefix}${group}`;

export const isGroupLabel = (label: string): boolean => label.startsWith(groupLabelPrefix);

function groupNumberOf(label: string): number | null {
  const match = groupLabelPattern.exec(label);
  return match ? Number(match[1]) : null;
}

function groupLabelsOf(labels: string[]): string[] {
  return labels.filter(isGroupLabel);
}

// An issue is labeled only with exactly one well-formed group label.
function labeledGroup(labels: string[]): number | null {
  const groupLabels = groupLabelsOf(labels);
  return groupLabels.length === 1 ? groupNumberOf(groupLabels[0]) : null;
}

// Any ready lane issue without a group label triggers a full re-identification.
export function hasMissingGroupLabel(issueLabels: Map<number, string[]>): boolean {
  return [...issueLabels.values()].some((labels) => labeledGroup(labels) === null);
}

// The groups as the labels define them; only meaningful when no label is missing.
export function assignmentFromLabels(issueLabels: Map<number, string[]>): Map<number, number> {
  return new Map(
    [...issueLabels].flatMap(([issue, labels]): [number, number][] => {
      const group = labeledGroup(labels);
      return group === null ? [] : [[issue, group]];
    }),
  );
}

// Every wrong group label is removed, the correct one added when absent.
export function labelActions(
  assignment: Map<number, number>,
  issueLabels: Map<number, string[]>,
): LabelAction[] {
  return [...assignment].flatMap(([issue, group]) => {
    const wanted = groupLabel(group);
    const current = groupLabelsOf(issueLabels.get(issue) ?? []);
    const removals = current
      .filter((label) => label !== wanted)
      .map((label): LabelAction => ({ issue, label, kind: "remove" }));
    const additions: LabelAction[] = current.includes(wanted)
      ? []
      : [{ issue, label: wanted, kind: "add" }];
    return [...removals, ...additions];
  });
}

// --- stale labels

const sameFiles = (first: string[], second: string[]): boolean => {
  const sortedFirst = [...new Set(first)].sort();
  const sortedSecond = [...new Set(second)].sort();
  return (
    sortedFirst.length === sortedSecond.length &&
    sortedFirst.every((file, index) => file === sortedSecond[index])
  );
};

// A label is stale when its plan changed since labeling, or nothing was recorded.
export function isStale(record: LaneRecord | undefined, currentFiles: string[]): boolean {
  return record === undefined || !sameFiles(record.files, currentFiles);
}

export function staleLabelRemovals(
  issueLabels: Map<number, string[]>,
  currentFiles: Map<number, string[]>,
  state: GroupsState,
): LabelAction[] {
  return [...issueLabels]
    .filter(([issue]) => isStale(state.get(issue), currentFiles.get(issue) ?? []))
    .flatMap(([issue, labels]) =>
      groupLabelsOf(labels).map((label): LabelAction => ({ issue, label, kind: "remove" })),
    );
}

// Labels as they are after the given actions succeeded.
export function labelsAfter(
  issueLabels: Map<number, string[]>,
  actions: LabelAction[],
): Map<number, string[]> {
  const result = new Map([...issueLabels].map(([issue, labels]) => [issue, [...labels]]));
  actions.forEach(({ issue, label, kind }) => {
    const labels = (result.get(issue) ?? []).filter((current) => current !== label);
    result.set(issue, kind === "add" ? [...labels, label] : labels);
  });
  return result;
}

// --- state file

const isFileList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((file) => typeof file === "string");

function toLaneRecord(value: unknown): LaneRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const { files, group } = value as { files?: unknown; group?: unknown };
  if (!isFileList(files)) return null;
  if (typeof group !== "number" || !Number.isSafeInteger(group) || group < 1) return null;
  return { files: [...files], group };
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// Malformed content counts as no records: a full re-identification heals it.
export function parseGroupsState(text: string): GroupsState {
  const raw = parsedJson(text);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return new Map();
  return new Map(
    Object.entries(raw).flatMap(([key, value]): [number, LaneRecord][] => {
      const record = toLaneRecord(value);
      return issueKeyPattern.test(key) && record ? [[Number(key), record]] : [];
    }),
  );
}

export function serializeGroupsState(state: GroupsState): string {
  const entries = [...state]
    .sort(([a], [b]) => a - b)
    .map(([issue, { files, group }]) => [String(issue), { files: [...files].sort(), group }]);
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
}

// Labeled issues get a fresh record; failed ones and issues outside this run
// keep their old record, so the next run retries them.
export function nextGroupsState(previous: GroupsState, labeled: GroupsState): GroupsState {
  return new Map([...previous, ...labeled]);
}
