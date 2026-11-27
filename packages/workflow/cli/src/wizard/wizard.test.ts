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
  type Agent,
  type AgentsSetting,
  CHOICE_NO,
  CHOICE_YES,
  type Config,
  fill,
  isAgent,
  KIND_SINGLE_SELECT,
  KIND_STAGE_CHOICES,
  KIND_TEXT_LIST,
  loadConfig,
  MODEL_STAGES,
  type EffortDefaults,
  type ModelDefaults,
  PathEscapeError,
  PULL_REQUEST_SECTION_ID,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVE_IDS,
  REVIEW_PERSPECTIVES_SECTION_ID,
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

function perspectivesSection(wizard: Wizard): Section {
  const section = wizard.sections.find((candidate) => candidate.isOptionsMultiselect());
  if (section === undefined) {
    throw new Error("no review perspectives section");
  }
  return section;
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

  it("returns no stage choices without a stage-choices section", () => {
    const result = new Wizard([textListSection("a")]).result({
      repoAgents: [AGENT_CLAUDE],
      verificationOpensPullRequest: true,
      languages: [],
    });

    expect(result.agents).toBeUndefined();
    expect(result.models).toBeUndefined();
    expect(result.effort).toBeUndefined();
    expect(result.reviewPerspectives).toBeUndefined();
    expect(result.reviewCycles).toBeUndefined();
  });

  it("falls back to the given repo agents without an agents section", () => {
    expect(
      new Wizard([textListSection("a")]).selectedRepoAgents([AGENT_VIBE]),
    ).toEqual([AGENT_VIBE]);
  });

  it("links a stage agent even when it is not among the repo agents", () => {
    const stages = new Section(
      {
        id: "stage-choices",
        title: "Overnight Stages",
        description: "",
        kind: KIND_STAGE_CHOICES,
        targetFile: "",
        placeholder: "",
        options: [
          { value: AGENT_COPILOT, label: "GitHub Copilot" },
          { value: AGENT_CLAUDE, label: "Claude Code" },
        ],
        default: "",
      },
      {
        options: [
          { value: AGENT_COPILOT, label: "GitHub Copilot", selected: false },
          { value: AGENT_CLAUDE, label: "Claude Code", selected: false },
        ],
        previousAgents: { implement: AGENT_COPILOT, review: AGENT_CLAUDE },
      },
    );
    const result = new Wizard([stages]).result({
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
      previousAgents: config.previousAgents(projectRoot),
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
    expect(wizard.length).toBe(10);
    expect(wizard.sections[0]?.isAgentsMultiselect()).toBe(true);
    expect(wizard.selectedRepoAgents([])).toEqual([AGENT_COPILOT]);
    expect(wizard.sections[1]?.isStageChoices()).toBe(true);
    expect(wizard.sections[1]?.chosenAgents()).toEqual({});
    expect(wizard.sections[2]?.isOptionsMultiselect()).toBe(true);
    expect(wizard.sections[3]?.isNumber()).toBe(true);
    expect(wizard.sections[4]?.existing).toEqual(["Tests pass"]);
    expect(wizard.sections[6]?.id).toBe(PULL_REQUEST_SECTION_ID);
    expect(wizard.sections[6]?.isSingleSelect()).toBe(true);
    expect(wizard.sections[6]?.selectedValue()).toBe(CHOICE_YES);
    expect(wizard.sections[7]?.isRolesList()).toBe(true);
    expect(wizard.sections[7]?.existing).toEqual(["account-owner.role.md"]);
    expect(wizard.sections[7]?.dir.name).toBe("roles");
    expect(wizard.sections[7]?.dir.path).toBe(projectPath(".yaawn/roles"));
    expect(wizard.selectedLanguages([])).toEqual(["ts"]);
  });

  it("skips sections with missing files and the language section without options", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-definition-of-done.md",
      "# DoD\n",
    );

    const { wizard, skipped } = build();

    expect(wizard.length).toBe(8);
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
    wizard.sections[4]?.add("Docs updated");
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
    wizard.sections[4]?.add("Docs updated");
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

  function stageChoices(wizard: Wizard): Section {
    const section = wizard.stageChoicesSection();
    if (section === undefined) {
      throw new Error("the wizard has no stage-choices section");
    }
    return section;
  }

  it.each([
    ["previous claude", '{"agents":{"review":"claude"}}', AGENT_CLAUDE],
    ["previous vibe", '{"agents":{"review":"vibe"}}', AGENT_VIBE],
    ["previous copilot", '{"agents":{"review":"copilot"}}', AGENT_COPILOT],
    ["unknown agent", '{"agents":{"review":"vim"}}', undefined],
    ["old agent key", '{"agent":"claude"}', undefined],
    ["unparsable", "{agents", undefined],
  ])(
    "preselects the stage agent for a %s setting",
    async (_name, settings, expected) => {
      await writeFile(projectRoot, ".yaawn/yaawn-settings.json", settings);

      const section = stageChoices(build().wizard);

      expect(section.preselectedAgent("review")).toBe(expected);
      expect(section.preselectedAgent("implement")).toBeUndefined();
    },
  );

  it("preselects no saved stage agent that is not linked once narrowed", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agents":{"implement":"vibe","review":"claude"}}',
    );
    const { wizard } = build([], { linkedAgents: [AGENT_CLAUDE] });
    const section = stageChoices(wizard);

    wizard.narrow(section);

    expect(section.preselectedAgent("implement")).toBeUndefined();
    expect(section.preselectedAgent("review")).toBe(AGENT_CLAUDE);
  });

  it("checks the requested agent alone, else the linked ones, else the saved stage agents, else the default", async () => {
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
      '{"agents":{"implement":"vibe","summarize":"vibe","review":"claude"}}',
    );

    expect(build().wizard.selectedRepoAgents([])).toEqual([
      AGENT_CLAUDE,
      AGENT_VIBE,
    ]);
  });

  it("offers OpenAI Codex in the agents and the stage-choices section, keeping copilot the default", () => {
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
    expect(valuesAndLabels(wizard.stageChoicesSection())).toEqual(expected);
    expect(wizard.selectedRepoAgents([])).toEqual([AGENT_COPILOT]);
  });

  it("narrows the stage-choices section to the checked agents", () => {
    const { wizard } = build([], {
      linkedAgents: [AGENT_COPILOT, AGENT_CLAUDE],
    });
    const section = stageChoices(wizard);

    wizard.narrow(section);

    expect(section.options.map((option) => option.value)).toEqual([
      AGENT_COPILOT,
      AGENT_CLAUDE,
    ]);
  });

  it.each([
    ["previous yes", '{"verificationOpensPullRequest":true}', CHOICE_YES, true],
    [
      "previous no",
      '{"agents":{"implement":"claude"},"verificationOpensPullRequest":false}',
      CHOICE_NO,
      false,
    ],
    ["missing key", '{"agents":{"implement":"claude"}}', CHOICE_YES, true],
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

  it("keeps the stage agents and the pull-request choice apart", async () => {
    await writeFile(
      projectRoot,
      ".yaawn/yaawn-settings.json",
      '{"agents":{"implement":"vibe"},"verificationOpensPullRequest":false}',
    );

    const { wizard } = build();
    stageChoices(wizard).setStageAgent("implement", AGENT_CLAUDE);

    expect(wizard.stageChoicesSection()?.id).not.toBe(PULL_REQUEST_SECTION_ID);
    expect(stageChoices(wizard).chosenAgents()).toEqual({
      implement: AGENT_CLAUDE,
    });
    expect(wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue()).toBe(
      CHOICE_NO,
    );
  });

  it("builds the review perspectives and review cycles sections right after the stage-choices section, all six on and 1 preset", () => {
    const { wizard } = build();

    const perspectives = wizard.sections[2];
    const cycles = wizard.sections[3];
    expect(wizard.sections[1]?.isStageChoices()).toBe(true);
    expect(perspectives?.id).toBe(REVIEW_PERSPECTIVES_SECTION_ID);
    expect(perspectives?.isOptionsMultiselect()).toBe(true);
    expect(perspectives?.options.map((choice) => [choice.value, choice.label])).toEqual([
      ["correctness", "Correctness & robustness"],
      ["security", "Security & privacy"],
      ["api", "API & contract design"],
      ["performance", "Performance & scalability"],
      ["accessibility", "Accessibility"],
      ["maintainability", "Maintainability & clean code"],
    ]);
    expect(perspectives?.selectedValues()).toEqual([...REVIEW_PERSPECTIVE_IDS]);
    expect(perspectives?.note).toBe("");
    expect(cycles?.id).toBe(REVIEW_CYCLES_SECTION_ID);
    expect(cycles?.isNumber()).toBe(true);
    expect(cycles?.currentNumber()).toBe(1);
  });

  it("says that switching Correctness off also drops the plan check, and Maintainability the instruction files check", () => {
    const hints = new Map(
      perspectivesSection(build().wizard).options.map((choice) => [choice.value, choice.hint ?? ""]),
    );

    expect(hints.get("correctness")).toMatch(/switching it off also switches off the check against the implementation plan and the acceptance criteria/i);
    expect(hints.get("maintainability")).toMatch(/switching it off also switches off the check against the project's instruction files/i);
    expect([...hints.values()].every((hint) => hint !== "")).toBe(true);
  });

  it("preselects the saved perspectives and review cycles", () => {
    const { wizard } = build([], {
      previousChoices: {
        [REVIEW_PERSPECTIVES_SECTION_ID]: ["security", "api"],
        [REVIEW_CYCLES_SECTION_ID]: "3",
      },
    });

    expect(perspectivesSection(wizard).selectedValues()).toEqual(["security", "api"]);
    expect(wizard.sections[3]?.currentNumber()).toBe(3);
  });

  it("preselects no perspective when the saved choice switches all off", () => {
    const { wizard } = build([], {
      previousChoices: { [REVIEW_PERSPECTIVES_SECTION_ID]: [] },
    });

    expect(perspectivesSection(wizard).selectedValues()).toEqual([]);
  });

  it("keeps a note for the section it names", () => {
    const { wizard } = build([], {
      notes: { [REVIEW_PERSPECTIVES_SECTION_ID]: "Six perspectives now." },
    });

    expect(perspectivesSection(wizard).note).toBe("Six perspectives now.");
    expect(wizard.sections.filter((section) => section.note !== "")).toHaveLength(1);
  });

  it("builds the stage-choices section after the agents section with the saved models as current", () => {
    const { wizard } = build([], {
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_CLAUDE },
      models: {
        defaults: bundledModelDefaults,
        previous: { review: "saved-review" },
      },
    });

    const section = wizard.sections[1];
    expect(section?.isStageChoices()).toBe(true);
    expect(section?.currentModel("review")).toBe("saved-review");
    expect(section?.currentModel("implement")).toBe(
      bundledModelDefaults.claude.implement,
    );
  });

  it("builds the stage-choices section with the saved efforts as current", () => {
    const { wizard } = build([], {
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_CLAUDE },
      models: { defaults: bundledModelDefaults },
      effort: {
        defaults: bundledEffortDefaults,
        previous: { review: { default: "low" } },
      },
    });

    const section = stageChoices(wizard);
    expect(section.currentEffort("review")).toBe("low");
    expect(section.currentEffort("implement")).toBe(
      bundledEffortDefaults.claude.implement,
    );
  });

  it("keeps exactly one agent per stage, ignoring an agent that is not offered", () => {
    const section = stageChoices(build().wizard);

    section.setStageAgent("review", AGENT_CLAUDE);
    section.setStageAgent("review", "vim");

    expect(section.chosenAgents()).toEqual({ review: AGENT_CLAUDE });
  });
});

interface ScriptedAnswers {
  readonly agent?: string;
  readonly repoAgents?: readonly string[];
  readonly pullRequest?: string;
  readonly inputs?: readonly string[];
  readonly languages?: readonly string[];
  /** The answers of the agent selects in the order asked, one per overnight stage. */
  readonly stageAgents?: readonly string[];
  /** The perspectives checked in the review perspectives section; its preselection when omitted. */
  readonly perspectives?: readonly string[];
  /** The answers typed for the review cycles question, tried in order like inputs. */
  readonly reviewCycles?: readonly string[];
}

/** The title of the bundled review cycles question, which ScriptedPrompts answers from reviewCycles. */
const REVIEW_CYCLES_TITLE =
  loadConfig(packageConfigRoot).wizard.sections.find(
    (section) => section.id === REVIEW_CYCLES_SECTION_ID,
  )?.title ?? "";

function isPerspective(value: unknown): boolean {
  return (REVIEW_PERSPECTIVE_IDS as readonly unknown[]).includes(value);
}

/**
 * Answers like the linear prompts: an input answer that fails validation is
 * rejected and the next one is tried. An agent select takes the next
 * stageAgents answer, else agent; without an offered answer it submits its
 * preselection, else its first option, as enter does.
 */
class ScriptedPrompts implements Prompts {
  readonly rejections: string[] = [];
  readonly selects: string[][] = [];
  readonly inputPrompts: { message: string; default?: string | undefined }[] =
    [];
  /** Every agent select ("agent: <choices>") and input message in the order asked. */
  readonly asked: string[] = [];
  /** The preselection of every agent select in the order asked. */
  readonly agentDefaults: (string | undefined)[] = [];
  /** The review cycles questions with their shown number, kept apart from inputPrompts and asked. */
  readonly cyclesPrompts: { default?: string | undefined }[] = [];
  /** The review perspectives checkboxes in the order asked. */
  readonly perspectivesPrompts: { required?: boolean | undefined; choices: readonly CheckboxChoice<unknown>[] }[] = [];
  private readonly inputs: string[];
  private readonly stageAgents: string[];
  private readonly reviewCycles: string[];

  constructor(private readonly answers: ScriptedAnswers) {
    this.inputs = [...(answers.inputs ?? [])];
    this.stageAgents = [...(answers.stageAgents ?? [])];
    this.reviewCycles = [...(answers.reviewCycles ?? [])];
  }

  async select<Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }): Promise<Value> {
    const values = config.choices.map((choice) => String(choice.value));
    this.selects.push(values);
    if (values.every((value) => isAgent(value))) {
      this.asked.push(`agent: ${values.join(",")}`);
      this.agentDefaults.push(
        config.default === undefined ? undefined : String(config.default),
      );
      const wanted = this.stageAgents.shift() ?? this.answers.agent;
      const agent =
        config.choices.find((candidate) => String(candidate.value) === wanted) ??
        config.choices.find((candidate) => candidate.value === config.default) ??
        config.choices[0];
      if (agent === undefined) {
        throw new Error("agent select without choices");
      }
      return agent.value;
    }
    const choice = config.choices.find(
      (candidate) => String(candidate.value) === this.answers.pullRequest,
    );
    return choice?.value ?? (config.default as Value);
  }

  async input(config: {
    message: string;
    default?: string;
    validate?: (value: string) => boolean | string | Promise<boolean | string>;
  }): Promise<string> {
    const answers =
      config.message === REVIEW_CYCLES_TITLE ? this.reviewCycles : this.inputs;
    if (answers === this.reviewCycles) {
      this.cyclesPrompts.push({ default: config.default });
    } else {
      this.inputPrompts.push({ message: config.message, default: config.default });
      this.asked.push(config.message);
    }
    for (
      let answer = answers.shift();
      answer !== undefined;
      answer = answers.shift()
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
    required?: boolean;
  }): Promise<Value[]> {
    const perspectives = config.choices.every((choice) => isPerspective(choice.value));
    if (perspectives) {
      this.perspectivesPrompts.push({ required: config.required, choices: config.choices });
    }
    const answer = perspectives
      ? this.answers.perspectives
      : config.choices.every((choice) => isAgent(choice.value))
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

/** The same agent for every overnight stage, listed independently of MODEL_STAGES. */
function everyStage(agent: Agent): AgentsSetting {
  return {
    implement: agent,
    summarize: agent,
    review: agent,
    fix: agent,
    verify: agent,
  };
}

function discardingOutput(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

describe("runWizard", () => {
  const config = loadConfig(packageConfigRoot);
  const fallback = {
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
    previousAgents?: AgentsSetting,
  ): Wizard {
    const seed = { content: "# List\n", path: "" };
    return buildWizard(config, {
      models,
      effort,
      previousAgents,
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

    expect(result.agents).toEqual(everyStage(AGENT_CLAUDE));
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

    expect(result.agents).toEqual(everyStage(AGENT_VIBE));
    expect(result.verificationOpensPullRequest).toBe(false);
  });

  it("asks every overnight stage its agent when only one agent is checked, offering only that agent", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CLAUDE] });

    await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    const claudeSelect = `agent: ${AGENT_CLAUDE}`;
    expect(
      prompts.asked.filter((question) => question.startsWith("agent: ")),
    ).toEqual([
      claudeSelect,
      claudeSelect,
      claudeSelect,
      claudeSelect,
      claudeSelect,
    ]);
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

  it("asks one model per stage showing the default of the stage agent chosen before", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT, AGENT_CLAUDE],
      agent: AGENT_CLAUDE,
    });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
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
   * prompt.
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
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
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

  it("asks one effort per stage, also when the stage's model differs from the agent's default, and returns the typed efforts", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT],
      inputs: ["", "high", "", "", "", " xhigh ", "", "", "", "turbo"],
    });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: "saved-review" },
        },
        { defaults: bundledEffortDefaults },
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
          default: stage === "review"
              ? "saved-review"
              : bundledModelDefaults.copilot[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.copilot[stage],
        },
      ]),
    );
    expect(prompts.rejections).toEqual([]);
    expect(result.effort).toEqual({
      review: { default: "xhigh" },
      verify: { default: "turbo" },
    });
  });

  it("shows the effort saved for the stage's model as current and saves it as the stage's on enter", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: "saved-review" },
        },
        {
          defaults: bundledEffortDefaults,
          previous: {
            review: {
              default: "low",
              models: { "saved-review": "xhigh", other: "max" },
            },
            fix: { default: "low" },
          },
        },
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
          default: stage === "review"
              ? "saved-review"
              : bundledModelDefaults.copilot[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: stage === "review"
              ? "xhigh"
              : stage === "fix"
                ? "low"
                : bundledEffortDefaults.copilot[stage],
        },
      ]),
    );
    expect(result.effort).toEqual({
      review: { default: "xhigh", models: { other: "max" } },
      fix: { default: "low" },
    });
  });

  it("asks no second effort for a model typed for the same stage", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE],
      inputs: ["my-model", "low"],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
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
          default: bundledModelDefaults.claude[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.claude[stage],
        },
      ]),
    );
    expect(result.models).toEqual({ implement: "my-model" });
    expect(result.effort).toEqual({ implement: { default: "low" } });
  });

  it("asks only the efforts without default models", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_COPILOT] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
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

  it("asks the efforts with codex's default efforts when codex runs every stage", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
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
    expect(result.agents).toEqual(everyStage(AGENT_CODEX));
    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.effortPrompt, { stage }),
        default: codexEfforts[stage],
      })),
    );
    expect(result.effort).toEqual({});
  });

  it("skips the effort questions when the stage agent takes no effort", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_VIBE] });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(result.agents).toEqual(everyStage(AGENT_VIBE));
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
    expect(result.effort).toEqual({});
  });

  /** The agent selects and the model and effort prompts in the order asked. */
  function stageQuestions(prompts: ScriptedPrompts): string[] {
    return prompts.asked.filter(
      (question) =>
        question.startsWith("agent: ") ||
        question.endsWith(" model") ||
        question.includes("thinking effort"),
    );
  }

  it("asks per stage in order its agent, then that agent's model, then its effort unless the agent takes none", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT, AGENT_VIBE],
      stageAgents: [
        AGENT_COPILOT,
        AGENT_VIBE,
        AGENT_COPILOT,
        AGENT_VIBE,
        AGENT_COPILOT,
      ],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    const agentSelect = `agent: ${AGENT_COPILOT},${AGENT_VIBE}`;
    expect(stageQuestions(prompts)).toEqual([
      agentSelect,
      "implement model",
      "implement thinking effort",
      agentSelect,
      "summarize model",
      agentSelect,
      "review model",
      "review thinking effort",
      agentSelect,
      "fix model",
      agentSelect,
      "verify model",
      "verify thinking effort",
    ]);
    expect(
      modelEffortPrompts(prompts)
        .filter((prompt) => prompt.message.endsWith(" model"))
        .map((prompt) => prompt.default),
    ).toEqual([
      bundledModelDefaults.copilot.implement,
      bundledModelDefaults.vibe.summarize,
      bundledModelDefaults.copilot.review,
      bundledModelDefaults.vibe.fix,
      bundledModelDefaults.copilot.verify,
    ]);
    expect(result.agents).toEqual({
      implement: AGENT_COPILOT,
      summarize: AGENT_VIBE,
      review: AGENT_COPILOT,
      fix: AGENT_VIBE,
      verify: AGENT_COPILOT,
    });
  });

  it("offers each stage only the agents checked in the agents section", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE, AGENT_CODEX],
      stageAgents: [
        AGENT_CLAUDE,
        AGENT_CODEX,
        AGENT_CLAUDE,
        AGENT_CODEX,
        AGENT_CLAUDE,
      ],
    });

    await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(
      prompts.asked.filter((question) => question.startsWith("agent: ")),
    ).toEqual(
      MODEL_STAGES.map(() => `agent: ${AGENT_CLAUDE},${AGENT_CODEX}`),
    );
  });

  it("prefills each stage from the saved agents, models and efforts and preselects no agent that is not saved or not linked", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_COPILOT, AGENT_CLAUDE],
      stageAgents: [
        AGENT_CLAUDE,
        AGENT_COPILOT,
        AGENT_COPILOT,
        AGENT_COPILOT,
        AGENT_COPILOT,
      ],
    });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: "saved-review" },
        },
        {
          defaults: bundledEffortDefaults,
          previous: { implement: { default: "low" } },
        },
        { implement: AGENT_CLAUDE, review: AGENT_VIBE },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(prompts.agentDefaults).toEqual([
      AGENT_CLAUDE,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(
      prompts.inputPrompts.find((prompt) => prompt.message === "review model")
        ?.default,
    ).toBe("saved-review");
    expect(
      prompts.inputPrompts.find(
        (prompt) => prompt.message === "implement thinking effort",
      )?.default,
    ).toBe("low");
    expect(result.agents?.implement).toBe(AGENT_CLAUDE);
  });

  it("asks the review perspectives with all six preselected and nothing required, then the review cycles with 1 preset", async () => {
    const prompts = new ScriptedPrompts({});

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.perspectivesPrompts).toHaveLength(1);
    expect(prompts.perspectivesPrompts[0]?.required).toBe(false);
    expect(
      prompts.perspectivesPrompts[0]?.choices.map((choice) => [choice.value, choice.checked]),
    ).toEqual(REVIEW_PERSPECTIVE_IDS.map((id) => [id, true]));
    expect(prompts.cyclesPrompts).toEqual([{ default: "1" }]);
    expect(result.reviewPerspectives).toEqual(
      Object.fromEntries(REVIEW_PERSPECTIVE_IDS.map((id) => [id, true])),
    );
    expect(result.reviewCycles).toBe(1);
  });

  it("returns every perspective switched off and the typed review cycles", async () => {
    const prompts = new ScriptedPrompts({
      perspectives: [],
      reviewCycles: ["0", "three", "4"],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.reviewPerspectives).toEqual(
      Object.fromEntries(REVIEW_PERSPECTIVE_IDS.map((id) => [id, false])),
    );
    expect(prompts.rejections).toEqual([
      config.wizard.messages.numberInvalid,
      config.wizard.messages.numberInvalid,
    ]);
    expect(result.reviewCycles).toBe(4);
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
