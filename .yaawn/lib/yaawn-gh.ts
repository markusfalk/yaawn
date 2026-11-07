import { execFile } from "node:child_process";
import { promisify } from "node:util";

// The one gh wrapper of the skill scripts. Asynchronous only: gh's stderr is
// captured into the error, never printed on its own.

const execFileAsync = promisify(execFile);

export async function gh(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, { encoding: "utf-8" });
  return stdout;
}

export async function succeeds(command: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(command, args);
    return true;
  } catch {
    return false;
  }
}
