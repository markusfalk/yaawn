import { describe, expect, it } from "vitest";
import { type DiffFile, packDiffChunks } from "./review-diff.js";

const file = (filePath: string, size: number): DiffFile => ({
  path: filePath,
  size,
});

describe("packDiffChunks", () => {
  it("returns no chunks for an empty diff", () => {
    expect(packDiffChunks([])).toEqual([]);
  });

  it("packs files greedily in path order up to the limit", () => {
    expect(
      packDiffChunks([file("c.ts", 30), file("a.ts", 40), file("b.ts", 50)], 100),
    ).toEqual([[file("a.ts", 40), file("b.ts", 50)], [file("c.ts", 30)]]);
  });

  it("fills a chunk up to exactly the limit", () => {
    expect(packDiffChunks([file("a.ts", 50), file("b.ts", 50)], 100)).toEqual([
      [file("a.ts", 50), file("b.ts", 50)],
    ]);
  });

  it("gives a file larger than the limit a chunk of its own", () => {
    expect(
      packDiffChunks(
        [file("a.ts", 30), file("b.ts", 250), file("c.ts", 20)],
        100,
      ),
    ).toEqual([[file("a.ts", 30)], [file("b.ts", 250)], [file("c.ts", 20)]]);
  });

  it("keeps a single oversized file as one chunk", () => {
    expect(packDiffChunks([file("big.ts", 500_000)])).toEqual([
      [file("big.ts", 500_000)],
    ]);
  });

  it("uses a limit of about 100 KB by default", () => {
    expect(
      packDiffChunks([file("a.ts", 60 * 1024), file("b.ts", 60 * 1024)]),
    ).toHaveLength(2);
    expect(
      packDiffChunks([file("a.ts", 50 * 1024), file("b.ts", 50 * 1024)]),
    ).toHaveLength(1);
  });

  it("packs the same files the same way regardless of input order", () => {
    const files = [
      file("src/b.ts", 70),
      file("docs/a.md", 20),
      file("src/a.ts", 40),
      file("README.md", 10),
    ];

    expect(packDiffChunks([...files].reverse(), 100)).toEqual(
      packDiffChunks(files, 100),
    );
  });

  it("leaves the input untouched", () => {
    const files = [file("b.ts", 10), file("a.ts", 10)];

    packDiffChunks(files, 100);

    expect(files).toEqual([file("b.ts", 10), file("a.ts", 10)]);
  });
});
