import path from "node:path";
import process from "node:process";

const PROJECT_ROOT_ENV = "INIT_CWD";

/**
 * Prefers INIT_CWD, which npm sets to the directory npx was started in,
 * over the working directory.
 */
export function resolveProjectRoot(
  env: NodeJS.ProcessEnv = process.env,
  workingDirectory: string = process.cwd(),
): string {
  const initCwd = env[PROJECT_ROOT_ENV];
  return path.resolve(initCwd !== undefined && initCwd !== "" ? initCwd : workingDirectory);
}
