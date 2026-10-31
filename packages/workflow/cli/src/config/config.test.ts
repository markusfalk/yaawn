import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  AGENT_VIBE,
  agents,
  CHOICE_NO,
  CHOICE_YES,
  CONFIG_DIR,
  DOCUMENT_FIELD,
  INSTALL_TASKS_FILE,
  KIND_SINGLE_SELECT,
  loadConfig,
  LoadError,
  MAX_SETTINGS_SIZE,
  PROJECT_DIR,
  PULL_REQUEST_SECTION_ID,
  readAgentSetting,
  readProjectSettings,
  readVerificationOpensPullRequestSetting,
  SETTINGS_FILE,
  UnknownAgentError,
  ValidationError,
  WIZARD_FILE,
  writeAgentSetting,
  writeVerificationOpensPullRequestSetting,
} from "./index.js";

const packageRoot = fileURLToPath(new URL("../../..", import.meta.url));

type Json = Record<string, unknown>;

interface Fixture {
  readonly settings: Json;
  readonly wizard: Json;
  readonly tasks: Json;
}

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-config-")));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function readBundledJson(file: string): Promise<Json> {
  return JSON.parse(await fs.readFile(path.join(packageRoot, CONFIG_DIR, file), "utf8")) as Json;
}

async function loadFixture(): Promise<Fixture> {
  const [settings, wizard, tasks] = await Promise.all([
    readBundledJson(SETTINGS_FILE),
    readBundledJson(WIZARD_FILE),
    readBundledJson(INSTALL_TASKS_FILE),
  ]);
  return { settings, wizard, tasks };
}

async function writeFixture(fixture: Fixture): Promise<string> {
  const root = await makeTempDir();
  const dir = path.join(root, CONFIG_DIR);
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(dir, SETTINGS_FILE), JSON.stringify(fixture.settings)),
    fs.writeFile(path.join(dir, WIZARD_FILE), JSON.stringify(fixture.wizard)),
    fs.writeFile(path.join(dir, INSTALL_TASKS_FILE), JSON.stringify(fixture.tasks)),
  ]);
  return root;
}

function section(fixture: Fixture, index: number): Json {
  return (fixture.wizard["sections"] as Json[])[index] as Json;
}

function agentOption(fixture: Fixture, index: number): Json {
  return (section(fixture, 0)["options"] as Json[])[index] as Json;
}

/** Index of the pull-request section in the bundled wizard.json. */
const PULL_REQUEST_INDEX = 3;

function pullRequestOption(fixture: Fixture, index: number): Json {
  return (section(fixture, PULL_REQUEST_INDEX)["options"] as Json[])[index] as Json;
}

function syncTarget(fixture: Fixture, index: number): Json {
  return (fixture.tasks["syncTargets"] as Json[])[index] as Json;
}

function messages(fixture: Fixture): Json {
  return fixture.wizard["messages"] as Json;
}

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectValidationError(error: unknown, file: string, field: string): void {
  expect(error).toBeInstanceOf(ValidationError);
  const validation = error as ValidationError;
  expect(validation.file).toBe(file);
  if (field !== "") {
    expect(validation.field).toBe(field);
  }
}

describe("loadConfig", () => {
  it("loads the bundled package config", () => {
    const config = loadConfig(packageRoot);

    expect(config.wizard.sections.length).toBeGreaterThan(0);
    expect(config.tasks.syncTargets.length).toBeGreaterThan(0);
    expect(config.settings.languageRegExp).toBeInstanceOf(RegExp);
    const first = config.wizard.sections[0];
    expect(first?.kind).toBe(KIND_SINGLE_SELECT);
    expect(first?.default).toBe(AGENT_COPILOT);
    expect(first?.options).toHaveLength(agents().length);
    expect(config.settings.settingsFileName).toBe("yaawn-settings.json");
    expect(config.agentDefault()).toBe(AGENT_COPILOT);
    const pullRequest = config.wizard.sections[PULL_REQUEST_INDEX];
    expect(pullRequest?.id).toBe(PULL_REQUEST_SECTION_ID);
    expect(pullRequest?.kind).toBe(KIND_SINGLE_SELECT);
    expect(pullRequest?.options.map((option) => option.value)).toEqual([CHOICE_YES, CHOICE_NO]);
    expect(pullRequest?.default).toBe(CHOICE_YES);
    expect(config.verificationOpensPullRequestDefault()).toBe(true);
  });

  it("defaults the pull-request choice to the section default", async () => {
    const fixture = await loadFixture();
    section(fixture, PULL_REQUEST_INDEX)["default"] = CHOICE_NO;

    expect(loadConfig(await writeFixture(fixture)).verificationOpensPullRequestDefault()).toBe(false);
  });

  it("defaults the pull-request choice to yes without the section", async () => {
    const fixture = await loadFixture();
    (fixture.wizard["sections"] as Json[]).splice(PULL_REQUEST_INDEX, 1);

    expect(loadConfig(await writeFixture(fixture)).verificationOpensPullRequestDefault()).toBe(true);
  });

  it("loads a valid fixture and resolves its output files", async () => {
    const config = loadConfig(await writeFixture(await loadFixture()));

    expect(config.outputFile("definitionOfDone")?.displayPath()).toBe(".yaawn/yaawn-definition-of-done.md");
  });

  it.each<[string, (fixture: Fixture) => void, string, string]>([
    ["unknown settings key", (f) => (f.settings["extra"] = true), SETTINGS_FILE, "extra"],
    ["unknown section key", (f) => (section(f, 0)["extra"] = "x"), WIZARD_FILE, "sections[0].extra"],
    ["missing brandColor", (f) => delete f.settings["brandColor"], SETTINGS_FILE, "brandColor"],
    ["bad brandColor", (f) => (f.settings["brandColor"] = "blue"), SETTINGS_FILE, "brandColor"],
    ["missing outputFileNames", (f) => delete f.settings["outputFileNames"], SETTINGS_FILE, "outputFileNames"],
    ["pattern without group", (f) => (f.settings["languagePattern"] = "^yaawn-"), SETTINGS_FILE, "languagePattern"],
    ["pattern with two groups", (f) => (f.settings["languagePattern"] = "(a)(b)"), SETTINGS_FILE, "languagePattern"],
    ["wrong type", (f) => (f.settings["filePrefix"] = 3), SETTINGS_FILE, "filePrefix"],
    [
      "implication key not a tag",
      (f) => (f.settings["languageImplications"] = { "T S": ["js"] }),
      SETTINGS_FILE,
      "languageImplications.T S",
    ],
    [
      "implication empty key",
      (f) => (f.settings["languageImplications"] = { "": ["js"] }),
      SETTINGS_FILE,
      "languageImplications.",
    ],
    [
      "implication empty list",
      (f) => (f.settings["languageImplications"] = { ts: [] }),
      SETTINGS_FILE,
      "languageImplications.ts",
    ],
    [
      "implication empty tag",
      (f) => (f.settings["languageImplications"] = { ts: [""] }),
      SETTINGS_FILE,
      "languageImplications.ts",
    ],
    [
      "implication bad tag",
      (f) => (f.settings["languageImplications"] = { ts: ["../js"] }),
      SETTINGS_FILE,
      "languageImplications.ts",
    ],
    ["implication not strings", (f) => (f.settings["languageImplications"] = { ts: [1] }), SETTINGS_FILE, ""],
    ["missing sections", (f) => delete f.wizard["sections"], WIZARD_FILE, "sections"],
    ["bad kind", (f) => (section(f, 0)["kind"] = "dropdown"), WIZARD_FILE, "sections[0].kind"],
    ["missing title", (f) => delete section(f, 0)["title"], WIZARD_FILE, "sections[0].title"],
    ["duplicate id", (f) => (section(f, 1)["id"] = section(f, 0)["id"]), WIZARD_FILE, "sections[1].id"],
    ["unknown targetFile", (f) => (section(f, 1)["targetFile"] = "nope"), WIZARD_FILE, "sections[1].targetFile"],
    ["missing settingsFileName", (f) => delete f.settings["settingsFileName"], SETTINGS_FILE, "settingsFileName"],
    ["settingsFileName path", (f) => (f.settings["settingsFileName"] = "../x.json"), SETTINGS_FILE, "settingsFileName"],
    [
      "unknown agent option",
      (f) => (agentOption(f, 0)["value"] = "rm -rf"),
      WIZARD_FILE,
      "sections[0].options[0].value",
    ],
    [
      "unknown agent option key",
      (f) => (agentOption(f, 0)["extra"] = "x"),
      WIZARD_FILE,
      "sections[0].options[0].extra",
    ],
    [
      "duplicate agent option",
      (f) => (agentOption(f, 1)["value"] = AGENT_COPILOT),
      WIZARD_FILE,
      "sections[0].options[1].value",
    ],
    ["empty agent label", (f) => (agentOption(f, 1)["label"] = ""), WIZARD_FILE, "sections[0].options[1].label"],
    ["no agent options", (f) => (section(f, 0)["options"] = []), WIZARD_FILE, "sections[0].options"],
    ["default not an option", (f) => (section(f, 0)["default"] = "vim"), WIZARD_FILE, "sections[0].default"],
    [
      "single-select with targetFile",
      (f) => (section(f, 0)["targetFile"] = "definitionOfDone"),
      WIZARD_FILE,
      "sections[0].targetFile",
    ],
    [
      "options on text list",
      (f) => (section(f, 1)["options"] = section(f, 0)["options"]),
      WIZARD_FILE,
      "sections[1].options",
    ],
    [
      "pull-request option not yes or no",
      (f) => (pullRequestOption(f, 0)["value"] = "maybe"),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[0].value`,
    ],
    [
      "agent option in the pull-request section",
      (f) => (pullRequestOption(f, 1)["value"] = AGENT_COPILOT),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[1].value`,
    ],
    [
      "duplicate pull-request option",
      (f) => (pullRequestOption(f, 1)["value"] = CHOICE_YES),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[1].value`,
    ],
    [
      "pull-request default not an option",
      (f) => (section(f, PULL_REQUEST_INDEX)["default"] = "true"),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].default`,
    ],
    [
      "yes or no in the agent section",
      (f) => (agentOption(f, 0)["value"] = CHOICE_YES),
      WIZARD_FILE,
      "sections[0].options[0].value",
    ],
    [
      "empty option of another single-select",
      (f) =>
        Object.assign(section(f, 1), {
          id: "other-choice",
          kind: KIND_SINGLE_SELECT,
          targetFile: "",
          options: [{ value: "", label: "Empty" }],
          default: "",
        }),
      WIZARD_FILE,
      "sections[1].options[0].value",
    ],
    ["missing invalidAgent message", (f) => delete messages(f)["invalidAgent"], WIZARD_FILE, "messages.invalidAgent"],
    ["missing message", (f) => delete messages(f)["help"], WIZARD_FILE, "messages.help"],
    [
      "empty uninstall message",
      (f) => (messages(f)["uninstallNpmHint"] = ""),
      WIZARD_FILE,
      "messages.uninstallNpmHint",
    ],
    ["empty syncTargets", (f) => (f.tasks["syncTargets"] = []), INSTALL_TASKS_FILE, "syncTargets"],
    ["missing source", (f) => delete syncTarget(f, 0)["source"], INSTALL_TASKS_FILE, "syncTargets[0].source"],
    ["escaping target", (f) => (syncTarget(f, 0)["target"] = "../outside"), INSTALL_TASKS_FILE, "syncTargets[0].target"],
    ["absolute source", (f) => (syncTarget(f, 0)["source"] = "/etc"), INSTALL_TASKS_FILE, "syncTargets[0].source"],
    [
      "removeFirst without prefix",
      (f) => (syncTarget(f, 0)["removeFirst"] = ["skills/*"]),
      INSTALL_TASKS_FILE,
      "syncTargets[0].removeFirst[0]",
    ],
    [
      "removeFirst escaping",
      (f) => (syncTarget(f, 0)["removeFirst"] = ["../yaawn-*"]),
      INSTALL_TASKS_FILE,
      "syncTargets[0].removeFirst[0]",
    ],
    [
      "removeFirst absolute",
      (f) => (syncTarget(f, 0)["removeFirst"] = ["/skills/yaawn-*"]),
      INSTALL_TASKS_FILE,
      "syncTargets[0].removeFirst[0]",
    ],
    ["seedOnly not strings", (f) => (syncTarget(f, 1)["seedOnly"] = [1]), INSTALL_TASKS_FILE, ""],
    [
      "seedOnly path",
      (f) => (syncTarget(f, 0)["seedOnly"] = ["a/b.md"]),
      INSTALL_TASKS_FILE,
      "syncTargets[0].seedOnly[0]",
    ],
    [
      "rename escaping",
      (f) => (syncTarget(f, 1)["renames"] = { gitignore: "../.gitignore" }),
      INSTALL_TASKS_FILE,
      "syncTargets[1].renames.gitignore",
    ],
    [
      "rename empty",
      (f) => (syncTarget(f, 1)["renames"] = { gitignore: "" }),
      INSTALL_TASKS_FILE,
      "syncTargets[1].renames.gitignore",
    ],
    [
      "rename source path",
      (f) => (syncTarget(f, 1)["renames"] = { "a/gitignore": ".gitignore" }),
      INSTALL_TASKS_FILE,
      "syncTargets[1].renames.a/gitignore",
    ],
    [
      "languageInstructions escaping",
      (f) => (syncTarget(f, 0)["languageInstructions"] = "../x"),
      INSTALL_TASKS_FILE,
      "syncTargets[0].languageInstructions",
    ],
    [
      "output file not seeded",
      (f) => (syncTarget(f, 1)["seedOnly"] = []),
      SETTINGS_FILE,
      "outputFileNames.definitionOfDone",
    ],
  ])("rejects an invalid config: %s", async (_name, mutate, file, field) => {
    const fixture = await loadFixture();
    mutate(fixture);
    const root = await writeFixture(fixture);

    expectValidationError(
      captureError(() => loadConfig(root)),
      file,
      field,
    );
  });

  it("rejects trailing data after the JSON document", async () => {
    const root = await writeFixture(await loadFixture());
    await fs.appendFile(path.join(root, CONFIG_DIR, SETTINGS_FILE), "{}");

    expectValidationError(
      captureError(() => loadConfig(root)),
      SETTINGS_FILE,
      DOCUMENT_FIELD,
    );
  });

  it("reports a missing file as a load error naming the file", async () => {
    const root = await writeFixture(await loadFixture());
    await fs.rm(path.join(root, CONFIG_DIR, WIZARD_FILE));

    const error = captureError(() => loadConfig(root));

    expect(error).toBeInstanceOf(LoadError);
    expect((error as LoadError).file).toBe(WIZARD_FILE);
  });
});

describe("Config agent setting", () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(path.join(project, PROJECT_DIR, "yaawn-settings.json"), "utf8");
  }

  it("round-trips the saved agent", async () => {
    const config = loadConfig(packageRoot);

    expect(config.previousAgent(project)).toBeUndefined();
    expect(config.resolveAgent(project)).toBe(AGENT_COPILOT);

    config.saveAgent(project, AGENT_CLAUDE);

    expect(await readSettingsFile()).toBe('{"agent":"claude"}\n');
    expect(config.previousAgent(project)).toBe(AGENT_CLAUDE);
    expect(config.resolveAgent(project, AGENT_COPILOT)).toBe(AGENT_COPILOT);
  });

  it("round-trips vibe as the saved agent", async () => {
    const config = loadConfig(packageRoot);

    config.saveAgent(project, AGENT_VIBE);

    expect(await readSettingsFile()).toBe('{"agent":"vibe"}\n');
    expect(config.previousAgent(project)).toBe(AGENT_VIBE);
    expect(config.resolveAgent(project)).toBe(AGENT_VIBE);
  });

  it("rejects an unknown agent without writing", async () => {
    const config = loadConfig(packageRoot);

    expect(() => config.saveAgent(project, "vim")).toThrow(UnknownAgentError);
    await expect(fs.stat(path.join(project, PROJECT_DIR))).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("readAgentSetting", () => {
  it.each([
    ["unparsable", "{agent: claude"],
    ["unknown agent", '{"agent":"vim"}'],
    ["wrong type", '{"agent":1}'],
    ["empty object", "{}"],
    ["oversized", `{"agent":"claude","pad":"${"x".repeat(MAX_SETTINGS_SIZE)}"}`],
  ])("fails safe on a %s file", async (_name, content) => {
    const filePath = path.join(await makeTempDir(), "yaawn-settings.json");
    await fs.writeFile(filePath, content);

    expect(readAgentSetting(filePath)).toBeUndefined();
  });
});

describe("Config pull request setting", () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  function settingsPath(): string {
    return path.join(project, PROJECT_DIR, "yaawn-settings.json");
  }

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(settingsPath(), "utf8");
  }

  it.each([true, false])("round-trips %s as the saved choice", async (enabled) => {
    const config = loadConfig(packageRoot);

    expect(config.previousVerificationOpensPullRequest(project)).toBeUndefined();

    config.saveVerificationOpensPullRequest(project, enabled);

    expect(await readSettingsFile()).toBe(`{"verificationOpensPullRequest":${enabled}}\n`);
    expect(config.previousVerificationOpensPullRequest(project)).toBe(enabled);
  });

  it("keeps the saved agent when the pull-request choice is written", async () => {
    const config = loadConfig(packageRoot);
    config.saveAgent(project, AGENT_CLAUDE);

    config.saveVerificationOpensPullRequest(project, false);

    expect(await readSettingsFile()).toBe('{"agent":"claude","verificationOpensPullRequest":false}\n');
    expect(config.previousAgent(project)).toBe(AGENT_CLAUDE);
    expect(config.previousVerificationOpensPullRequest(project)).toBe(false);
  });

  it("keeps the pull-request choice when the agent is written", async () => {
    const config = loadConfig(packageRoot);
    config.saveVerificationOpensPullRequest(project, false);

    config.saveAgent(project, AGENT_VIBE);

    expect(await readSettingsFile()).toBe('{"agent":"vibe","verificationOpensPullRequest":false}\n');
    expect(config.previousVerificationOpensPullRequest(project)).toBe(false);
  });

  it("drops unknown keys and invalid values on the next write", async () => {
    const config = loadConfig(packageRoot);
    await fs.mkdir(path.join(project, PROJECT_DIR), { recursive: true });
    await fs.writeFile(settingsPath(), '{"agent":"vim","verificationOpensPullRequest":"yes","extra":1}');

    config.saveVerificationOpensPullRequest(project, true);

    expect(await readSettingsFile()).toBe('{"verificationOpensPullRequest":true}\n');
  });

  it("leaves no temp file behind", async () => {
    const config = loadConfig(packageRoot);

    config.saveAgent(project, AGENT_COPILOT);
    config.saveVerificationOpensPullRequest(project, true);

    expect(await fs.readdir(path.join(project, PROJECT_DIR))).toEqual(["yaawn-settings.json"]);
  });

  it("rejects a non-boolean choice without writing", async () => {
    const filePath = settingsPath();

    expect(() => writeVerificationOpensPullRequestSetting(filePath, "true" as unknown as boolean)).toThrow(TypeError);
    await expect(fs.stat(path.join(project, PROJECT_DIR))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("writes both keys in a stable order", async () => {
    const filePath = settingsPath();

    writeVerificationOpensPullRequestSetting(filePath, true);
    writeAgentSetting(filePath, AGENT_CLAUDE);

    expect(await readSettingsFile()).toBe('{"agent":"claude","verificationOpensPullRequest":true}\n');
  });
});

describe("readVerificationOpensPullRequestSetting", () => {
  it.each([
    ["missing key", '{"agent":"claude"}'],
    ["unparsable", "{verificationOpensPullRequest: true"],
    ["string value", '{"verificationOpensPullRequest":"true"}'],
    ["number value", '{"verificationOpensPullRequest":1}'],
    ["null value", '{"verificationOpensPullRequest":null}'],
    ["array document", "[true]"],
    ["inherited key", '{"__proto__":{"verificationOpensPullRequest":true}}'],
    ["oversized", `{"verificationOpensPullRequest":true,"pad":"${"x".repeat(MAX_SETTINGS_SIZE)}"}`],
  ])("fails safe on a %s file", async (_name, content) => {
    const filePath = path.join(await makeTempDir(), "yaawn-settings.json");
    await fs.writeFile(filePath, content);

    expect(readVerificationOpensPullRequestSetting(filePath)).toBeUndefined();
  });

  it("fails safe on a missing file", async () => {
    expect(readVerificationOpensPullRequestSetting(path.join(await makeTempDir(), "missing.json"))).toBeUndefined();
  });

  it("fails safe on a directory", async () => {
    expect(readVerificationOpensPullRequestSetting(await makeTempDir())).toBeUndefined();
  });

  it.each([true, false])("reads a plain %s", async (enabled) => {
    const filePath = path.join(await makeTempDir(), "yaawn-settings.json");
    await fs.writeFile(filePath, JSON.stringify({ agent: "claude", verificationOpensPullRequest: enabled }));

    expect(readProjectSettings(filePath)).toEqual({ agent: AGENT_CLAUDE, verificationOpensPullRequest: enabled });
  });
});
