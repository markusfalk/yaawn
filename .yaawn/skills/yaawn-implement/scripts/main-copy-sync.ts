import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type MainCopySync, syncMainCopy } from '../../../lib/yaawn-main-copy-sync.js';

// The first action of every workflow step (refine, design, document,
// implement, verify): brings the main copy up to date with its upstream
// before any other work, so the step never starts from a stale main.
//
// Usage: main-copy-sync.ts   prints nothing when the main copy is up to date
//                            or was brought up to date; prints
//                            `FAIL <reason>` and exits 1 when the update is
//                            not safe — the step must stop then

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message.trim() : String(error);

// An unexpected error stops the step like any other unsafe update.
async function syncOrStop(from?: string): Promise<MainCopySync> {
  try {
    return await syncMainCopy(from);
  } catch (error: unknown) {
    return { ok: false, reason: messageOf(error) };
  }
}

// `from` is the folder the main copy is looked up from (default: the
// current folder).
export async function runMainCopySync(from?: string): Promise<MainCopySync> {
  const result = await syncOrStop(from);
  if (!result.ok) console.log(`FAIL ${result.reason}`);
  return result;
}

export const exitCodeFor = (result: MainCopySync): number => (result.ok ? 0 : 1);

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  runMainCopySync().then((result) => {
    process.exitCode = exitCodeFor(result);
  });
}
