import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  agents,
  CONFIG_DIR,
  fill,
  SETTINGS_FILE,
} from "../config/index.js";
import type { Prompts } from "../wizard/index.js";
import {
  EXIT_ERROR,
  EXIT_INTERRUPTED,
  EXIT_OK,
  helpText,
  parseArgs,
  versionText,
} from "./index.js";
import {
  acceptingPrompts,
  cancellingPrompts,
  FIXTURE_VERSION,
  Harness,
  newHarness,
  OWL_SHOCKED,
  shippedEntries,
  tempDirs,
} from "./run.test-harness.js";

let harness: Harness;

beforeEach(async () => {
  harness = await newHarness();
});

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("run: help and version", () => {
  it.each(["-h", "--help"])(
    "prints the help for %s and writes nothing",
    async (flag) => {
      const outcome = await harness.run([flag]);

      expect(outcome.code).toBe(EXIT_OK);
      expect(outcome.stdout).toBe(
        `${helpText(harness.messages(), FIXTURE_VERSION)}\n`,
      );
      expect(outcome.stdout).toContain(
        "passing verification opens a pull request\n(default yes); these answers are saved in .yaawn/yaawn-settings.json.",
      );
      expect(outcome.stdout).toContain(".yaawn/yaawn-settings.json");
      await harness.expectProjectEmpty();
    },
  );

  it("lists exactly the registered agents for --agent in the help and no copilot", async () => {
    const outcome = await harness.run(["--help"]);
    const listed = /--agent <name>\s+Coding agent to check for the project, one of:\s+([^.]+)\./.exec(
      outcome.stdout,
    )?.[1];

    expect(outcome.code).toBe(EXIT_OK);
    expect(listed?.split(", ")).toEqual(agents());
    expect(outcome.stdout).not.toMatch(/copilot/i);
  });

  it.each(["-v", "--version"])("prints the version for %s", async (flag) => {
    const outcome = await harness.run([flag]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toBe(
      `${versionText(harness.messages(), FIXTURE_VERSION)}\n`,
    );
  });
});

describe("run: process contract", () => {
  it("stops without a terminal and writes nothing", async () => {
    const outcome = await harness.run([], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(harness.messages().noTerminal);
    await harness.expectProjectEmpty();
  });

  it("ignores unknown flags", async () => {
    const outcome = await harness.run(["--unknown-flag"]);

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectExists(shippedEntries);
  });

  it("names the file and field of an invalid config and writes nothing", async () => {
    const settings = path.join(harness.packageRoot, CONFIG_DIR, SETTINGS_FILE);
    await fs.writeFile(
      settings,
      (await fs.readFile(settings, "utf8")).replace('"#0096ff"', '"blue"'),
    );

    const outcome = await harness.run([]);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(SETTINGS_FILE);
    expect(outcome.stderr).toContain("brandColor");
    await harness.expectProjectEmpty();
  });

  it("exits 130 and writes nothing when a wizard prompt is cancelled with Ctrl+C", async () => {
    const outcome = await harness.run([], { prompts: cancellingPrompts });

    expect(outcome.code).toBe(EXIT_INTERRUPTED);
    expect(outcome.stderr).toContain(harness.messages().installCancelled);
    await harness.expectProjectEmpty();
  });

  it("shows no final owl face when a wizard prompt is cancelled with Ctrl+C", async () => {
    const outcome = await harness.run([], { prompts: cancellingPrompts });

    expect(outcome.stdout).not.toMatch(/\((♥,♥|x,x)\)/);
  });

  it("fails closed with one line and writes nothing when a prompt fails", async () => {
    const failing: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("boom")),
    };

    const outcome = await harness.run([], { prompts: failing });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toBe(
      `${fill(harness.messages().installFailed, { error: "boom" })}\n`,
    );
    await harness.expectProjectEmpty();
  });

  it("shows the shocked owl when a prompt fails", async () => {
    const failing: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("boom")),
    };

    const outcome = await harness.run([], { prompts: failing });

    expect(outcome.stdout).toContain(OWL_SHOCKED);
  });
});

describe("parseArgs", () => {
  it("reads a valid --agent value", () => {
    expect(parseArgs(["--agent", "claude"])).toMatchObject({
      agent: AGENT_CLAUDE,
      invalidAgent: false,
    });
  });

  it("leaves the agent unset without --agent", () => {
    expect(parseArgs([])).toMatchObject({
      agent: undefined,
      invalidAgent: false,
    });
  });

  it("flags an invalid --agent value", () => {
    expect(parseArgs(["--agent", "rm -rf /"])).toMatchObject({
      agent: undefined,
      invalidAgent: true,
    });
  });
});
