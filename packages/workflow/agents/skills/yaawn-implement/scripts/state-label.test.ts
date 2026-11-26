import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIssue } from "../../../lib/yaawn-gh.fixture.js";
import { runStateLabel } from "./state-label.js";

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock("../../../lib/yaawn-gh.js", () => ({ gh: ghMock }));

let printed: string[] = [];
let errors: string[] = [];

beforeEach(() => {
  printed = [];
  errors = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void printed.push(line));
  vi.spyOn(console, "error").mockImplementation((line: string) => void errors.push(line));
});

afterEach(() => {
  ghMock.mockReset();
  vi.restoreAllMocks();
});

describe("state-label.ts", () => {
  it("moves an implemented issue forward to To Be Verified", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);

    await expect(runStateLabel(["42", "implement"])).resolves.toBe(0);

    expect(labels).toEqual(["Yaawn: Story", "Yaawn: To Be Verified"]);
    expect(printed).toContain("state label: #42 → Yaawn: To Be Verified");
  });

  it("sends an issue back to implement", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Verified"]);

    await expect(runStateLabel(["42", "back", "implement"])).resolves.toBe(0);

    expect(labels).toEqual(["Yaawn: Story", "Yaawn: To Be Implemented"]);
    expect(printed).toContain("state label: #42 → Yaawn: To Be Implemented");
  });

  it("removes the state label when verification finishes", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Verified"]);

    await expect(runStateLabel(["42", "verify"])).resolves.toBe(0);

    expect(labels).toEqual(["Yaawn: Story"]);
    expect(printed).toContain("state label: #42 → none");
  });

  it.each([
    ["#42"],
    ["42a"],
    ["-1"],
    ["0"],
    ["042"],
    ["1e3"],
    ["4 2"],
    [""],
    ["99999999999999999999"],
    ["42; rm -rf /"],
  ])("rejects the issue %j with the usage and exit code 1", async (issue) => {
    await expect(runStateLabel([issue, "implement"])).resolves.toBe(1);

    expect(errors.join("\n")).toContain("usage: state-label.ts <issue>");
    expect(ghMock).not.toHaveBeenCalled();
  });

  it.each([
    [["42"]],
    [["42", "deploy"]],
    [["42", "Implement"]],
    [["42", "back"]],
    [["42", "back", "deploy"]],
    [["42", "implement", "extra"]],
    [["42", "back", "implement", "extra"]],
    [["42", "forward", "implement"]],
    [[]],
  ])("rejects the arguments %j with the usage and exit code 1", async (args) => {
    await expect(runStateLabel(args)).resolves.toBe(1);

    expect(errors.join("\n")).toContain("usage: state-label.ts <issue>");
    expect(ghMock).not.toHaveBeenCalled();
  });

  it("warns with the rerun command and exits 0 when gh fails", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Verified"]);
    const fakeGh = ghMock.getMockImplementation();
    ghMock.mockImplementation(async (args: string[]) => {
      if (args.includes("--add-label")) throw new Error("HTTP 502: Bad Gateway\nretry later");
      return fakeGh?.(args);
    });

    await expect(runStateLabel(["42", "back", "implement"])).resolves.toBe(0);

    expect(labels).toEqual(["Yaawn: Story", "Yaawn: To Be Verified"]);
    expect(printed).toContain(
      "WARN state label not moved — HTTP 502: Bad Gateway; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 42 back implement",
    );
  });
});
