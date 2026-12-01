import path from 'node:path';

const FORBIDDEN_NAME_CHARACTERS = /[/\\*]/;
const NUL = '\u0000';
const WINDOWS_DRIVE = /^[A-Za-z]:/;

/** Reports whether name is a single plain path segment. */
export function isFileName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !FORBIDDEN_NAME_CHARACTERS.test(name) && !name.includes(NUL);
}

/** Reports whether candidate is absolute on any platform, including a Windows drive. */
export function isAbsolutePath(candidate: string): boolean {
  return path.posix.isAbsolute(candidate) || path.win32.isAbsolute(candidate) || WINDOWS_DRIVE.test(candidate);
}

/**
 * Reports whether candidate is a non-empty slash-separated relative path
 * without empty, "." or ".." segments, so it can only point inside its root.
 */
export function isRelativePath(candidate: string): boolean {
  if (candidate === '' || isAbsolutePath(candidate)) {
    return false;
  }
  return candidate.split('/').every(isFileName);
}

/**
 * Reports whether dir is a slash-separated relative path without empty,
 * "." or ".." segments, so it can only point inside its root.
 */
export function isRelativeDir(dir: string): boolean {
  return isRelativePath(dir);
}

/**
 * Reports whether pattern looks like "<dir>/<prefix>*": relative, no "..",
 * and scoped to the owned prefix, so the delete step can never touch
 * entries the project owns.
 */
export function isRemovePattern(pattern: string, ownedPrefix: string): boolean {
  const separator = pattern.lastIndexOf('/');
  const dir = pattern.slice(0, separator + 1);
  const last = pattern.slice(separator + 1);
  if (last !== `${ownedPrefix}*`) {
    return false;
  }
  return dir === '' || isRelativeDir(dir.slice(0, -1));
}

/** Returns the directory part of a removeFirst pattern, relative to the sync target ("." for the target itself). */
export function removeDir(pattern: string): string {
  return path.posix.dirname(pattern);
}
