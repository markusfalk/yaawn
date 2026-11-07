import { describe, expect, it } from "vitest";
import { ghFailure } from "./yaawn-gh.js";
import { errorMessage, firstLine } from "./yaawn-errors.js";

describe("ghFailure", () => {
  it("puts gh's own reason first, so a first-line message still says why", () => {
    const failure = Object.assign(
      new Error(
        "Command failed: gh issue view 999999\nGraphQL: Could not resolve",
      ),
      {
        stderr:
          "GraphQL: Could not resolve to an issue with the number of 999999.\n",
      },
    );

    expect(firstLine(errorMessage(ghFailure(failure)))).toBe(
      "GraphQL: Could not resolve to an issue with the number of 999999.",
    );
  });

  it("keeps the original error when gh wrote nothing to stderr", () => {
    const failure = Object.assign(new Error("spawn gh ENOENT"), { stderr: "" });

    expect(ghFailure(failure)).toBe(failure);
  });
});
