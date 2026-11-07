import { describe, it, expect } from "vitest";
import { groupLabel, groupLabelRemovals, isGroupLabel } from "./yaawn-labels.js";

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

describe("groupLabelRemovals", () => {
  it("removes every group label of the issue", () => {
    const labels = ["bug", "Yaawn: implementation-group-1", "Yaawn: implementation-group-12"];

    expect(groupLabelRemovals(4, labels)).toEqual([
      { issue: 4, label: "Yaawn: implementation-group-1", kind: "remove" },
      { issue: 4, label: "Yaawn: implementation-group-12", kind: "remove" },
    ]);
  });

  it("does nothing when the issue carries no group label", () => {
    expect(groupLabelRemovals(4, ["bug", "Yaawn: Ready To Implement"])).toEqual([]);
  });

  it("leaves labels with a leading zero alone", () => {
    expect(groupLabelRemovals(4, ["Yaawn: implementation-group-01"])).toEqual([]);
  });
});
