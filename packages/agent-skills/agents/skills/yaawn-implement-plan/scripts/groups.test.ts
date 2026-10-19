import { describe, it, expect } from "vitest";
import {
  type GroupsState,
  type Lane,
  allCompatibleGroups,
  assignGroups,
  assignmentFromLabels,
  conflictGraph,
  filesToChange,
  groupLabel,
  groupsOf,
  hasMissingGroupLabel,
  isGroupLabel,
  isStale,
  labelActions,
  labelsAfter,
  nextGroupsState,
  parseGroupsState,
  serializeGroupsState,
  staleLabelRemovals,
} from "./groups.js";
import type { Issue } from "./targets.js";

function planIssue(number: number, files: string[], externalDependsOn: number[] = []): Issue {
  const bullets = files.map((file) => `- \`${file}\``).join("\n");
  return {
    number,
    title: `Plan ${number}`,
    body: `### Files to Change\n\n${bullets}\n`,
    dependsOn: [],
    externalDependsOn,
  };
}

function lane(issue: number, files: string[], externalDependsOn: number[] = []): Lane {
  return { issue, targets: [planIssue(issue, files, externalDependsOn)] };
}

const isConflictFree = (issues: number[], graph: Map<number, Set<number>>): boolean =>
  issues.every((issue) => issues.every((other) => !graph.get(issue)?.has(other)));

describe("conflictGraph", () => {
  it("connects lanes that change the same file", () => {
    const graph = conflictGraph([lane(1, ["src/a.ts"]), lane(2, ["./src/a.ts"])]);

    expect(graph.get(1)?.has(2)).toBe(true);
  });

  it("leaves lanes with disjoint files unconnected", () => {
    const graph = conflictGraph([lane(1, ["src/a.ts"]), lane(2, ["src/b.ts"])]);

    expect(graph.get(1)?.size).toBe(0);
  });

  it("connects lanes that share a target issue", () => {
    const shared = planIssue(5, ["src/shared.ts"]);
    const lanes: Lane[] = [
      { issue: 1, targets: [planIssue(1, ["src/a.ts"]), shared] },
      { issue: 2, targets: [planIssue(2, ["src/b.ts"]), shared] },
    ];

    expect(conflictGraph(lanes).get(1)?.has(2)).toBe(true);
  });

  it("connects a lane to the lane owning its external dependency", () => {
    const graph = conflictGraph([lane(1, ["src/a.ts"], [2]), lane(2, ["src/b.ts"])]);

    expect(graph.get(2)?.has(1)).toBe(true);
  });
});

describe("allCompatibleGroups", () => {
  it("lists every maximal conflict-free set", () => {
    const graph = new Map([
      [1, new Set([2])],
      [2, new Set([1])],
      [3, new Set<number>()],
    ]);

    expect(allCompatibleGroups([1, 2, 3], graph)).toEqual([
      [1, 3],
      [2, 3],
    ]);
  });
});

describe("assignGroups", () => {
  const lanes = [
    lane(10, ["src/a.ts"]),
    lane(20, ["src/a.ts"]),
    lane(30, ["src/b.ts"]),
    lane(40, ["src/b.ts", "src/c.ts"]),
  ];

  it("keeps every group free of conflicting lanes", () => {
    const graph = conflictGraph(lanes);

    const groups = groupsOf(assignGroups(lanes));

    expect(groups.every((group) => isConflictFree(group.issues, graph))).toBe(true);
  });

  it("assigns every lane issue exactly one group", () => {
    const assignment = assignGroups(lanes);

    expect([...assignment.keys()].sort((a, b) => a - b)).toEqual([10, 20, 30, 40]);
  });

  it("numbers groups 1..k without gaps", () => {
    const groupNumbers = new Set(assignGroups(lanes).values());

    expect([...groupNumbers].sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it("keeps compatible lanes together when maximal sets overlap", () => {
    const pathLanes = [
      lane(1, ["src/a.ts"]),
      lane(2, ["src/a.ts", "src/b.ts"]),
      lane(3, ["src/b.ts", "src/c.ts"]),
      lane(4, ["src/c.ts"]),
    ];

    expect(groupsOf(assignGroups(pathLanes))).toEqual([
      { number: 1, issues: [1, 3] },
      { number: 2, issues: [2, 4] },
    ]);
  });

  it("numbers the larger group first even when it holds higher issue numbers", () => {
    const starLanes = [
      lane(1, ["src/a.ts", "src/b.ts", "src/c.ts"]),
      lane(2, ["src/a.ts"]),
      lane(3, ["src/b.ts"]),
      lane(4, ["src/c.ts"]),
    ];

    expect(groupsOf(assignGroups(starLanes))).toEqual([
      { number: 1, issues: [2, 3, 4] },
      { number: 2, issues: [1] },
    ]);
  });

  it("breaks equal-size ties by the smallest member issue", () => {
    const pairLanes = [lane(3, ["src/a.ts"]), lane(1, ["src/a.ts"]), lane(2, ["src/a.ts"])];

    expect(groupsOf(assignGroups(pairLanes))).toEqual([
      { number: 1, issues: [1] },
      { number: 2, issues: [2] },
      { number: 3, issues: [3] },
    ]);
  });

  it("produces the same assignment regardless of lane order", () => {
    const reversed = [...lanes].reverse();

    expect(assignGroups(reversed)).toEqual(assignGroups(lanes));
  });
});

describe("group labels", () => {
  it("builds the label for a group number", () => {
    expect(groupLabel(3)).toBe("Yaawn: implementation-group-3");
  });

  it("recognizes group labels by their prefix", () => {
    expect(isGroupLabel("Yaawn: implementation-group-2")).toBe(true);
  });

  it("ignores unrelated labels", () => {
    expect(isGroupLabel("bug")).toBe(false);
  });
});

describe("labelActions", () => {
  it("removes wrong group labels and adds the correct one", () => {
    const labels = new Map([[1, ["bug", "Yaawn: implementation-group-1", "Yaawn: implementation-group-3"]]]);

    expect(labelActions(new Map([[1, 2]]), labels)).toEqual([
      { issue: 1, label: "Yaawn: implementation-group-1", kind: "remove" },
      { issue: 1, label: "Yaawn: implementation-group-3", kind: "remove" },
      { issue: 1, label: "Yaawn: implementation-group-2", kind: "add" },
    ]);
  });

  it("does nothing when the issue already carries only the correct label", () => {
    const labels = new Map([[1, ["bug", "Yaawn: implementation-group-2"]]]);

    expect(labelActions(new Map([[1, 2]]), labels)).toEqual([]);
  });

  it("only removes extra labels when the correct one is present", () => {
    const labels = new Map([[1, ["Yaawn: implementation-group-2", "Yaawn: implementation-group-5"]]]);

    expect(labelActions(new Map([[1, 2]]), labels)).toEqual([
      { issue: 1, label: "Yaawn: implementation-group-5", kind: "remove" },
    ]);
  });

  it("adds the label to an issue without any known labels", () => {
    expect(labelActions(new Map([[7, 1]]), new Map())).toEqual([
      { issue: 7, label: "Yaawn: implementation-group-1", kind: "add" },
    ]);
  });
});

describe("hasMissingGroupLabel", () => {
  it("is false when every issue carries exactly one group label", () => {
    const labels = new Map([
      [1, ["Yaawn: implementation-group-1"]],
      [2, ["bug", "Yaawn: implementation-group-2"]],
    ]);

    expect(hasMissingGroupLabel(labels)).toBe(false);
  });

  it("triggers re-identification when an issue has no group label", () => {
    const labels = new Map([
      [1, ["Yaawn: implementation-group-1"]],
      [2, ["bug"]],
    ]);

    expect(hasMissingGroupLabel(labels)).toBe(true);
  });

  it("triggers re-identification when an issue carries more than one group label", () => {
    const labels = new Map([[1, ["Yaawn: implementation-group-1", "Yaawn: implementation-group-2"]]]);

    expect(hasMissingGroupLabel(labels)).toBe(true);
  });

  it("triggers re-identification when the group label is malformed", () => {
    const labels = new Map([[1, ["Yaawn: implementation-group-0"]]]);

    expect(hasMissingGroupLabel(labels)).toBe(true);
  });
});

describe("assignmentFromLabels", () => {
  it("reads the group of each issue from its single group label", () => {
    const labels = new Map([
      [1, ["bug", "Yaawn: implementation-group-2"]],
      [2, ["Yaawn: implementation-group-1"]],
    ]);

    expect(assignmentFromLabels(labels)).toEqual(
      new Map([
        [1, 2],
        [2, 1],
      ]),
    );
  });

  it("skips issues without a usable group label", () => {
    const labels = new Map([[1, ["bug"]]]);

    expect(assignmentFromLabels(labels).size).toBe(0);
  });
});

describe("isStale", () => {
  it("treats a missing record as stale", () => {
    expect(isStale(undefined, ["src/a.ts"])).toBe(true);
  });

  it("treats the same files in another order as fresh", () => {
    expect(isStale({ files: ["src/b.ts", "src/a.ts"], group: 1 }, ["src/a.ts", "src/b.ts"])).toBe(
      false,
    );
  });

  it("treats changed plan files as stale", () => {
    expect(isStale({ files: ["src/a.ts"], group: 1 }, ["src/a.ts", "src/c.ts"])).toBe(true);
  });
});

describe("staleLabelRemovals", () => {
  const state: GroupsState = new Map([
    [1, { files: ["src/a.ts"], group: 1 }],
    [2, { files: ["src/b.ts"], group: 2 }],
  ]);

  it("keeps labels whose plan files are unchanged", () => {
    const labels = new Map([[1, ["Yaawn: implementation-group-1"]]]);
    const files = new Map([[1, ["src/a.ts"]]]);

    expect(staleLabelRemovals(labels, files, state)).toEqual([]);
  });

  it("removes group labels when the plan files changed", () => {
    const labels = new Map([[2, ["bug", "Yaawn: implementation-group-2"]]]);
    const files = new Map([[2, ["src/b.ts", "src/c.ts"]]]);

    expect(staleLabelRemovals(labels, files, state)).toEqual([
      { issue: 2, label: "Yaawn: implementation-group-2", kind: "remove" },
    ]);
  });

  it("removes group labels when no record exists", () => {
    const labels = new Map([[3, ["Yaawn: implementation-group-1"]]]);
    const files = new Map([[3, ["src/a.ts"]]]);

    expect(staleLabelRemovals(labels, files, state)).toEqual([
      { issue: 3, label: "Yaawn: implementation-group-1", kind: "remove" },
    ]);
  });
});

describe("labelsAfter", () => {
  it("applies removals and additions to the known labels", () => {
    const labels = new Map([[1, ["bug", "Yaawn: implementation-group-1"]]]);

    const result = labelsAfter(labels, [
      { issue: 1, label: "Yaawn: implementation-group-1", kind: "remove" },
      { issue: 1, label: "Yaawn: implementation-group-2", kind: "add" },
    ]);

    expect(result.get(1)).toEqual(["bug", "Yaawn: implementation-group-2"]);
  });

  it("leaves the input labels untouched", () => {
    const labels = new Map([[1, ["Yaawn: implementation-group-1"]]]);

    labelsAfter(labels, [{ issue: 1, label: "Yaawn: implementation-group-1", kind: "remove" }]);

    expect(labels.get(1)).toEqual(["Yaawn: implementation-group-1"]);
  });
});

describe("parseGroupsState", () => {
  it("treats malformed JSON as an empty state", () => {
    expect(parseGroupsState("{ not json").size).toBe(0);
  });

  it("treats a non-object JSON value as an empty state", () => {
    expect(parseGroupsState("[1, 2]").size).toBe(0);
  });

  it("drops records with invalid keys, files, or groups", () => {
    const text = JSON.stringify({
      abc: { files: [], group: 1 },
      "1": { files: "src/a.ts", group: 1 },
      "2": { files: ["src/a.ts"], group: 0 },
      "3": { files: ["src/b.ts"], group: 2 },
    });

    expect(parseGroupsState(text)).toEqual(new Map([[3, { files: ["src/b.ts"], group: 2 }]]));
  });
});

describe("serializeGroupsState", () => {
  it("round-trips through parseGroupsState", () => {
    const state: GroupsState = new Map([
      [12, { files: ["src/a.ts", "src/b.ts"], group: 2 }],
      [4, { files: ["src/c.ts"], group: 1 }],
    ]);

    expect(parseGroupsState(serializeGroupsState(state))).toEqual(state);
  });

  it("sorts issues and files for a stable file", () => {
    const state: GroupsState = new Map([
      [2, { files: ["src/z.ts", "src/a.ts"], group: 1 }],
      [1, { files: [], group: 2 }],
    ]);

    expect(serializeGroupsState(state)).toBe(
      `${JSON.stringify(
        { "1": { files: [], group: 2 }, "2": { files: ["src/a.ts", "src/z.ts"], group: 1 } },
        null,
        2,
      )}\n`,
    );
  });
});

describe("nextGroupsState", () => {
  it("replaces records of labeled issues and keeps the others", () => {
    const previous: GroupsState = new Map([
      [1, { files: ["src/a.ts"], group: 1 }],
      [2, { files: ["src/b.ts"], group: 2 }],
    ]);
    const labeled: GroupsState = new Map([[2, { files: ["src/c.ts"], group: 1 }]]);

    expect(nextGroupsState(previous, labeled)).toEqual(
      new Map([
        [1, { files: ["src/a.ts"], group: 1 }],
        [2, { files: ["src/c.ts"], group: 1 }],
      ]),
    );
  });
});

describe("filesToChange", () => {
  const issueWithBody = (body: string): Issue => ({ ...planIssue(1, []), body });

  it("ignores an inline mention of the heading in prose", () => {
    const body = [
      "List the paths under the ### Files to Change heading below.",
      "",
      "### Files to Change",
      "",
      "- `src/real.ts`",
      "",
      "### Next",
    ].join("\n");

    expect(filesToChange(issueWithBody(body)).files).toEqual(["src/real.ts"]);
  });

  it("ignores the heading inside a code fence", () => {
    const body = [
      "```markdown",
      "### Files to Change",
      "",
      "- `src/fake.ts`",
      "```",
      "",
      "### Files to Change",
      "",
      "- `src/real.ts`",
    ].join("\n");

    expect(filesToChange(issueWithBody(body))).toEqual({ files: ["src/real.ts"], invalid: [] });
  });

  it("reads the section under a standalone heading", () => {
    const body = "### Files to Change\n\n- `src/a.ts`\n- `src/b.ts`\n\n## Notes\n\n- `src/not.ts`\n";

    expect(filesToChange(issueWithBody(body))).toEqual({ files: ["src/a.ts", "src/b.ts"], invalid: [] });
  });

  it("finds no files when the heading is only mentioned inline", () => {
    const body = "Fill in ### Files to Change later.\n\n- `src/a.ts`\n";

    expect(filesToChange(issueWithBody(body)).files).toEqual([]);
  });
});
