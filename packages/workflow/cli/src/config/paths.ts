import fs from 'node:fs';
import path from 'node:path';
import { PathEscapeError } from './errors.js';
import { isAbsolutePath } from './names.js';

/**
 * Joins the slash-separated elements onto root and returns the absolute
 * result. Rejects absolute elements, results outside root, and existing
 * symlinks that resolve outside root.
 */
export function contain(root: string, ...elements: readonly string[]): string {
  const relative = path.posix.join(...elements);
  if (isAbsolutePath(relative)) {
    throw new PathEscapeError(relative, root);
  }
  const absoluteRoot = path.resolve(root);
  const joined = path.join(absoluteRoot, ...relative.split('/'));
  if (!isWithin(absoluteRoot, joined)) {
    throw new PathEscapeError(relative, root);
  }
  assertNoSymlinkEscape(absoluteRoot, joined);
  return joined;
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  if (path.isAbsolute(relative)) {
    return false;
  }
  return relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

/** Resolves the deepest existing part of candidate and verifies it still lies inside the resolved root. */
function assertNoSymlinkEscape(root: string, candidate: string): void {
  const realRoot = realpathIfExists(root);
  if (realRoot === undefined) {
    return;
  }
  const resolved = fs.realpathSync(deepestExisting(root, candidate));
  if (!isWithin(realRoot, resolved)) {
    throw new PathEscapeError(candidate, root);
  }
}

function realpathIfExists(target: string): string | undefined {
  try {
    return fs.realpathSync(target);
  } catch (error) {
    if (isMissingEntry(error)) {
      return undefined;
    }
    throw error;
  }
}

function deepestExisting(root: string, candidate: string): string {
  let current = candidate;
  while (current !== root && path.dirname(current) !== current) {
    if (existsWithoutFollowing(current)) {
      return current;
    }
    current = path.dirname(current);
  }
  return root;
}

function existsWithoutFollowing(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

function isMissingEntry(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
