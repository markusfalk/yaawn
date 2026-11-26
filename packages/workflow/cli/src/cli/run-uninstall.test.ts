import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_CLAUDE, AGENT_COPILOT, AGENT_VIBE } from "../config/index.js";
import { MODE_INSTALL, MODE_UNINSTALL } from "../display/index.js";
import { EXIT_ERROR, EXIT_INTERRUPTED, EXIT_OK } from "./index.js";
import {
  CANCEL,
  FIXTURE_VERSION,
  Harness,
  newHarness,
  ownFiles,
  seededEntries,
  SETTINGS_PATH,
  shippedEntries,
  tempDirs,
  writeFile,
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

describe("run: uninstall", () => {
  it("removes only the shipped entries after confirmation", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run(["--uninstall"], { confirm: true });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved(shippedEntries);
    await harness.expectExists([...ownFiles, ...seededEntries]);
    const messages = harness.messages();
    for (const expected of [
      messages.uninstallRemoved,
      ".yaawn/skills/yaawn-a",
      messages.uninstallKeptPlans,
      "npm uninstall @yaawn/workflow",
    ]) {
      expect(outcome.stdout).toContain(expected);
    }
  });

  it("removes nothing when the confirmation is declined", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run(["--uninstall"], { confirm: false });

    expect(outcome.code).toBe(EXIT_INTERRUPTED);
    expect(outcome.stdout).toContain(harness.messages().uninstallCancelled);
    await harness.expectExists(shippedEntries);
  });

  it("exits 130 and removes nothing when the confirmation is cancelled with Ctrl+C", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run(["--uninstall"], { confirm: CANCEL });

    expect(outcome.code).toBe(EXIT_INTERRUPTED);
    expect(outcome.stderr).toContain(harness.messages().uninstallCancelled);
    await harness.expectExists(shippedEntries);
  });

  it("exits 130 and changes nothing when the mode menu is cancelled with Ctrl+C", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], { mode: CANCEL });

    expect(outcome.code).toBe(EXIT_INTERRUPTED);
    await harness.expectExists([...shippedEntries, ...ownFiles]);
  });

  it("uninstalls when chosen in the mode menu", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], {
      mode: MODE_UNINSTALL,
      confirm: true,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved(shippedEntries);
    await harness.expectExists(ownFiles);
  });

  it("shows the unsure speech bubble when uninstall is chosen in the mode menu", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], {
      mode: MODE_UNINSTALL,
      confirm: true,
    });

    expect(outcome.stdout).toContain("Are you really sure?");
  });

  it("stops without a terminal and removes nothing", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run(["--uninstall"], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(harness.messages().uninstallNoTerminal);
    await harness.expectExists(shippedEntries);
  });

  it("stops without a terminal even on an empty project", async () => {
    const outcome = await harness.run(["--uninstall"], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(harness.messages().uninstallNoTerminal);
  });

  it("reports that there is nothing to remove", async () => {
    const outcome = await harness.run(["--uninstall"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.asked).toEqual([]);
    expect(outcome.stdout).toContain(harness.messages().nothingToRemove);
    expect(outcome.stdout).toContain("npm uninstall @yaawn/workflow");
    await harness.expectProjectEmpty();
  });

  it("fails closed without a package name and removes nothing", async () => {
    await harness.installWithOwnFiles();
    await writeFile(
      path.join(harness.packageRoot, "package.json"),
      JSON.stringify({ version: FIXTURE_VERSION }),
    );

    const outcome = await harness.run(["--uninstall"], { confirm: true });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain("name");
    await harness.expectExists(shippedEntries);
  });

  it.each([AGENT_COPILOT, AGENT_CLAUDE, AGENT_VIBE])(
    "removes the %s links and the settings file",
    async (agent) => {
      await harness.installWithOwnFiles();
      expect(
        (await harness.run(["--agent", agent], { mode: MODE_INSTALL })).code,
      ).toBe(EXIT_OK);

      const outcome = await harness.run(["--uninstall"], { confirm: true });

      expect(outcome.code).toBe(EXIT_OK);
      await harness.expectRemoved([
        ".github/skills",
        ".github/instructions",
        ".claude/rules",
        ".claude/skills",
        ".vibe",
        SETTINGS_PATH,
      ]);
      await harness.expectExists([...ownFiles, ...seededEntries]);
    },
  );

  it("removes the Vibe skills link and leaves a legacy config untouched", async () => {
    const legacy = 'model = "x"\nskill_paths = [".yaawn/skills"]\n';
    await harness.installWithOwnFiles();
    await harness.writeProjectFile(".vibe/config.toml", legacy);
    expect(
      (await harness.run(["--agent", "vibe"], { mode: MODE_INSTALL })).code,
    ).toBe(EXIT_OK);

    const outcome = await harness.run(["--uninstall"], { confirm: true });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved([
      ".github/skills",
      ".github/instructions",
      ".vibe/skills",
      SETTINGS_PATH,
    ]);
    await harness.expectExists(ownFiles);
    expect(await harness.readProjectFile(".vibe/config.toml")).toBe(legacy);
  });
});
