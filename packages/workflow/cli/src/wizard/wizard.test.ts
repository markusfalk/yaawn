import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  AGENT_VIBE,
  CHOICE_NO,
  CHOICE_YES,
  type Config,
  fill,
  KIND_SINGLE_SELECT,
  KIND_TEXT_LIST,
  loadConfig,
  PULL_REQUEST_SECTION_ID,
} from "../config/index.js";
import { planFileChanges, writeFileChanges } from "../sync/index.js";
import {
  buildWizard,
  type BuildOutput,
  type CheckboxChoice,
  type Option,
  type Prompts,
  readSeededFiles,
  runWizard,
  Section,
  type SelectChoice,
  Wizard,
} from "./index.js";

const packageConfigRoot = fileURLToPath(new URL("../../..", import.meta.url));

function pullRequestSection(selected?: string): Section {
  const section = new Section(
    {
      id: PULL_REQUEST_SECTION_ID,
      title: "Pull Request After Verification",
      description: "",
      kind: KIND_SINGLE_SELECT,
      targetFile: "",
      placeholder: "",
      options: [
        { value: CHOICE_YES, label: "Yes" },
        { value: CHOICE_NO, label: "No" },
      ],
      default: CHOICE_YES,
    },
    {
      options: [
        { value: CHOICE_YES, label: "Yes", selected: false },
        { value: CHOICE_NO, label: "No", selected: false },
      ],
    },
  );
  section.setSelected([selected]);
  return section;
}

function textListSection(id: string): Section {
  return new Section({
    id,
    title: id,
    description: "",
    kind: KIND_TEXT_LIST,
    targetFile: "",
    placeholder: "",
    options: [],
    default: "",
  });
}

describe("Wizard", () => {
  it("falls back to the given languages when empty", () => {
    expect(new Wizard([]).selectedLanguages(["ts"])).toEqual(["ts"]);
  });

  it("falls back to the given agent without an agent section", () => {
    expect(new Wizard([textListSection("a")]).selectedAgent(AGENT_CLAUDE)).toBe(AGENT_CLAUDE);
  });

  it.each([
    [true, true],
    [false, false],
  ])("falls back to %s without a pull-request section", (fallback, expected) => {
    expect(new Wizard([textListSection("a")]).selectedVerificationOpensPullRequest(fallback)).toBe(expected);
  });

  it.each([
    [CHOICE_YES, false, true],
    [CHOICE_NO, true, false],
    [undefined, false, false],
  ])("maps the pull-request choice %s to a boolean", (selected, fallback, expected) => {
    expect(new Wizard([pullRequestSection(selected)]).selectedVerificationOpensPullRequest(fallback)).toBe(expected);
  });
});

describe("buildWizard", () => {
  let config: Config;
  let packageRoot: string;
  let projectRoot: string;

  beforeEach(async () => {
    config = loadConfig(packageConfigRoot);
    packageRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-package-")));
    projectRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-project-")));
  });

  afterEach(async () => {
    await fs.rm(packageRoot, { recursive: true, force: true });
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  async function writeFile(root: string, relative: string, content: string): Promise<void> {
    const filePath = path.join(root, ...relative.split("/"));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
  }

  function build(languages: readonly Option[] = []): BuildOutput {
    const previousPullRequest = config.previousVerificationOpensPullRequest(projectRoot);
    return buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      languages,
      previousAgent: config.previousAgent(projectRoot),
      previousChoices: {
        [PULL_REQUEST_SECTION_ID]: previousPullRequest === undefined ? undefined : previousPullRequest ? CHOICE_YES : CHOICE_NO,
      },
    });
  }

  it("builds every section from the project and package files", async () => {
    await writeFile(projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n- [ ] Tests pass\n");
    await writeFile(packageRoot, "yaawn/yaawn-verification-commands.md", "# Commands\n");
    await writeFile(projectRoot, ".yaawn/yaawn-user-roles.md", "# User Roles\n- Account Owner\n");

    const { wizard, skipped } = build([{ value: "ts", label: "TypeScript", selected: true }]);

    expect(skipped).toEqual([]);
    expect(wizard.length).toBe(7);
    expect(wizard.sections[0]?.isSingleSelect()).toBe(true);
    expect(wizard.selectedAgent("")).toBe(AGENT_COPILOT);
    expect(wizard.sections[1]?.existing).toEqual(["Tests pass"]);
    expect(wizard.sections[3]?.id).toBe(PULL_REQUEST_SECTION_ID);
    expect(wizard.sections[3]?.isSingleSelect()).toBe(true);
    expect(wizard.sections[3]?.selectedValue()).toBe(CHOICE_YES);
    expect(wizard.sections[4]?.existing).toEqual(["Account Owner"]);
    expect(wizard.selectedLanguages([])).toEqual(["ts"]);
  });

  it("skips sections with missing files and the language section without options", async () => {
    await writeFile(projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n");

    const { wizard, skipped } = build();

    expect(wizard.length).toBe(4);
    expect(skipped.map((section) => section.fileName)).toEqual(["yaawn-verification-commands.md", "yaawn-user-roles.md"]);
    expect(wizard.multiselect()).toBeUndefined();
  });

  it("writes only the changes that add items", async () => {
    await writeFile(projectRoot, ".yaawn/yaawn-definition-of-done.md", "# DoD\n");
    await writeFile(packageRoot, "yaawn/yaawn-verification-commands.md", "# Commands\n");
    const { wizard } = build();
    wizard.sections[1]?.add("Docs updated");
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(await fs.readFile(path.join(projectRoot, ".yaawn", "yaawn-definition-of-done.md"), "utf8")).toBe(
      "# DoD\n- [ ] Docs updated\n",
    );
    await expect(fs.stat(path.join(projectRoot, ".yaawn", "yaawn-verification-commands.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(changes[1]?.added).toBe(0);
  });

  it.each([
    ["previous claude", '{"agent":"claude"}', AGENT_CLAUDE],
    ["previous vibe", '{"agent":"vibe"}', AGENT_VIBE],
    ["previous copilot", '{"agent":"copilot"}', AGENT_COPILOT],
    ["unknown agent", '{"agent":"vim"}', AGENT_COPILOT],
    ["unparsable", "{agent", AGENT_COPILOT],
  ])("preselects the agent for a %s setting", async (_name, settings, expected) => {
    await writeFile(projectRoot, ".yaawn/yaawn-settings.json", settings);

    expect(build().wizard.selectedAgent("")).toBe(expected);
  });

  it.each([
    ["previous yes", '{"verificationOpensPullRequest":true}', CHOICE_YES, true],
    ["previous no", '{"agent":"claude","verificationOpensPullRequest":false}', CHOICE_NO, false],
    ["missing key", '{"agent":"claude"}', CHOICE_YES, true],
    ["non-boolean value", '{"verificationOpensPullRequest":"no"}', CHOICE_YES, true],
    ["unparsable", "{verificationOpensPullRequest", CHOICE_YES, true],
  ])("preselects the pull-request choice for a %s setting", async (_name, settings, expectedValue, expected) => {
    await writeFile(projectRoot, ".yaawn/yaawn-settings.json", settings);

    const { wizard } = build();

    expect(wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue()).toBe(expectedValue);
    expect(wizard.selectedVerificationOpensPullRequest(!expected)).toBe(expected);
  });

  it("keeps the agent and the pull-request choice apart", async () => {
    await writeFile(projectRoot, ".yaawn/yaawn-settings.json", '{"agent":"vibe","verificationOpensPullRequest":false}');

    const { wizard } = build();
    wizard.selectAgent(AGENT_CLAUDE);

    expect(wizard.agentSection()?.id).not.toBe(PULL_REQUEST_SECTION_ID);
    expect(wizard.selectedAgent("")).toBe(AGENT_CLAUDE);
    expect(wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue()).toBe(CHOICE_NO);
  });

  it("keeps exactly one agent selected", () => {
    const { wizard } = build();

    wizard.selectAgent(AGENT_CLAUDE);
    wizard.selectAgent("vim");

    expect(wizard.agentSection()?.options.filter((option) => option.selected)).toHaveLength(1);
    expect(wizard.selectedAgent("")).toBe(AGENT_CLAUDE);
  });

  it("selects vibe as the agent", () => {
    const { wizard } = build();

    wizard.selectAgent(AGENT_VIBE);

    expect(wizard.selectedAgent("")).toBe(AGENT_VIBE);
  });
});

interface ScriptedAnswers {
  readonly agent?: string;
  readonly pullRequest?: string;
  readonly inputs?: readonly string[];
  readonly languages?: readonly string[];
}

/** Answers like the linear prompts: an input answer that fails validation is rejected and the next one is tried. */
class ScriptedPrompts implements Prompts {
  readonly rejections: string[] = [];
  private readonly inputs: string[];

  constructor(private readonly answers: ScriptedAnswers) {
    this.inputs = [...(answers.inputs ?? [])];
  }

  async select<Value>(config: { choices: readonly SelectChoice<Value>[]; default?: Value }): Promise<Value> {
    const answers = [this.answers.agent, this.answers.pullRequest];
    const choice = config.choices.find((candidate) => answers.includes(String(candidate.value)));
    return choice?.value ?? (config.default as Value);
  }

  async input(config: { validate?: (value: string) => boolean | string | Promise<boolean | string> }): Promise<string> {
    for (let answer = this.inputs.shift(); answer !== undefined; answer = this.inputs.shift()) {
      const verdict = (await config.validate?.(answer)) ?? true;
      if (verdict === true) {
        return answer;
      }
      this.rejections.push(String(verdict));
    }
    return "";
  }

  async checkbox<Value>(config: { choices: readonly CheckboxChoice<Value>[] }): Promise<Value[]> {
    const languages = this.answers.languages;
    return config.choices
      .filter((choice) => (languages === undefined ? choice.checked : languages.includes(String(choice.value))))
      .map((choice) => choice.value);
  }
}

function cancellingPrompts(): Prompts {
  const cancel = async (): Promise<never> => {
    throw Object.assign(new Error("cancelled"), { name: "ExitPromptError" });
  };
  return { select: cancel, input: cancel, checkbox: cancel };
}

function discardingOutput(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

describe("runWizard", () => {
  const config = loadConfig(packageConfigRoot);
  const fallback = { agent: AGENT_COPILOT, verificationOpensPullRequest: true, languages: [] } as const;

  function wizardWithAllSections(): Wizard {
    const seed = { content: "# List\n", path: "" };
    return buildWizard(config, {
      seededFiles: new Map([
        ["definitionOfDone", { fileName: "yaawn-definition-of-done.md", ...seed }],
        ["verificationCommands", { fileName: "yaawn-verification-commands.md", ...seed }],
        ["userRoles", { fileName: "yaawn-user-roles.md", ...seed }],
      ]),
      languages: [
        { value: "css", label: "CSS", selected: true },
        { value: "ts", label: "TypeScript", selected: false },
      ],
    }).wizard;
  }

  it("asks one prompt per section and returns the choices", async () => {
    const prompts = new ScriptedPrompts({
      agent: AGENT_CLAUDE,
      inputs: ["Docs updated", "", "npm test", "", "Account Owner", "", "Roadmap", "", ""],
      languages: ["ts"],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.agent).toBe(AGENT_CLAUDE);
    expect(result.verificationOpensPullRequest).toBe(true);
    expect(result.changes.map((change) => change.content)).toEqual([
      "# List\n- [ ] Docs updated\n",
      "# List\n- `npm test`\n",
      "# List\n- Account Owner\n",
    ]);
    expect(result.projectNames).toEqual(["Roadmap"]);
    expect(result.languages).toEqual(["ts"]);
  });

  it("returns false when the pull-request question is answered no", async () => {
    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: new ScriptedPrompts({ agent: AGENT_VIBE, pullRequest: CHOICE_NO }),
      context: { output: discardingOutput() },
    });

    expect(result.agent).toBe(AGENT_VIBE);
    expect(result.verificationOpensPullRequest).toBe(false);
  });

  it("rejects a duplicate item with the duplicate message", async () => {
    const prompts = new ScriptedPrompts({ inputs: ["Docs", "docs", ""] });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([fill(config.wizard.messages.duplicateItem, { item: "docs" })]);
    expect(result.changes[0]?.added).toBe(1);
  });

  it("passes a Ctrl+C cancellation on unchanged", async () => {
    const run = runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: cancellingPrompts(),
      context: { output: discardingOutput() },
    });

    await expect(run).rejects.toMatchObject({ name: "ExitPromptError" });
  });
});
