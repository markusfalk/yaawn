import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

// Runs git: synchronously, unattended, or async with redacted errors.

// Runs git with an argument array and throws on a non-zero exit; injectable
// so tests can stand in for git.
export type GitRunner = (args: string[]) => string;

export function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// Never waits for a credential prompt: an unattended lane would hang.
export function gitUnattended(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

export function exitCodeOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }
  return typeof error.status === "number" ? error.status : null;
}

export const execFileAsync = promisify(execFile);

// git's stderr may echo a remote URL with credentials in it.
export function redactedGitError(error: unknown): string {
  const stderr =
    typeof error === "object" && error !== null && "stderr" in error
      ? String(error.stderr)
      : "";
  const line = stderr
    .split("\n")
    .map((text) => text.trim())
    .find(Boolean);
  return line ? `: ${line.replace(/\/\/[^/\s@]+@/g, "//***@")}` : "";
}

export function gitErrorReason(error: unknown): string {
  const stderr = redactedGitError(error);
  if (stderr) return stderr.slice(": ".length);
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0];
}

// Never waits for a credential prompt: an unattended launch would hang.
export async function gitAsync(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    encoding: "utf-8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}
