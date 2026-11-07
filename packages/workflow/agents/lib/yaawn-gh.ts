import { execFile } from "node:child_process";
import { promisify } from "node:util";

// The one gh wrapper of the skill scripts. Asynchronous only: gh's stderr is
// captured into the error, never printed on its own. A failure's message is
// gh's own reason, so callers that show only the first line still say why.

const execFileAsync = promisify(execFile);

export function ghFailure(error: unknown): unknown {
  const stderr =
    typeof error === "object" && error !== null && "stderr" in error
      ? String(error.stderr).trim()
      : "";
  return stderr ? new Error(stderr, { cause: error }) : error;
}

export async function gh(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync("gh", args, { encoding: "utf-8" });
    return stdout;
  } catch (error) {
    throw ghFailure(error);
  }
}

export async function succeeds(
  command: string,
  args: string[],
): Promise<boolean> {
  try {
    await execFileAsync(command, args);
    return true;
  } catch {
    return false;
  }
}
