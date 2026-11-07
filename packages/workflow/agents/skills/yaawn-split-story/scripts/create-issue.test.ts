import { describe, expect, it } from "vitest";
import { parseOptions } from "./create-issue.js";

const required = [
  "--template",
  "yaawn-story.md",
  "--title",
  "Slice",
  "--body-file",
  "body.md",
];

describe("parseOptions", () => {
  it("reads the original, the required flags and --depends-on", () => {
    expect(parseOptions(["12", ...required, "--depends-on", "#3, 4"])).toEqual({
      original: 12,
      template: "yaawn-story.md",
      title: "Slice",
      bodyFile: "body.md",
      dependsOn: [3, 4],
    });
  });

  it.each([["--depend-on"], ["--labels"]])(
    "rejects the unknown flag %s",
    (flag) => {
      expect(() => parseOptions(["12", ...required, flag, "3"])).toThrow(
        `unknown flag ${flag}`,
      );
    },
  );
});
