import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  maxSettingsBytes,
  pullRequestEnabledIn,
  pullRequestSettingKey,
  readPullRequestSetting,
  settingsFileIn,
  verificationOpensPullRequest,
} from "./settings.js";

const gitAnswers = vi.hoisted(() => ({
  worktreeList: (): string => "",
  commonDir: "",
  bareHead: "main",
}));

// Stands in for the git process: it answers the worktree list and the bare
// repository's HEAD; any other command fails, so no test reaches the system.
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: (command: string, args: readonly string[] = []): string => {
    const commandLine = [command, ...args].join(" ");
    if (commandLine === "git worktree list --porcelain") return gitAnswers.worktreeList();
    if (commandLine === "git rev-parse --path-format=absolute --git-common-dir") {
      return `${gitAnswers.commonDir}\n`;
    }
    if (commandLine === `git --git-dir ${gitAnswers.commonDir} symbolic-ref --quiet --short HEAD`) {
      return `${gitAnswers.bareHead}\n`;
    }
    throw new Error(`unexpected command: ${commandLine}`);
  },
}));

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
    "branch refs/heads/yaawn/100-pull-request-setting",
    "",
  ].join("\n");

beforeEach(() => {
  projectRoot = mkdtempSync(path.join(tmpdir(), "yaawn-settings-"));
  mainCopy = path.join(projectRoot, "main");
  worktree = path.join(projectRoot, "yaawn-100-pull-request-setting");
  mkdirSync(mainCopy);
  mkdirSync(worktree);
  gitAnswers.worktreeList = () => porcelainFor("main");
  gitAnswers.commonDir = path.join(projectRoot, ".git");
  gitAnswers.bareHead = "main";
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
    gitAnswers.worktreeList = () => porcelainFor("trunk");
    gitAnswers.bareHead = "trunk";
    writeSettings(mainCopy, settingsWith(true));

    expect(verificationOpensPullRequest()).toBe(true);
  });

  it("is disabled when the main copy has no settings file", () => {
    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("is disabled when git cannot list the worktrees", () => {
    gitAnswers.worktreeList = () => {
      throw new Error("git worktree list failed");
    };

    expect(verificationOpensPullRequest()).toBe(false);
  });

  it("is disabled when git lists no worktree", () => {
    gitAnswers.worktreeList = () => "";

    expect(verificationOpensPullRequest()).toBe(false);
  });
});
