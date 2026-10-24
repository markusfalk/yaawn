import path from "node:path";
import { fileURLToPath } from "node:url";

/** This file compiles to dist/cli/, two levels below the package root. */
const compiledDirToPackageRoot = "../../";

/**
 * Returns the package root, which holds config/, agents/, yaawn/, github/
 * and package.json: the --package-root value when given, kept for
 * compatibility with the old launcher, else the directory two levels above
 * the compiled entry. Returns undefined when --package-root was given
 * without a value.
 */
export function resolvePackageRoot(
  flagValue: string | undefined,
  entryUrl: string = import.meta.url,
): string | undefined {
  if (flagValue !== undefined) {
    return flagValue === "" ? undefined : path.resolve(flagValue);
  }
  return fileURLToPath(new URL(compiledDirToPackageRoot, entryUrl));
}
