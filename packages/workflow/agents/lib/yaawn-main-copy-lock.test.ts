import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gitIn } from "./yaawn-bare-layout.fixture.js";
import {
  lockTimeoutReason,
  withFileLock,
  withMainCopyLock,
} from "./yaawn-main-copy-lock.js";

// Lets a test make the lock's write fail; every other call writes for real.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, writeSync: vi.fn(actual.writeSync) };
});

const diskFull = (): Error =>
  Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });

// A pid that belonged to a process which has already exited.
const deadPid = (): number => {
  const child = spawnSync(process.execPath, ["-e", ""]);
  return child.pid ?? 0;
};

const holder = (pid: number, startedAt: number): string =>
  JSON.stringify({ pid, startedAt, token: "other-holder" });

// Small waits keep a broken lock from hanging the suite.
const quick = { waitMs: 5_000, pollMs: 10 };

describe("withFileLock", () => {
  let scratch: string;
  let lockPath: string;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), "yaawn-main-copy-lock-"));
    lockPath = path.join(scratch, "yaawn-main-copy-sync.lock");
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it("holds the lock while the callback runs and releases it after", async () => {
    const result = await withFileLock(
      lockPath,
      async () => ({ ok: true as const, held: existsSync(lockPath) }),
      quick,
    );

    expect({ result, after: existsSync(lockPath) }).toEqual({
      result: { ok: true, held: true },
      after: false,
    });
  });

  it("releases the lock when the callback throws", async () => {
    const run = withFileLock(
      lockPath,
      async () => {
        throw new Error("boom");
      },
      quick,
    );

    await expect(run).rejects.toThrow("boom");
    expect(existsSync(lockPath)).toBe(false);
  });

  it("lets a second caller wait until the first releases, then run", async () => {
    const order: string[] = [];
    let release = (): void => {};
    const firstHolds = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = withFileLock(
      lockPath,
      async () => {
        order.push("first starts");
        await firstHolds;
        order.push("first ends");
        return { ok: true as const };
      },
      quick,
    );
    const second = withFileLock(
      lockPath,
      async () => {
        order.push("second runs");
        return { ok: true as const };
      },
      quick,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();

    expect(await Promise.all([first, second])).toEqual([{ ok: true }, { ok: true }]);
    expect({ order, after: existsSync(lockPath) }).toEqual({
      order: ["first starts", "first ends", "second runs"],
      after: false,
    });
  });

  it("takes over a lock whose holder process is gone", async () => {
    writeFileSync(lockPath, holder(deadPid(), Date.now()));

    const result = await withFileLock(lockPath, async () => ({ ok: true as const }), quick);

    expect({ result, after: existsSync(lockPath) }).toEqual({
      result: { ok: true },
      after: false,
    });
  });

  it("takes over a lock older than the stale age", async () => {
    writeFileSync(lockPath, holder(process.pid, Date.now() - 181_000));

    const result = await withFileLock(lockPath, async () => ({ ok: true as const }), quick);

    expect({ result, after: existsSync(lockPath) }).toEqual({
      result: { ok: true },
      after: false,
    });
  });

  it("stops with the timeout reason when a live lock outlasts the wait", async () => {
    let clock = 1_000;
    const lock = holder(process.pid, clock);
    writeFileSync(lockPath, lock);
    let ran = false;

    const result = await withFileLock(
      lockPath,
      async () => {
        ran = true;
        return { ok: true as const };
      },
      {
        waitMs: 3_000,
        pollMs: 500,
        staleMs: 60_000,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
      },
    );

    expect({ result, ran, lock: readFileSync(lockPath, "utf-8") }).toEqual({
      result: { ok: false, reason: lockTimeoutReason },
      ran: false,
      lock,
    });
  });

  it("stops with the reason when the lock cannot be created", async () => {
    const unreachable = path.join(scratch, "missing", "yaawn-main-copy-sync.lock");
    let ran = false;

    const result = await withFileLock(
      unreachable,
      async () => {
        ran = true;
        return { ok: true as const };
      },
      quick,
    );

    expect({
      reason: result.ok ? null : result.reason.split(" — ")[0],
      ran,
    }).toEqual({ reason: "could not create the main copy lock", ran: false });
  });

  it("removes its half-written lock when writing the holder fails", async () => {
    vi.mocked(writeSync).mockImplementationOnce(() => {
      throw diskFull();
    });

    const result = await withFileLock(lockPath, async () => ({ ok: true as const }), quick);

    expect({ result, after: existsSync(lockPath) }).toEqual({
      result: {
        ok: false,
        reason: "could not create the main copy lock — ENOSPC: no space left on device, write",
      },
      after: false,
    });
  });

  it("removes its lock when the holder is only partly written", async () => {
    vi.mocked(writeSync).mockImplementationOnce(() => 0);

    const result = await withFileLock(lockPath, async () => ({ ok: true as const }), quick);

    expect({
      reason: result.ok ? null : result.reason.split(" — ")[0],
      after: existsSync(lockPath),
    }).toEqual({ reason: "could not create the main copy lock", after: false });
  });

  it("keeps another holder's replacement when its own write fails", async () => {
    const other = holder(process.pid, Date.now());
    vi.mocked(writeSync).mockImplementationOnce(() => {
      rmSync(lockPath);
      writeFileSync(lockPath, other);
      throw diskFull();
    });

    const result = await withFileLock(lockPath, async () => ({ ok: true as const }), quick);

    expect({ ok: result.ok, lock: readFileSync(lockPath, "utf-8") }).toEqual({
      ok: false,
      lock: other,
    });
  });

  it("leaves a lock alone that another holder took over meanwhile", async () => {
    const other = holder(process.pid, Date.now());

    await withFileLock(
      lockPath,
      async () => {
        writeFileSync(lockPath, other);
        return { ok: true as const };
      },
      quick,
    );

    expect(readFileSync(lockPath, "utf-8")).toBe(other);
  });
});

describe("withMainCopyLock", () => {
  let scratch: string;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), "yaawn-main-copy-lock-git-"));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it("keeps the lock in the main copy's git folder", async () => {
    gitIn(scratch, ["init", "-q"]);
    const lockPath = path.join(scratch, ".git", "yaawn-main-copy-sync.lock");

    const result = await withMainCopyLock(
      scratch,
      async () => ({ ok: true as const, held: existsSync(lockPath) }),
      quick,
    );

    expect({ result, after: existsSync(lockPath) }).toEqual({
      result: { ok: true, held: true },
      after: false,
    });
  });
});
