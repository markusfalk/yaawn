import { fileURLToPath } from 'node:url';

/** This file compiles to dist/cli/, two levels below the package root. */
const compiledDirToPackageRoot = '../../';

/**
 * Returns the package root, which holds config/, agents/, yaawn/, github/
 * and package.json: the directory two levels above the compiled entry.
 */
export function resolvePackageRoot(entryUrl: string = import.meta.url): string {
  return fileURLToPath(new URL(compiledDirToPackageRoot, entryUrl));
}
