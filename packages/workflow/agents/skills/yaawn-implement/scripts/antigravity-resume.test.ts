import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { interruptedConversation } from "./antigravity-resume.js";

const conversationId = "0f6c2a4e-8b1d-4c3e-9a57-2d8e1f0b6c3a";
const initEvent = { type: "init", conversation_id: conversationId };
const resultEvent = (status: string) => ({
  type: "result",
  status,
  conversation_id: conversationId,
  usage: { input_tokens: 10, output_tokens: 2 },
});

const lines = (...events: unknown[]): string =>
  events
    .map((event) => (typeof event === "string" ? event : JSON.stringify(event)))
    .map((line) => `${line}\n`)
    .join("");

describe("interruptedConversation", () => {
  let dir: string;
  let transcript: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-agy-resume-"));
    transcript = path.join(dir, "yaawn-181-overnight-session-1.jsonl");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns the conversation id of a session that stopped before its result event", () => {
    writeFileSync(transcript, lines(initEvent, { type: "step_update", step: 1 }));

    expect(interruptedConversation(transcript)).toBe(conversationId);
  });

  it("starts fresh after a session that finished with a success result", () => {
    writeFileSync(transcript, lines(initEvent, resultEvent("SUCCESS")));

    expect(interruptedConversation(transcript)).toBeNull();
  });

  it("resumes a session whose result event reports an error", () => {
    writeFileSync(transcript, lines(initEvent, resultEvent("ERROR")));

    expect(interruptedConversation(transcript)).toBe(conversationId);
  });

  it("starts fresh when there is no earlier transcript", () => {
    expect(interruptedConversation(transcript)).toBeNull();
  });

  it("never follows a symlink at the transcript path", () => {
    const planted = path.join(dir, "planted.jsonl");
    writeFileSync(planted, lines(initEvent));
    symlinkSync(planted, transcript);

    expect(interruptedConversation(transcript)).toBeNull();
  });

  it("skips malformed lines and still finds the id", () => {
    writeFileSync(
      transcript,
      lines("not json", "{\"type\":", initEvent, "[1, 2]", "null"),
    );

    expect(interruptedConversation(transcript)).toBe(conversationId);
  });

  it.each([
    ["starts with -", "--dangerously-skip-permissions"],
    ["holds a space", "abc def"],
    ["holds a slash", "../brain/abc"],
    ["is no string", 42],
  ])("ignores a conversation id that %s", (_case, id) => {
    writeFileSync(transcript, lines({ type: "init", conversation_id: id }));

    expect(interruptedConversation(transcript)).toBeNull();
  });

  describe("a transcript of about 100 KiB whose success result crosses the 64 KiB head", () => {
    const filler = { type: "step_update", text: "x".repeat(1024) };
    // About 60 KiB of events, then a 40 KiB result line ending near 100 KiB.
    const start = lines(initEvent, ...Array.from({ length: 57 }, () => filler));
    const result = lines({ ...resultEvent("SUCCESS"), text: "x".repeat(40 * 1024) });

    it.each([
      ["with", result],
      ["without", result.trimEnd()],
    ])("starts fresh %s a trailing newline", (_case, end) => {
      writeFileSync(transcript, start + end);

      expect(interruptedConversation(transcript)).toBeNull();
    });
  });

  describe("a transcript of about 3 MiB, larger than its read windows", () => {
    const filler = { type: "step_update", text: "x".repeat(1024) };
    const middle = Array.from({ length: 3 * 1024 }, () => filler);

    it("reads the id from its head", () => {
      writeFileSync(transcript, lines(initEvent, ...middle));

      expect(interruptedConversation(transcript)).toBe(conversationId);
    });

    it("reads the success result from its tail", () => {
      writeFileSync(transcript, lines(initEvent, ...middle, resultEvent("SUCCESS")));

      expect(interruptedConversation(transcript)).toBeNull();
    });
  });
});
