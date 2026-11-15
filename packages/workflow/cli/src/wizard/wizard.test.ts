import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_COPILOT,
  AGENT_VIBE,
  CHOICE_NO,
  CHOICE_YES,
  type Config,
  fill,
  isAgent,
  KIND_SINGLE_SELECT,
  KIND_TEXT_LIST,
  loadConfig,
  MODEL_STAGES,
  type EffortDefaults,
  type ModelDefaults,
  PathEscapeError,
  PULL_REQUEST_SECTION_ID,
} from "../config/index.js";
import {
  FileChangeConflictError,
  planFileChanges,
  writeFileChanges,
} from "../sync/index.js";
import {
  type BuildInput,
  type BuildOutput,
  buildWizard,
  type CheckboxChoice,
  DuplicateItemError,
  type Option,
  type Prompts,
  readRoleDirs,
  readSeededFiles,
  runWizard,
  Section,
  type SectionEffort,
  type SectionModels,
  type SelectChoice,
  Wizard,
} from "./index.js";

const packageConfigRoot = fileURLToPath(new URL("../../..", import.meta.url));

/** The default models the agent payload ships, read straight from the package. */
const bundledModelDefaults = JSON.parse(
  readFileSync(
    path.join(packageConfigRoot, "agents", "lib", "yaawn-model-defaults.json"),
    "utf8",
  ),
) as ModelDefaults;

/** The default thinking efforts the agent payload ships, read straight from the package. */
const bundledEffortDefaults = JSON.parse(
  readFileSync(
    path.join(packageConfigRoot, "agents", "lib", "yaawn-effort-defaults.json"),
    "utf8",
  ),
) as EffortDefaults;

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

function rolesSection(wizard: Wizard): Section {
  const section = wizard.sections.find((candidate) => candidate.isRolesList());
  if (section === undefined) {
    throw new Error("the wizard has no roles-list section");
  }
  return section;
}

describe("Wizard", () => {
  it("falls back to the given languages when empty", () => {
    expect(new Wizard([]).selectedLanguages(["ts"])).toEqual(["ts"]);
  });

  it("falls back to the given agent without an agent section", () => {
    expect(new Wizard([textListSection("a")]).selectedAgent(AGENT_CLAUDE)).toBe(
      AGENT_CLAUDE,
    );
  });

  it("falls back to the given repo agents without an agents section", () => {
    expect(
      new Wizard([textListSection("a")]).selectedRepoAgents([AGENT_VIBE]),
    ).toEqual([AGENT_VIBE]);
  });

  it("links the overnight agent even when it is not among the repo agents", () => {
    const result = new Wizard([]).result({
      agent: AGENT_CLAUDE,
      repoAgents: [AGENT_COPILOT],
      verificationOpensPullRequest: true,
      languages: [],
    });

    expect(result.repoAgents).toEqual([AGENT_COPILOT, AGENT_CLAUDE]);
  });

  it.each([
    [true, true],
    [false, false],
  ])(
    "falls back to %s without a pull-request section",
    (fallback, expected) => {
      expect(
        new Wizard([textListSection("a")]).selectedVerificationOpensPullRequest(
          fallback,
        ),
      ).toBe(expected);
    },
  );

  it.each([
    [CHOICE_YES, false, true],
    [CHOICE_NO, true, false],
    [undefined, false, false],
  ])(
    "maps the pull-request choice %s to a boolean",
    (selected, fallback, expected) => {
      expect(
        new Wizard([
          pullRequestSection(selected),
        ]).selectedVerificationOpensPullRequest(fallback),
      ).toBe(expected);
    },
  );
});

describe("buildWizard", () => {
  let config: Config;
  let packageRoot: string;
  let projectRoot: string;

  beforeEach(async () => {
    config = loadConfig(packageConfigRoot);
    packageRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-package-")),
    );
    projectRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-project-")),
    );
  });

  afterEach(async () => {
    await fs.rm(packageRoot, { recursive: true, force: true });
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  async function writeFile(
    root: string,
    relative: string,
    content: string,
  ): Promise<void> {
    const filePath = path.join(root, ...relative.split("/"));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
  }

  function projectPath(relative: string): string {
    return path.join(projectRoot, ...relative.split("/"));
  }

  async function expectMissing(relative: string): Promise<void> {
    await expect(fs.lstat(projectPath(relative))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }

  function build(
    languages: readonly Option[] = [],
    agents: Partial<BuildInput> = {},
  ): BuildOutput {
    const previousPullRequest =
      config.previousVerificationOpensPullRequest(projectRoot);
    return buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      roleDirs: readRoleDirs(config, projectRoot),
      languages,
      previousAgent: config.previousAgent(projectRoot),
      previousChoices: {
        [PULL_REQUEST_SECTION_ID]:
          previousPullRequest === undefined
            ? undefined
            : previousPullRequest
              ? CHOICE_YES
              : CHOICE_NO,
      },
      ...agents,
    });
  }

  it("builds every section from the project and package files", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-definition-of-done.md",
      "# DoD\n- [ ] Tests pass\n",
    );
    await writeFile(
      packageRoot,
      "yaawn/yaawn-verification-commands.md",
      "# Commands\n",
    );
    await writeFile(
      projectRoot,
      ".yaawn/roles/Account-Owner.role.md",
      "# Account Owner\n",
    );
    await writeFile(projectRoot, ".yaawn/roles/notes.md", "not a role\n");

    const { wizard, skipped } = build([
      { value: "ts", label: "TypeScript", selected: true },
    ]);

    expect(skipped).toEqual([]);
    expect(wizard.length).toBe(8);
    expect(wizard.sections[0]?.isAgentsMultiselect()).toBe(true);
    expect(wizard.selectedRepoAgents([])).toEqual([AGENT_COPILOT]);
    expect(wizard.sections[1]?.isSingleSelect()).toBe(true);
    expect(wizard.selectedAgent("")).toBe(AGENT_COPILOT);
    expect(wizard.sections[2]?.existing).toEqual(["Tests pass"]);
    expect(wizard.sections[4]?.id).toBe(PULL_REQUEST_SECTION_ID);
    expect(wizard.sections[4]?.isSingleSelect()).toBe(true);
    expect(wizard.sections[4]?.selectedValue()).toBe(CHOICE_YES);
    expect(wizard.sections[5]?.isRolesList()).toBe(true);
    expect(wizard.sections[5]?.existing).toEqual(["account-owner.role.md"]);
    expect(wizard.sections[5]?.dir.name).toBe("roles");
    expect(wizard.sections[5]?.dir.path).toBe(projectPath(".yaawn/roles"));
    expect(wizard.selectedLanguages([])).toEqual(["ts"]);
  });

  it("skips sections with missing files and the language section without options", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-definition-of-done.md",
      "# DoD\n",
    );

    const { wizard, skipped } = build();

    expect(wizard.length).toBe(6);
    expect(skipped.map((section) => section.fileName)).toEqual([
      "yaawn-verification-commands.md",
    ]);
    expect(wizard.multiselect()).toBeUndefined();
    expect(rolesSection(wizard).existing).toEqual([]);
    await expectMissing(".yaawn/roles");
  });

  it("skips the roles section without a role directory", () => {
    const { wizard, skipped } = buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      languages: [],
    });

    expect(wizard.sections.some((section) => section.isRolesList())).toBe(
      false,
    );
    expect(skipped).toContainEqual({
      id: "user-roles",
      fileName: "roles",
      path: "",
    });
  });

  it("finds no roles when a file stands in place of the roles directory", async () => {
    await writeFile(projectRoot, ".yaawn/roles", "not a directory");

    expect(rolesSection(build().wizard).existing).toEqual([]);
    expect(await fs.readFile(projectPath(".yaawn/roles"), "utf8")).toBe(
      "not a directory",
    );
  });

  it("rejects a roles directory symlinked outside the project", async () => {
    const outside = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-outside-")),
    );
    try {
      await fs.mkdir(projectPath(".yaawn"), { recursive: true });
      await fs.symlink(outside, projectPath(".yaawn/roles"));

      expect(() => readRoleDirs(config, projectRoot)).toThrow(PathEscapeError);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it("rejects a role whose file already exists", async () => {
    await writeFile(projectRoot, ".yaawn/roles/product-owner.role.md", "mine");
    const section = rolesSection(build().wizard);

    expect(section.checkRoleName("Product Owner")).toEqual({
      status: "duplicate",
      fileName: "product-owner.role.md",
    });
    expect(() =>
      section.addRole({
        name: "Product Owner",
        description: "Owns the backlog",
        goals: "",
      }),
    ).toThrow(DuplicateItemError);
  });

  it("writes one file per role into a new roles directory", async () => {
    const { wizard } = build();
    const section = rolesSection(wizard);
    section.addRole({
      name: "Product Owner - Lead",
      description: "Owns - the backlog",
      goals: "ship - fast",
    });
    section.addRole({
      name: "Developer",
      description: "Writes code",
      goals: "",
    });
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(changes).toEqual([
      {
        fileName: "roles/product-owner-lead.role.md",
        path: projectPath(".yaawn/roles/product-owner-lead.role.md"),
        content:
          "# Product Owner - Lead\n\nOwns - the backlog\n\n## Goals\n\nship - fast\n",
        added: 1,
        createOnly: true,
      },
      {
        fileName: "roles/developer.role.md",
        path: projectPath(".yaawn/roles/developer.role.md"),
        content: "# Developer\n\nWrites code\n\n## Goals\n",
        added: 1,
        createOnly: true,
      },
    ]);
    expect((await fs.readdir(projectPath(".yaawn/roles"))).sort()).toEqual([
      "developer.role.md",
      "product-owner-lead.role.md",
    ]);
    expect(
      await fs.readFile(
        projectPath(".yaawn/roles/product-owner-lead.role.md"),
        "utf8",
      ),
    ).toBe(changes[0]?.content);
  });

  it("writes no role file and no roles directory without roles", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-definition-of-done.md",
      "# DoD\n",
    );
    const { wizard } = build();
    wizard.sections[2]?.add("Docs updated");
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(changes.map((change) => change.fileName)).toEqual([
      "yaawn-definition-of-done.md",
    ]);
    await expectMissing(".yaawn/roles");
  });

  it("refuses to overwrite a role file created after the wizard was built", async () => {
    const { wizard } = build();
    rolesSection(wizard).addRole({
      name: "Developer",
      description: "Writes code",
      goals: "",
    });
    await writeFile(projectRoot, ".yaawn/roles/developer.role.md", "mine");

    expect(() => planFileChanges(projectRoot, wizard.changes())).toThrow(
      FileChangeConflictError,
    );
    expect(
      await fs.readFile(projectPath(".yaawn/roles/developer.role.md"), "utf8"),
    ).toBe("mine");
  });

  it("writes only the changes that add items", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-definition-of-done.md",
      "# DoD\n",
    );
    await writeFile(
      packageRoot,
      "yaawn/yaawn-verification-commands.md",
      "# Commands\n",
    );
    const { wizard } = build();
    wizard.sections[2]?.add("Docs updated");
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(
      await fs.readFile(
        path.join(projectRoot, ".yaawn", "yaawn-definition-of-done.md"),
        "utf8",
      ),
    ).toBe("# DoD\n- [ ] Docs updated\n");
    await expect(
      fs.stat(
        path.join(projectRoot, ".yaawn", "yaawn-verification-commands.md"),
      ),
    ).rejects.toMatchObject({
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
  ])(
    "preselects the agent for a %s setting",
    async (_name, settings, expected) => {
      await writeFile(projectRoot, ".yaawn/yaawn-settings.json", settings);

      expect(build().wizard.selectedAgent("")).toBe(expected);
    },
  );

  it("preselects the requested agent, else a linked one, else the saved one", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agent":"vibe"}',
    );

    expect(
      build([], { linkedAgents: [AGENT_CLAUDE] }).wizard.selectedAgent(""),
    ).toBe(AGENT_CLAUDE);
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE],
        requestedAgent: AGENT_COPILOT,
      }).wizard.selectedAgent(""),
    ).toBe(AGENT_COPILOT);
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE, AGENT_VIBE],
      }).wizard.selectedAgent(""),
    ).toBe(AGENT_VIBE);
    expect(build([], { linkedAgents: [] }).wizard.selectedAgent("")).toBe(
      AGENT_VIBE,
    );
  });

  it("checks the requested agent alone, else the linked ones, else the saved one, else the default", async () => {
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE, AGENT_VIBE],
      }).wizard.selectedRepoAgents([]),
    ).toEqual([AGENT_CLAUDE, AGENT_VIBE]);
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE, AGENT_VIBE],
        requestedAgent: AGENT_COPILOT,
      }).wizard.selectedRepoAgents([]),
    ).toEqual([AGENT_COPILOT]);
    expect(build().wizard.selectedRepoAgents([])).toEqual([AGENT_COPILOT]);

    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agent":"vibe"}',
    );

    expect(build().wizard.selectedRepoAgents([])).toEqual([AGENT_VIBE]);
  });

  it("offers OpenAI Codex in the agents and the overnight agent section, keeping copilot the default", () => {
    const expected = [
      { value: AGENT_COPILOT, label: "GitHub Copilot" },
      { value: AGENT_CLAUDE, label: "Claude Code" },
      { value: AGENT_VIBE, label: "Mistral Vibe" },
      { value: AGENT_CODEX, label: "OpenAI Codex" },
    ];
    const valuesAndLabels = (section: Section | undefined) =>
      section?.options.map(({ value, label }) => ({ value, label }));

    const { wizard } = build();

    expect(wizard.sections[0]?.isAgentsMultiselect()).toBe(true);
    expect(valuesAndLabels(wizard.sections[0])).toEqual(expected);
    expect(valuesAndLabels(wizard.agentSection())).toEqual(expected);
    expect(wizard.selectedRepoAgents([])).toEqual([AGENT_COPILOT]);
    expect(wizard.selectedAgent("")).toBe(AGENT_COPILOT);
  });

  it("narrows the agent section to the checked agents", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agent":"vibe"}',
    );
    const { wizard } = build([], {
      linkedAgents: [AGENT_COPILOT, AGENT_CLAUDE],
    });
    const agentSection = wizard.agentSection();
    if (agentSection === undefined) {
      throw new Error("the wizard has no agent section");
    }

    wizard.narrow(agentSection);

    expect(agentSection.options.map((option) => option.value)).toEqual([
      AGENT_COPILOT,
      AGENT_CLAUDE,
    ]);
    expect(wizard.selectedAgent("")).toBe(AGENT_COPILOT);
  });

  it.each([
    ["previous yes", '{"verificationOpensPullRequest":true}', CHOICE_YES, true],
    [
      "previous no",
      '{"agent":"claude","verificationOpensPullRequest":false}',
      CHOICE_NO,
      false,
    ],
    ["missing key", '{"agent":"claude"}', CHOICE_YES, true],
    [
      "non-boolean value",
      '{"verificationOpensPullRequest":"no"}',
      CHOICE_YES,
      true,
    ],
    ["unparsable", "{verificationOpensPullRequest", CHOICE_YES, true],
  ])(
    "preselects the pull-request choice for a %s setting",
    async (_name, settings, expectedValue, expected) => {
      await writeFile(projectRoot, ".yaawn/yaawn-settings.json", settings);

      const { wizard } = build();

      expect(
        wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue(),
      ).toBe(expectedValue);
      expect(wizard.selectedVerificationOpensPullRequest(!expected)).toBe(
        expected,
      );
    },
  );

  it("keeps the agent and the pull-request choice apart", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agent":"vibe","verificationOpensPullRequest":false}',
    );

    const { wizard } = build();
    wizard.selectAgent(AGENT_CLAUDE);

    expect(wizard.agentSection()?.id).not.toBe(PULL_REQUEST_SECTION_ID);
    expect(wizard.selectedAgent("")).toBe(AGENT_CLAUDE);
    expect(wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue()).toBe(
      CHOICE_NO,
    );
  });

  it("builds the models section after the agent section with the saved models as current", () => {
    const { wizard } = build([], {
      models: {
        defaults: bundledModelDefaults,
        previous: { review: "saved-review" },
        agent: AGENT_CLAUDE,
      },
    });

    const models = wizard.sections[2];
    expect(models?.isModelsList()).toBe(true);
    expect(models?.currentModel("review")).toBe("saved-review");
    expect(models?.currentModel("implement")).toBe(
      bundledModelDefaults.claude.implement,
    );
  });

  it("builds the effort section after the models section with the saved efforts as current", () => {
    const { wizard } = build([], {
      models: { defaults: bundledModelDefaults, agent: AGENT_CLAUDE },
      effort: {
        defaults: bundledEffortDefaults,
        previous: { review: { default: "low" } },
        agent: AGENT_CLAUDE,
      },
    });

    const effort = wizard.sections[3];
    expect(effort?.isEffortList()).toBe(true);
    expect(effort?.currentEffort("review")).toBe("low");
    expect(effort?.currentEffort("implement")).toBe(
      bundledEffortDefaults.claude.implement,
    );
  });

  it("keeps exactly one agent selected", () => {
    const { wizard } = build();

    wizard.selectAgent(AGENT_CLAUDE);
    wizard.selectAgent("vim");

    expect(
      wizard.agentSection()?.options.filter((option) => option.selected),
    ).toHaveLength(1);
    expect(wizard.selectedAgent("")).toBe(AGENT_CLAUDE);
  });
});

interface ScriptedAnswers {
  readonly agent?: string;
  readonly repoAgents?: readonly string[];
  readonly pullRequest?: string;
  readonly inputs?: readonly string[];
  readonly languages?: readonly string[];
}

/** Answers like the linear prompts: an input answer that fails validation is rejected and the next one is tried. */
class ScriptedPrompts implements Prompts {
  readonly rejections: string[] = [];
  readonly selects: string[][] = [];
  readonly inputPrompts: { message: string; default?: string | undefined }[] =
    [];
  private readonly inputs: string[];

  constructor(private readonly answers: ScriptedAnswers) {
    this.inputs = [...(answers.inputs ?? [])];
  }

  async select<Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }): Promise<Value> {
    this.selects.push(config.choices.map((choice) => String(choice.value)));
    const answers = [this.answers.agent, this.answers.pullRequest];
    const choice = config.choices.find((candidate) =>
      answers.includes(String(candidate.value)),
    );
    return choice?.value ?? (config.default as Value);
  }

  async input(config: {
    message: string;
    default?: string;
    validate?: (value: string) => boolean | string | Promise<boolean | string>;
  }): Promise<string> {
    this.inputPrompts.push({ message: config.message, default: config.default });
    for (
      let answer = this.inputs.shift();
      answer !== undefined;
      answer = this.inputs.shift()
    ) {
      const verdict = (await config.validate?.(answer)) ?? true;
      if (verdict === true) {
        return answer;
      }
      this.rejections.push(String(verdict));
    }
    return "";
  }

  async checkbox<Value>(config: {
    choices: readonly CheckboxChoice<Value>[];
  }): Promise<Value[]> {
    const answer = config.choices.every((choice) => isAgent(choice.value))
      ? this.answers.repoAgents
      : this.answers.languages;
    return config.choices
      .filter((choice) =>
        answer === undefined
          ? choice.checked
          : answer.includes(String(choice.value)),
      )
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
  const fallback = {
    agent: AGENT_COPILOT,
    repoAgents: [AGENT_COPILOT],
    verificationOpensPullRequest: true,
    languages: [],
  } as const;
  let projectRoot: string;

  beforeEach(async () => {
    projectRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-wizard-run-")),
    );
  });

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  function wizardWithAllSections(
    models?: SectionModels,
    effort?: SectionEffort,
  ): Wizard {
    const seed = { content: "# List\n", path: "" };
    return buildWizard(config, {
      models,
      effort,
      seededFiles: new Map([
        [
          "definitionOfDone",
          { fileName: "yaawn-definition-of-done.md", ...seed },
        ],
        [
          "verificationCommands",
          { fileName: "yaawn-verification-commands.md", ...seed },
        ],
      ]),
      roleDirs: readRoleDirs(config, projectRoot),
      languages: [
        { value: "css", label: "CSS", selected: true },
        { value: "ts", label: "TypeScript", selected: false },
      ],
    }).wizard;
  }

  it("asks one prompt per section and returns the choices", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT, AGENT_CLAUDE],
      agent: AGENT_CLAUDE,
      inputs: [
        "Docs updated",
        "",
        "npm test",
        "",
        "Product Owner - Lead",
        "Owns - the backlog",
        "ship - fast",
        "",
        "Roadmap",
        "",
      ],
      languages: ["ts"],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.agent).toBe(AGENT_CLAUDE);
    expect(result.repoAgents).toEqual([AGENT_COPILOT, AGENT_CLAUDE]);
    expect(prompts.selects[0]).toEqual([AGENT_COPILOT, AGENT_CLAUDE]);
    expect(result.verificationOpensPullRequest).toBe(true);
    expect(result.changes.map((change) => change.content)).toEqual([
      "# List\n- [ ] Docs updated\n",
      "# List\n- `npm test`\n",
      "# Product Owner - Lead\n\nOwns - the backlog\n\n## Goals\n\nship - fast\n",
    ]);
    expect(result.changes[2]).toMatchObject({
      fileName: "roles/product-owner-lead.role.md",
      path: path.join(
        projectRoot,
        ".yaawn",
        "roles",
        "product-owner-lead.role.md",
      ),
      added: 1,
      createOnly: true,
    });
    expect(result.projectNames).toEqual(["Roadmap"]);
    expect(result.languages).toEqual(["ts"]);
  });

  it("returns false when the pull-request question is answered no", async () => {
    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: new ScriptedPrompts({
        repoAgents: [AGENT_VIBE],
        pullRequest: CHOICE_NO,
      }),
      context: { output: discardingOutput() },
    });

    expect(result.agent).toBe(AGENT_VIBE);
    expect(result.verificationOpensPullRequest).toBe(false);
  });

  it("selects the only checked agent for overnight runs without asking", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE],
      agent: AGENT_VIBE,
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.agent).toBe(AGENT_CLAUDE);
    expect(result.repoAgents).toEqual([AGENT_CLAUDE]);
    expect(prompts.selects).toEqual([[CHOICE_YES, CHOICE_NO]]);
  });

  it("rejects a duplicate item with the duplicate message", async () => {
    const prompts = new ScriptedPrompts({ inputs: ["Docs", "docs", ""] });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      fill(config.wizard.messages.duplicateItem, { item: "docs" }),
    ]);
    expect(result.changes[0]?.added).toBe(1);
  });

  it("rejects duplicate and unusable role names with their messages", async () => {
    const prompts = new ScriptedPrompts({
      inputs: [
        "",
        "",
        "Developer",
        "Writes code",
        "",
        "developer",
        "???",
        "CON",
        "",
      ],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      fill(config.wizard.messages.duplicateRole, {
        file: "roles/developer.role.md",
      }),
      config.wizard.messages.roleNameUnusable,
      config.wizard.messages.roleNameUnusable,
    ]);
    expect(
      result.changes
        .filter((change) => change.createOnly === true)
        .map((change) => change.content),
    ).toEqual(["# Developer\n\nWrites code\n\n## Goals\n"]);
  });

  it("rejects an empty role description in the prompt and still accepts empty goals", async () => {
    const prompts = new ScriptedPrompts({
      inputs: ["", "", "Developer", "", "   ", "Writes code", "", ""],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      config.wizard.messages.roleDescriptionEmpty,
      config.wizard.messages.roleDescriptionEmpty,
    ]);
    expect(
      result.changes
        .filter((change) => change.createOnly === true)
        .map((change) => change.content),
    ).toEqual(["# Developer\n\nWrites code\n\n## Goals\n"]);
  });

  it("returns no role change when no role is entered", async () => {
    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: new ScriptedPrompts({}),
      context: { output: discardingOutput() },
    });

    expect(result.changes.map((change) => change.fileName)).toEqual([
      "yaawn-definition-of-done.md",
      "yaawn-verification-commands.md",
    ]);
  });

  /** The default shown by every model prompt, in the order asked. */
  function modelPromptDefaults(prompts: ScriptedPrompts): (string | undefined)[] {
    return prompts.inputPrompts
      .filter((prompt) => prompt.default !== undefined)
      .map((prompt) => prompt.default);
  }

  it("asks one model per stage showing the default of the overnight agent chosen before", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT, AGENT_CLAUDE],
      agent: AGENT_CLAUDE,
    });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
        agent: AGENT_COPILOT,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelPromptDefaults(prompts)).toEqual(
      MODEL_STAGES.map((stage) => bundledModelDefaults.claude[stage]),
    );
    expect(result.models).toEqual({});
  });

  it("shows the previously saved models as current and keeps them on enter", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
        previous: { review: "saved-review" },
        agent: AGENT_COPILOT,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelPromptDefaults(prompts)).toEqual([
      bundledModelDefaults.copilot.implement,
      bundledModelDefaults.copilot.summarize,
      "saved-review",
      bundledModelDefaults.copilot.fix,
      bundledModelDefaults.copilot.verify,
    ]);
    expect(result.models).toEqual({ review: "saved-review" });
  });

  it("returns any typed model name unchecked as the chosen models", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT],
      inputs: ["no-such-model", "", "", "", "  "],
    });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
        agent: AGENT_COPILOT,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(prompts.rejections).toEqual([]);
    expect(result.models).toEqual({ implement: "no-such-model" });
  });

  /**
   * Every model and effort prompt in the order asked. With the models and
   * effort sections following each other, that is per stage in MODEL_STAGES
   * order the model prompt, immediately followed by the stage's effort
   * prompt and — for a custom model — the model effort prompt.
   */
  function modelEffortPrompts(
    prompts: ScriptedPrompts,
  ): { message: string; default?: string | undefined }[] {
    return prompts.inputPrompts.filter(
      (prompt) =>
        prompt.message.endsWith(" model") ||
        prompt.message.includes("thinking effort"),
    );
  }

  it("asks each stage's model immediately followed by its effort, in stage order", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults, agent: AGENT_COPILOT },
        { defaults: bundledEffortDefaults, agent: AGENT_COPILOT },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: bundledModelDefaults.copilot[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.copilot[stage],
        },
      ]),
    );
    expect(result.models).toEqual({});
    expect(result.effort).toEqual({});
  });

  it("asks the model effort only for a stage whose model differs from the agent's default and returns the typed efforts", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT],
      inputs: ["", "high", "", "", "", "", " xhigh ", "", "", "", "turbo"],
    });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: "saved-review" },
          agent: AGENT_COPILOT,
        },
        { defaults: bundledEffortDefaults, agent: AGENT_COPILOT },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => {
        const asked = [
          {
            message: fill(config.wizard.messages.modelPrompt, { stage }),
            default:
              stage === "review"
                ? "saved-review"
                : bundledModelDefaults.copilot[stage],
          },
          {
            message: fill(config.wizard.messages.effortPrompt, { stage }),
            default: bundledEffortDefaults.copilot[stage],
          },
        ];
        if (stage === "review") {
          asked.push({
            message: fill(config.wizard.messages.modelEffortPrompt, {
              stage,
              model: "saved-review",
            }),
            default: bundledEffortDefaults.copilot[stage],
          });
        }
        return asked;
      }),
    );
    expect(prompts.rejections).toEqual([]);
    expect(result.effort).toEqual({
      review: { models: { "saved-review": "xhigh" } },
      verify: { default: "turbo" },
    });
  });

  it("shows the saved efforts as current and keeps them on enter", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });
    const previous = {
      review: { default: "low", models: { "saved-review": "xhigh" } },
    };

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: "saved-review" },
          agent: AGENT_COPILOT,
        },
        { defaults: bundledEffortDefaults, previous, agent: AGENT_COPILOT },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => {
        const asked = [
          {
            message: fill(config.wizard.messages.modelPrompt, { stage }),
            default:
              stage === "review"
                ? "saved-review"
                : bundledModelDefaults.copilot[stage],
          },
          {
            message: fill(config.wizard.messages.effortPrompt, { stage }),
            default:
              stage === "review"
                ? "low"
                : bundledEffortDefaults.copilot[stage],
          },
        ];
        if (stage === "review") {
          asked.push({
            message: fill(config.wizard.messages.modelEffortPrompt, {
              stage,
              model: "saved-review",
            }),
            default: "xhigh",
          });
        }
        return asked;
      }),
    );
    expect(result.effort).toEqual(previous);
  });

  it("keys the model effort by the model typed in the models section, in the same stage", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE],
      inputs: ["my-model", "", "low"],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults, agent: AGENT_CLAUDE },
        { defaults: bundledEffortDefaults, agent: AGENT_CLAUDE },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => {
        const asked = [
          {
            message: fill(config.wizard.messages.modelPrompt, { stage }),
            default: bundledModelDefaults.claude[stage],
          },
          {
            message: fill(config.wizard.messages.effortPrompt, { stage }),
            default: bundledEffortDefaults.claude[stage],
          },
        ];
        if (stage === "implement") {
          asked.push({
            message: fill(config.wizard.messages.modelEffortPrompt, {
              stage,
              model: "my-model",
            }),
            default: bundledEffortDefaults.claude.implement,
          });
        }
        return asked;
      }),
    );
    expect(result.models).toEqual({ implement: "my-model" });
    expect(result.effort).toEqual({
      implement: { models: { "my-model": "low" } },
    });
  });

  it("asks the effort section on its own when no models section precedes it", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
        agent: AGENT_COPILOT,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.effortPrompt, { stage }),
        default: bundledEffortDefaults.copilot[stage],
      })),
    );
    expect(result.models).toBeUndefined();
    expect(result.effort).toEqual({});
  });

  it("asks the effort section with codex's default efforts when codex is the overnight agent", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
        agent: AGENT_COPILOT,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    const codexEfforts = {
      implement: "high",
      summarize: "medium",
      review: "high",
      fix: "high",
      verify: "high",
    };
    expect(result.agent).toBe(AGENT_CODEX);
    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.effortPrompt, { stage }),
        default: codexEfforts[stage],
      })),
    );
    expect(result.effort).toEqual({});
  });

  it("skips the effort section when the overnight agent takes no effort", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_VIBE] });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults, agent: AGENT_COPILOT },
        { defaults: bundledEffortDefaults, agent: AGENT_COPILOT },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(result.agent).toBe(AGENT_VIBE);
    expect(
      prompts.inputPrompts.filter((prompt) =>
        prompt.message.includes("effort"),
      ),
    ).toEqual([]);
    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.modelPrompt, { stage }),
        default: bundledModelDefaults.vibe[stage],
      })),
    );
    expect(result.effort).toBeUndefined();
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
