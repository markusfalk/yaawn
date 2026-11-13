import { describe, expect, it, vi } from "vitest";
import { evaluateBlocked, fetchBlocking } from "./yaawn-issues.js";

interface FakeIssue {
  state: "OPEN" | "CLOSED";
  blockedBy: { number: number; state: "OPEN" | "CLOSED" }[];
}

// The native blocking links of the fake repository, keyed by issue number.
const fakeRepository = vi.hoisted(() => ({
  issues: new Map<number, FakeIssue>(),
}));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { promisify } = await import("node:util");

  const aliasedIssue = (number: number) => {
    const issue = fakeRepository.issues.get(number);
    if (!issue) return null;
    return {
      number,
      state: issue.state,
      blockedBy: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: issue.blockedBy.map((blocker) => ({
          ...blocker,
          repository: { nameWithOwner: "owner/repo" },
        })),
      },
    };
  };

  // Answers only `gh api graphql`; any other gh call fails loudly.
  const graphqlResponse = (args: readonly string[]): string => {
    if (args[0] !== "api" || args[1] !== "graphql") {
      throw new Error(`unexpected gh call: gh ${args.join(" ")}`);
    }
    const aliases = args
      .map((arg) => /^n(\d+)=(\d+)$/.exec(arg))
      .filter((match) => match !== null)
      .map((match) => [`i${match[1]}`, aliasedIssue(Number(match[2]))]);
    return JSON.stringify({
      data: {
        repository: {
          nameWithOwner: "owner/repo",
          ...Object.fromEntries(aliases),
        },
      },
    });
  };

  const fakeExecFileAsync = async (
    file: string,
    args: readonly string[],
  ): Promise<unknown> => {
    if (file !== "gh") throw new Error(`unexpected command: ${file}`);
    return { stdout: graphqlResponse(args), stderr: "" };
  };

  return {
    ...actual,
    execFile: Object.assign(actual.execFile.bind(undefined), {
      [promisify.custom]: fakeExecFileAsync,
    }),
  };
});

describe("blocking links", () => {
  it("reports a candidate with an open native blocker as blocked, naming the blocker", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [10, { state: "OPEN", blockedBy: [{ number: 5, state: "OPEN" }] }],
      [5, { state: "OPEN", blockedBy: [] }],
    ]);

    const graph = await fetchBlocking([10]);

    expect(evaluateBlocked([10], graph)).toEqual([
      { issue: 10, openBlockers: [5] },
    ]);
  });
});
