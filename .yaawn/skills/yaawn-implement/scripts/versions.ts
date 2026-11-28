// Reads an agent CLI's x.y.z version and compares it with a minimum.

const versionPattern = /(\d+)\.(\d+)\.(\d+)/;
const maxVersionOutputLength = 1024;

// The output comes from a binary on the PATH: only the first x.y.z within
// its first characters is trusted.
export function firstVersion(versionOutput: string): number[] | null {
  const match = versionPattern.exec(versionOutput.slice(0, maxVersionOutputLength));
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isVersionBelow(found: readonly number[], minimum: readonly number[]): boolean {
  const differing = minimum.findIndex((part, index) => found[index] !== part);
  return differing !== -1 && found[differing] < minimum[differing];
}
