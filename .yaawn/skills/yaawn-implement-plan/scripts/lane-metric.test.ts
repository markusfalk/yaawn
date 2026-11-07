import { afterEach, describe, expect, it, vi } from "vitest";
import { laneDurationOf } from "./lane-metric.js";

describe("laneDurationOf", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the lane's wall-clock time from its start to now", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T10:00:00Z"));
    const startedAt = Date.now();

    vi.advanceTimersByTime(12 * 60 * 1000 + 345);

    expect(laneDurationOf(startedAt)).toEqual({ durationMs: 720_345 });
  });

  it("records no duration for a lane that never started", () => {
    expect(laneDurationOf(null)).toEqual({});
  });

  it("reads 0, never a negative duration, when the clock jumps back", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T10:00:00Z"));
    const startedAt = Date.now();

    vi.setSystemTime(new Date("2026-11-07T09:59:00Z"));

    expect(laneDurationOf(startedAt)).toEqual({ durationMs: 0 });
  });
});
