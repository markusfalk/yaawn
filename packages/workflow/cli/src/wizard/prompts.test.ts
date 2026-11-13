import { PassThrough, Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { clackPrompts } from "./prompts.js";

class TextSink extends Writable {
  text = "";

  override _write(
    chunk: unknown,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ): void {
    this.text += String(chunk);
    done();
  }
}

/** Runs the clack select with the choices, submits the first option and returns what it drew. */
async function drawnSelect(
  choices: readonly { value: string; name: string; styled?: string }[],
): Promise<string> {
  const input = new PassThrough();
  const output = new TextSink();
  const answer = clackPrompts.select(
    { message: "Pick", choices },
    { input, output },
  );
  setTimeout(() => input.write("\r"), 10);
  await answer;
  return output.text;
}

describe("clackPrompts.select", () => {
  it("draws a styled name with its colour codes", async () => {
    const drawn = await drawnSelect([
      { value: "a", name: "● #1", styled: "\u001b[31m●\u001b[39m #1" },
      { value: "b", name: "  #2" },
    ]);

    expect(drawn).toContain("\u001b[31m●\u001b[39m #1");
  });

  it("draws the sanitized name when the styled name adds more than colour codes", async () => {
    const drawn = await drawnSelect([
      { value: "a", name: "#1", styled: "\u001b]0;pwned\u0007#1" },
      { value: "b", name: "#2", styled: "\u001b[31m#3\u001b[39m" },
    ]);

    expect(drawn).not.toContain("pwned");
    expect(drawn).not.toContain("#3");
    expect(drawn).toContain("#1");
    expect(drawn).toContain("#2");
  });
});

describe("clackPrompts.input", () => {
  it("shows the default and returns it when the answer is empty", async () => {
    const input = new PassThrough();
    const output = new TextSink();
    const answer = clackPrompts.input(
      { message: "review model", default: "gpt-5.3-codex" },
      { input, output },
    );
    setTimeout(() => input.write("\r"), 10);

    expect(await answer).toBe("gpt-5.3-codex");
    expect(output.text).toContain("gpt-5.3-codex");
  });
});
