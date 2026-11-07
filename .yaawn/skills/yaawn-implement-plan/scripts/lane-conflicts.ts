import { issueRefs } from "../../../lib/yaawn-issues.js";
import {
  type Lane,
  allCompatibleGroups,
  conflictGraph,
  laneFiles,
  laneOwners,
  lanePairs,
} from "./groups.js";

// Conflicts between the lanes of one launch: shared targets, shared files
// and dependencies across lanes.

function fileConflicts(lanes: Lane[]): string[] {
  const files = new Map(lanes.map((lane) => [lane.issue, laneFiles(lane)]));
  return lanePairs(lanes).flatMap(([first, second]) => {
    const shared = [...(files.get(first.issue) ?? [])].filter((file) =>
      files.get(second.issue)?.has(file),
    );
    return shared.length === 0
      ? []
      : [
          `lanes #${first.issue} and #${second.issue} both change: ${shared.join(", ")}`,
        ];
  });
}

function sharedTargetConflicts(owners: Map<number, number[]>): string[] {
  return [...owners]
    .filter(([, laneIssues]) => laneIssues.length > 1)
    .map(
      ([issue, laneIssues]) =>
        `#${issue} is part of lanes ${issueRefs(laneIssues)}`,
    );
}

function dependencyConflicts(
  lanes: Lane[],
  owners: Map<number, number[]>,
): string[] {
  return lanes.flatMap((lane) =>
    lane.targets.flatMap((target) =>
      target.externalDependsOn.flatMap((dependency) =>
        (owners.get(dependency) ?? [])
          .filter((owner) => owner !== lane.issue)
          .map(
            (owner) =>
              `#${target.number} (lane #${lane.issue}) depends on #${dependency} (lane #${owner}) — lanes run independently`,
          ),
      ),
    ),
  );
}

export function crossLaneConflicts(lanes: Lane[]): string[] {
  const owners = laneOwners(lanes);
  return [
    ...sharedTargetConflicts(owners),
    ...fileConflicts(lanes),
    ...dependencyConflicts(lanes, owners),
  ];
}

export function printCompatibleSuggestion(lanes: Lane[], conflicts: string[]): void {
  if (conflicts.length === 0) return;
  const graph = conflictGraph(lanes);
  const allGroups = allCompatibleGroups(
    lanes.map((lane) => lane.issue),
    graph,
  );
  // Groups of 2+ are the useful "run together" suggestions; singletons are
  // just issues that can run alone (always possible, not informative here).
  const groups = allGroups.filter((group) => group.length >= 2);
  console.log("");
  if (groups.length === 0) {
    console.log(
      "No two issues can be implemented together (all conflict pairwise).",
    );
    console.log("Run them one at a time:");
    lanes.forEach((lane) =>
      console.log(`  /yaawn-implement-plan ${lane.issue}`),
    );
  } else {
    console.log(
      "These groups can be implemented together (no shared files within a group):",
    );
    groups.forEach((group) =>
      console.log(`  /yaawn-implement-plan ${group.join(", ")}`),
    );
  }
}
