import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultBranches, listPorcelain } from "../../../lib/yaawn-worktrees.js";
import {
  maxSettingsBytes,
  pullRequestEnabledIn,
  pullRequestSettingKey,
  readPullRequestSetting,
  settingsFileIn,
  verificationOpensPullRequest,
} from "./settings.js";

// mainCopy reads the mocked porcelain and default branches.
vi.mock("../../../lib/yaawn-worktrees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/yaawn-worktrees.js")>();
  const { mainCopyFromPorcelain } = await import("../../../lib/yaawn-porcelain.js");
  const listPorcelain = vi.fn(() => "");
  const defaultBranches = vi.fn(() => ["main", "master"]);
  return {
    ...actual,
    listPorcelain,
    defaultBranches,
    mainCopy: () => mainCopyFromPorcelain(listPorcelain(), defaultBranches()),
  };
});

let projectRoot: string;
let mainCopy: string;
let worktree: string;

const writeSettings = (folder: string, content: string): void => {
  mkdirSync(path.join(folder, ".yaawn"), { recursive: true });
  writeFileSync(settingsFileIn(folder), content);
};

const settingsWith = (value: unknown): string =>
  JSON.stringify({ agent: "copilot", [pullRequestSettingKey]: value });

const porcelainFor = (mainBranch: string): string =>
  [
    `worktree ${projectRoot}/.git`,
    "bare",
    "",
    `worktree ${mainCopy}`,
    "HEAD 1111111111111111111111111111111111111111",
    `branch refs/heads/${mainBranch}`,
    "",
    `worktree ${worktree}`,
    "HEAD 2222222222222222222222222222222222222222",
    "branch refs/heads/yaawn/100",
    "",
  ].join("\n");

beforeEach(() => {
  projectRoot = mkdtempSync(path.join(tmpdir(), "yaawn-settings-"));
  mainCopy = path.join(projectRoot, "main");
  worktree = path.join(projectRoot, "yaawn-100");
  mkdirSync(mainCopy);
  mkdirSync(worktree);
  vi.mocked(listPorcelain).mockReturnValue(porcelainFor("main"));
  vi.mocked(defaultBranches).mockReturnValue(["main", "master"]);
});

afterEach(() => {
  rmSync(projectRoot, { recursive: true, force: true });
});

describe("settingsFileIn", () => {
  it("points at the settings file inside the given folder", () => {
    expect(settingsFileIn(mainCopy)).toBe(path.join(mainCopy, ".yaawn", "yaawn-settings.json"));
  });
});

describe("pullRequestEnabledIn", () => {
  it("is enabled only by an explicit true", () => {
    expect(pullRequestEnabledIn(settingsWith(true))).toBe(true);
  });

  it.each([
    ["false", false],
    ["the string true", "true"],
    ["the number 1", 1],
    ["null", null],
    ["an object", { enabled: true }],
  ])("is disabled when the value is %s", (_name, value) => {
    expect(pullRequestEnabledIn(settingsWith(value))).toBe(false);
  });

  it("is disabled when the key is missing", () => {
    expect(pullRequestEnabledIn(JSON.stringify({ agent: "copilot" }))).toBe(false);
  });

  it.each([
    ["an array", "[true]"],
    ["a boolean", "true"],
    ["null", "null"],
    ["a string", '"verificationOpensPullRequest"'],
  ])("is disabled when the document is %s", (_name, content) => {
    expect(pullRequestEnabledIn(content)).toBe(false);
  });

  it("ignores an inherited key", () => {
    expect(pullRequestEnabledIn(`{"__proto__": {"${pullRequestSettingKey}": true}}`)).toBe(false);
  });

  it("throws on unparsable JSON", () => {
    expect(() => pullRequestEnabledIn("{not json")).toThrow();
  });
});

describe("readPullRequestSetting", () => {
  it("is enabled when the file holds an explicit true", () => {
    writeSettings(mainCopy, settingsWith(true));

    expect(readPullRequestSetting(mainCopy)).toBe(true);
  });

  it("is disabled when the file holds false", () => {
    writeSettings(mainCopy, settingsWith(false));

    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("is disabled when the file is missing", () => {
    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("is disabled when the folder does not exist", () => {
    expect(readPullRequestSetting(path.join(projectRoot, "missing"))).toBe(false);
  });

  it("is disabled when the file is unparsable", () => {
    writeSettings(mainCopy, '{"verificationOpensPullRequest": true');

    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("is disabled when the value is not a boolean", () => {
    writeSettings(mainCopy, settingsWith("true"));

    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("is disabled when the settings path is a directory", () => {
    mkdirSync(settingsFileIn(mainCopy), { recursive: true });

    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("is disabled when the file is larger than the limit", () => {
    const padding = " ".repeat(maxSettingsBytes);
    writeSettings(mainCopy, `${settingsWith(true)}${padding}`);

    expect(readPullRequestSetting(mainCopy)).toBe(false);
  });

  it("reads a file exactly at the limit", () => {
    const content = settingsWith(true);
    writeSettings(mainCopy, content.padEnd(maxSettingsBytes, " "));

    expect(readPullRequestSetting(mainCopy)).toBe(true);
  });
});

describe("verificationOpensPullRequest", () => {
  it("reads the setting from the main copy", () => {
    writeSettings(mainCopy, settingsWith(true));

    expect(verificationOpensPullRequest()).toBe(true);
  });

  it("ignores a settings file in the issue's worktree", () => {
    writeSettings(worktree, settingsWith(true));

    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("follows the main copy when it disables pull requests", () => {
    writeSettings(mainCopy, settingsWith(false));
    writeSettings(worktree, settingsWith(true));

    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("resolves the main copy on the repository's default branch", () => {
    vi.mocked(listPorcelain).mockReturnValue(porcelainFor("trunk"));
    vi.mocked(defaultBranches).mockReturnValue(["trunk", "main", "master"]);
    writeSettings(mainCopy, settingsWith(true));

    expect(verificationOpensPullRequest()).toBe(true);
  });

  it("is disabled when the main copy has no settings file", () => {
    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("is disabled when git cannot list the worktrees", () => {
    vi.mocked(listPorcelain).mockImplementation(() => {
      throw new Error("git worktree list failed");
    });

    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("is disabled when git lists no worktree", () => {
    vi.mocked(listPorcelain).mockReturnValue("");

    expect(verificationOpensPullRequest()).toBe(false);
  });
});
