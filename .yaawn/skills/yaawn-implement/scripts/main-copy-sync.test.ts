import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bareLayoutProject,
  head,
  publishCommit,
  status,
} from "../../../lib/yaawn-bare-layout.fixture.js";
import { exitCodeFor, runMainCopySync } from "./main-copy-sync.js";

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "yaawn-main-copy-sync-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(scratch, { recursive: true, force: true });
});

describe("runMainCopySync", () => {
  it("fast-forwards a behind and clean main copy silently", async () => {
    const { mainCopy, publisher } = bareLayoutProject(scratch);
    publishCommit(publisher, "news.md");

    const result = await runMainCopySync(mainCopy);

    expect(result).toEqual({ ok: true, state: { kind: "behind", behind: 1 }, updated: true });
    expect(head(mainCopy)).toBe(head(publisher));
    expect(vi.mocked(console.log)).not.toHaveBeenCalled();
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it("prints FAIL and exits 1 when uncommitted changes block the update", async () => {
    const { mainCopy, publisher } = bareLayoutProject(scratch);
    publishCommit(publisher, "news.md");
    writeFileSync(path.join(mainCopy, "README.md"), "local edit\n");
    const before = { head: head(mainCopy), status: status(mainCopy) };

    const result = await runMainCopySync(mainCopy);

    expect(vi.mocked(console.log)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.log)).toHaveBeenCalledWith(
      expect.stringMatching(/^FAIL main copy is 1 commit behind .* — commit or stash them first$/),
    );
    expect(exitCodeFor(result)).toBe(1);
    expect({ head: head(mainCopy), status: status(mainCopy) }).toEqual(before);
  });
});
