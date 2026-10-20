import type { ChildProcess } from "node:child_process";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

const outputDrainTimeoutMs = 5000;

function processStreams(child: ChildProcess): Readable[] {
  return [child.stdout, child.stderr].filter(
    (stream): stream is Readable => stream !== null,
  );
}

function ignoreAbort(error: unknown): void {
  if (error instanceof Error && error.name === "AbortError") return;
  throw error;
}

// 'exit' can fire before the last output lines are read. Wait for the pipes
// to close, but not forever: a background process the child left running may
// hold them open, which would also keep this orchestrator from exiting.
// The losing timeout is aborted so no timer outlives the drain.
export async function drainOutput(
  child: ChildProcess,
  timeoutMs = outputDrainTimeoutMs,
): Promise<void> {
  const streams = processStreams(child);
  const timeout = new AbortController();
  const allClosed = Promise.all(
    streams.map((stream) => finished(stream).catch(() => undefined)),
  );
  const timedOut = delay(timeoutMs, undefined, { signal: timeout.signal })
    .catch(ignoreAbort);
  try {
    await Promise.race([allClosed, timedOut]);
  } finally {
    timeout.abort();
  }
  streams.forEach((stream) => stream.destroy());
}

// -pid reaches the child's whole process group; spawn the child detached.
export function killProcessGroup(
  child: ChildProcess,
  signal: NodeJS.Signals,
): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}
