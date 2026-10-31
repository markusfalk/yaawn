import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { settingsPath } from "../../yaawn-implement-plan/scripts/agent.js";
import {
  defaultBranches,
  listPorcelain,
  mainCopyFromPorcelain,
} from "../../yaawn-implement-plan/scripts/worktrees.js";

// The installer writes the pull request choice into the gitignored settings
// file of the main copy. Reading it fails closed: only an explicit boolean
// `true` enables pull request creation.

export const pullRequestSettingKey = "verificationOpensPullRequest";
export const maxSettingsBytes = 64 * 1024;

export const settingsFileIn = (mainCopy: string): string =>
  path.join(mainCopy, settingsPath);

// Undefined when the file is missing, not a regular file, or too large.
function readBoundedText(file: string): string | undefined {
  const descriptor = openSync(file, "r");
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || stats.size > maxSettingsBytes) return undefined;
    const buffer = Buffer.alloc(maxSettingsBytes + 1);
    const length = readSync(descriptor, buffer, 0, buffer.length, 0);
    if (length > maxSettingsBytes) return undefined;
    return buffer.toString("utf8", 0, length);
  } finally {
    closeSync(descriptor);
  }
}

export function pullRequestEnabledIn(content: string): boolean {
  const settings: unknown = JSON.parse(content);
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    return false;
  }
  return (
    Object.hasOwn(settings, pullRequestSettingKey) &&
    (settings as Record<string, unknown>)[pullRequestSettingKey] === true
  );
}

export function readPullRequestSetting(mainCopy: string): boolean {
  try {
    const content = readBoundedText(settingsFileIn(mainCopy));
    return content !== undefined && pullRequestEnabledIn(content);
  } catch {
    return false;
  }
}

// The issue's worktree has no copy of the gitignored settings file, so the
// choice is read from the main copy.
export function verificationOpensPullRequest(): boolean {
  try {
    return readPullRequestSetting(
      mainCopyFromPorcelain(listPorcelain(), defaultBranches()),
    );
  } catch {
    return false;
  }
}
