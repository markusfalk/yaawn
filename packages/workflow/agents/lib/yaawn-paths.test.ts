import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { installedPayloadPaths } from './yaawn-paths.js';

interface SyncTarget {
  source: string;
  removeFirst: string[];
}

// The installer's own record of what it owns in .yaawn/: the globs it clears
// before it copies the agent payload, and the shared docs at the payload's
// top level, which it copies as they are.
const installTasks = JSON.parse(
  readFileSync(new URL('../../config/install-tasks.json', import.meta.url), 'utf-8'),
) as { syncTargets: SyncTarget[] };
const payloadGlobs =
  installTasks.syncTargets.find(({ source }) => source === 'agents')?.removeFirst ?? [];
const payloadDocs = readdirSync(new URL('..', import.meta.url)).filter((name) =>
  /^yaawn-.+\.md$/.test(name),
);

describe('installedPayloadPaths', () => {
  it('names every path the installer owns in .yaawn/', () => {
    expect([...installedPayloadPaths].sort()).toEqual(
      [...payloadGlobs, ...payloadDocs].map((entry) => `.yaawn/${entry}`).sort(),
    );
  });
});
