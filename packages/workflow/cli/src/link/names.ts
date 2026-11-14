import path from "node:path";

const UNSAFE_NAME_CHARACTERS = /[/\\\p{Cc}\p{White_Space}]/u;

/**
 * Accepts a single path element without separators, dot segments,
 * control characters or whitespace, so it can neither escape its folder
 * nor break a report or import line.
 */
export function isSafeName(name: string): boolean {
  return name !== "" && name !== "." && name !== ".." && !UNSAFE_NAME_CHARACTERS.test(name);
}

/** Accepts a clean, relative, slash-separated path made of safe names only. */
export function isSafeRelative(relative: string): boolean {
  if (relative === "" || path.posix.isAbsolute(relative) || path.posix.normalize(relative) !== relative) {
    return false;
  }
  return relative.split("/").every(isSafeName);
}

/** Returns the slash-separated path from the folder of linkRelative to targetRelative, both project-relative, clean and nested. */
export function relativeTarget(linkRelative: string, targetRelative: string): string {
  const parent = path.posix.dirname(linkRelative);
  const depth = parent === "." ? 0 : parent.split("/").length;
  return "../".repeat(depth) + targetRelative;
}

/** Reports whether candidate lies inside root; both must be absolute and normalized. */
export function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  if (path.isAbsolute(relative)) {
    return false;
  }
  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}
