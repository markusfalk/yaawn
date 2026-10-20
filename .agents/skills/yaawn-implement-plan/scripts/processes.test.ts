import type { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { afterEach, describe, it, expect, vi } from "vitest";
import { drainOutput, killProcessGroup } from "./processes.js";

function fakeChild(pid?: number): ChildProcess {
  return {
    pid,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  } as unknown as ChildProcess;
}

function closeStreams(child: ChildProcess): void {
  [child.stdout, child.stderr].forEach((stream) => {
    stream?.resume();
    (stream as PassThrough | null)?.end();
  });
}

const pendingTimerCount = (): number =>
  process
    .getActiveResourcesInfo()
    .filter((resource) => resource === "Timeout").length;

function errorWithCode(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("drainOutput", () => {
  it("leaves no timer pending after the streams close", async () => {
    const child = fakeChild();
    const timersBefore = pendingTimerCount();
    const draining = drainOutput(child, 60_000);

    closeStreams(child);
    await draining;

    expect(pendingTimerCount()).toBe(timersBefore);
  });

  it("stops waiting after the timeout when a stream stays open", async () => {
    const child = fakeChild();

    await drainOutput(child, 10);

    expect(child.stdout?.destroyed).toBe(true);
  });
});

describe("killProcessGroup", () => {
  it("signals the whole process group of the child", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    killProcessGroup(fakeChild(4242), "SIGTERM");

    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM");
  });

  it("does nothing for a child without a pid", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    killProcessGroup(fakeChild(), "SIGTERM");

    expect(kill).not.toHaveBeenCalled();
  });

  it("ignores a process group that is already gone", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("ESRCH");
    });

    expect(() => killProcessGroup(fakeChild(4242), "SIGTERM")).not.toThrow();
  });

  it("rethrows any other error", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("EPERM");
    });

    expect(() => killProcessGroup(fakeChild(4242), "SIGTERM")).toThrow("EPERM");
  });
});
