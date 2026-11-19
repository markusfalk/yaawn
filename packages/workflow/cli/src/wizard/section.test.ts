import { describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  AGENT_VIBE,
  type EffortDefaults,
  type EffortSetting,
  KIND_MULTISELECT,
  KIND_ROLES_LIST,
  KIND_STAGE_CHOICES,
  KIND_TEXT_LIST,
  type ModelDefaults,
  type ModelsSetting,
  type Section as SectionSpec,
  type SectionKind,
} from "../config/index.js";
import {
  ChecklistFormat,
  CommandFormat,
  ControlCharacterError,
  DuplicateItemError,
  EmptyItemError,
  type ListFormat,
  type Option,
  Section,
  UnusableRoleNameError,
} from "./index.js";

function spec(kind: SectionKind): SectionSpec {
  return {
    id: "test",
    title: "Test",
    description: "",
    kind,
    targetFile: "",
    placeholder: "",
    options: [],
    default: "",
  };
}

function textListSection(content: string, format: ListFormat, existing: readonly string[] = []): Section {
  return new Section(spec(KIND_TEXT_LIST), {
    existing,
    file: { fileName: "file.md", path: "file.md", content, format },
  });
}

function rolesSection(existing: readonly string[] = []): Section {
  return new Section(spec(KIND_ROLES_LIST), {
    existing,
    dir: { name: "roles", path: "/project/.yaawn/roles", filePath: (fileName) => `/project/.yaawn/roles/${fileName}` },
  });
}

function option(value: string): Option {
  return { value, label: value, selected: false };
}

describe("Section.add", () => {
  it("accepts new items and rejects blank, duplicate and control-character items", () => {
    const section = textListSection("", new CommandFormat(), ["npm test"]);

    section.add("npm run lint");

    expect(() => section.add("   ")).toThrow(EmptyItemError);
    expect(() => section.add("`NPM TEST`")).toThrow(DuplicateItemError);
    expect(() => section.add(" npm run Lint ")).toThrow(DuplicateItemError);
    expect(() => section.add("rm\u001b[2J")).toThrow(ControlCharacterError);
    expect(section.added).toEqual(["npm run lint"]);
  });
});

describe("Section.setSelected", () => {
  it("selects exactly the given values of a multiselect", () => {
    const section = new Section(spec(KIND_MULTISELECT), { options: [option("css"), option("ts"), option("go")] });

    section.setSelected(["ts", "go"]);
    expect(section.selectedValues()).toEqual(["ts", "go"]);

    section.setSelected([]);
    expect(section.selectedValues()).toEqual([]);
  });
});

describe("Section.updatedContent", () => {
  it("appends the added items to the file content", () => {
    const section = textListSection("# DoD\n", new ChecklistFormat());

    section.add("Docs updated");

    expect(section.updatedContent()).toBe("# DoD\n- [ ] Docs updated\n");
  });
});

describe("Section.checkRoleName", () => {
  it.each([
    ["blank", "   ", { status: "empty" }],
    ["escape sequence", "Owner\u001b[2J", { status: "control-character" }],
    ["line break", "Product\nOwner", { status: "control-character" }],
    ["no letter or digit", "???", { status: "unusable" }],
    ["Windows device name", "CON", { status: "unusable" }],
    ["existing role file", "Product Owner", { status: "duplicate", fileName: "product-owner.role.md" }],
    ["existing role file by slug", "product_owner", { status: "duplicate", fileName: "product-owner.role.md" }],
    [
      "new role with a dash",
      "  Product Owner - Lead ",
      { status: "accepted", name: "Product Owner - Lead", fileName: "product-owner-lead.role.md" },
    ],
  ])("checks a %s", (_name, name, expected) => {
    expect(rolesSection(["product-owner.role.md"]).checkRoleName(name)).toEqual(expected);
  });

  it("rejects a name whose file was added in this session", () => {
    const section = rolesSection();

    section.addRole({ name: "Developer", description: "Writes code", goals: "" });

    expect(section.checkRoleName(" DEVELOPER ")).toEqual({ status: "duplicate", fileName: "developer.role.md" });
  });
});

describe("Section.checkRoleText", () => {
  it.each([
    ["empty", "", { status: "accepted", text: "" }],
    ["dash", "  ship - fast ", { status: "accepted", text: "ship - fast" }],
    ["control character", "ship\u0007fast", { status: "control-character" }],
  ])("checks %s goals text", (_name, text, expected) => {
    expect(rolesSection().checkRoleText(text)).toEqual(expected);
  });
});

describe("Section.checkRoleDescription", () => {
  it.each([
    ["empty", "", { status: "empty" }],
    ["blank", "   ", { status: "empty" }],
    ["dash", "  ships - fast ", { status: "accepted", text: "ships - fast" }],
    ["control character", "ships\u0007fast", { status: "control-character" }],
  ])("checks a %s description", (_name, text, expected) => {
    expect(rolesSection().checkRoleDescription(text)).toEqual(expected);
  });
});

describe("Section.addRole", () => {
  it("keeps the trimmed role with dashes intact", () => {
    const section = rolesSection();

    section.addRole({ name: " Product Owner - Lead ", description: " Owns - the backlog ", goals: "" });

    expect(section.roles).toEqual([{ name: "Product Owner - Lead", description: "Owns - the backlog", goals: "" }]);
  });

  it("accepts empty goals", () => {
    const section = rolesSection();

    section.addRole({ name: "Developer", description: "Writes code", goals: "   " });

    expect(section.roles).toEqual([{ name: "Developer", description: "Writes code", goals: "" }]);
  });

  it.each([
    ["an empty name", { name: " ", description: "Writes code", goals: "" }, EmptyItemError],
    ["an empty description", { name: "Dev", description: "   ", goals: "" }, EmptyItemError],
    ["an unusable name", { name: "---", description: "Writes code", goals: "" }, UnusableRoleNameError],
    ["a device name", { name: "nul", description: "Writes code", goals: "" }, UnusableRoleNameError],
    ["an existing role file", { name: "Product Owner", description: "Writes code", goals: "" }, DuplicateItemError],
    ["a control character in the name", { name: "Dev\u0000", description: "Writes code", goals: "" }, ControlCharacterError],
    ["a control character in the description", { name: "Dev", description: "a\u001bb", goals: "" }, ControlCharacterError],
    ["a control character in the goals", { name: "Dev", description: "Writes code", goals: "a\u009bb" }, ControlCharacterError],
  ])("rejects %s", (_name, role, expected) => {
    const section = rolesSection(["product-owner.role.md"]);

    expect(() => section.addRole(role)).toThrow(expected);
    expect(section.roles).toEqual([]);
  });

  it("names the clashing role file", () => {
    const section = rolesSection(["product-owner.role.md"]);

    let error: unknown;
    try {
      section.addRole({ name: "Product-Owner", description: "Writes code", goals: "" });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(DuplicateItemError);
    expect((error as DuplicateItemError).item).toBe("product-owner.role.md");
  });

  it("rejects a second role with the same file name", () => {
    const section = rolesSection();
    section.addRole({ name: "Développeur", description: "Écrit du code", goals: "" });

    expect(() => section.addRole({ name: "developpeur", description: "", goals: "" })).toThrow(DuplicateItemError);
    expect(section.roles).toHaveLength(1);
  });
});

const MODEL_DEFAULTS: ModelDefaults = {
  copilot: { implement: "c-implement", summarize: "c-summarize", review: "c-review", fix: "c-fix", verify: "c-verify" },
  claude: { implement: "opus", summarize: "opus", review: "sonnet", fix: "opus", verify: "opus" },
  vibe: { implement: "v-model", summarize: "v-model", review: "v-model", fix: "v-model", verify: "v-model" },
  codex: { implement: "x-model", summarize: "x-model", review: "x-model", fix: "x-model", verify: "x-model" },
};

const STAGE_AGENT_OPTIONS = [AGENT_COPILOT, AGENT_CLAUDE, AGENT_VIBE].map(option);

const ALL_COPILOT = {
  implement: AGENT_COPILOT,
  summarize: AGENT_COPILOT,
  review: AGENT_COPILOT,
  fix: AGENT_COPILOT,
  verify: AGENT_COPILOT,
} as const;

function modelsSection(previous?: ModelsSetting): Section {
  return new Section(spec(KIND_STAGE_CHOICES), {
    options: STAGE_AGENT_OPTIONS,
    models: { defaults: MODEL_DEFAULTS, previous },
    previousAgents: ALL_COPILOT,
  });
}

describe("Section stage agents", () => {
  it("is a stage-choices section", () => {
    expect(modelsSection().isStageChoices()).toBe(true);
  });

  it("preselects only a saved agent that is still an option", () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), {
      options: [option(AGENT_CLAUDE)],
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_COPILOT },
    });

    expect(section.preselectedAgent("implement")).toBe(AGENT_CLAUDE);
    expect(section.preselectedAgent("review")).toBeUndefined();
    expect(section.preselectedAgent("fix")).toBeUndefined();
  });

  it("takes only an offered agent per stage and chooses the agent of every stage that has one", () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), {
      options: STAGE_AGENT_OPTIONS,
      previousAgents: { fix: AGENT_VIBE },
    });

    section.setStageAgent("implement", AGENT_CLAUDE);
    section.setStageAgent("review", "codex");
    section.setStageAgent("summarize", "nope");

    expect(section.chosenAgents()).toEqual({ implement: AGENT_CLAUDE, fix: AGENT_VIBE });
  });
});

describe("Section models", () => {
  it("asks the models with default models", () => {
    expect(modelsSection().asksModels()).toBe(true);
  });

  it("does not ask the models without default models", () => {
    expect(new Section(spec(KIND_STAGE_CHOICES), { options: STAGE_AGENT_OPTIONS }).asksModels()).toBe(false);
  });

  it("shows the stage agent's default model as current", () => {
    const section = modelsSection();

    expect(section.currentModel("review")).toBe("c-review");

    section.setStageAgent("review", AGENT_CLAUDE);

    expect(section.defaultModel("review")).toBe("sonnet");
    expect(section.currentModel("review")).toBe("sonnet");
  });

  it("shows a previously saved model as current", () => {
    const section = modelsSection({ review: "saved-review" });

    expect(section.currentModel("review")).toBe("saved-review");
    expect(section.currentModel("fix")).toBe("c-fix");
  });

  it("keeps the current model on an empty answer and takes any other name unchecked", () => {
    const section = modelsSection({ review: "saved-review" });

    section.setModel("review", "   ");
    section.setModel("fix", " no-such-model ");

    expect(section.currentModel("review")).toBe("saved-review");
    expect(section.currentModel("fix")).toBe("no-such-model");
  });

  it("chooses only the models that differ from the stage agent's defaults", () => {
    const section = modelsSection({ review: "saved-review", fix: "c-fix" });

    section.setModel("implement", "my-model");
    section.setModel("verify", "c-verify");

    expect(section.chosenModels()).toEqual({ implement: "my-model", review: "saved-review" });
  });
});

const EFFORT_DEFAULTS: EffortDefaults = {
  copilot: { implement: "high", summarize: "medium", review: "medium", fix: "high", verify: "medium" },
  claude: { implement: "high", summarize: "high", review: "high", fix: "high", verify: "high" },
  codex: { implement: "high", summarize: "medium", review: "medium", fix: "high", verify: "medium" },
};

function effortSection(previous?: EffortSetting): Section {
  return new Section(spec(KIND_STAGE_CHOICES), {
    options: STAGE_AGENT_OPTIONS,
    models: { defaults: MODEL_DEFAULTS },
    effort: { defaults: EFFORT_DEFAULTS, previous },
    previousAgents: ALL_COPILOT,
  });
}

describe("Section effort", () => {
  it("asks the effort of a stage whose agent takes one", () => {
    expect(effortSection().asksEffort("review")).toBe(true);
  });

  it("does not ask the effort of a stage whose agent takes none", () => {
    const section = effortSection();
    section.setStageAgent("fix", AGENT_VIBE);

    expect(section.asksEffort("fix")).toBe(false);
  });

  it("shows the stage agent's default effort for the stage and its model", () => {
    const section = effortSection();

    expect(section.currentEffort("review")).toBe("medium");
    expect(section.currentModelEffort("review")).toBe("medium");
    section.setStageAgent("review", AGENT_CLAUDE);
    expect(section.currentEffort("review")).toBe("high");
    section.setStageAgent("review", AGENT_VIBE);
    expect(section.defaultEffort("review")).toBe("");
  });

  it("shows the saved efforts as current, keyed by the current model", () => {
    const section = effortSection({
      review: { default: "low", models: { "c-review": "xhigh", other: "high" } },
      fix: { models: { other: "high" } },
    });

    expect(section.currentEffort("review")).toBe("low");
    expect(section.currentModelEffort("review")).toBe("xhigh");
    expect(section.currentModelEffort("fix")).toBe("high");
  });

  it("ignores a saved model effort for a model named like an Object member", () => {
    const section = effortSection();
    section.setModel("review", "toString");

    expect(section.currentModelEffort("review")).toBe("medium");
  });

  it("offers the model effort only for a current model that differs from the stage agent's default", () => {
    const section = effortSection();

    expect(section.customModel("review")).toBe(""); // current c-review is the default
    expect(section.customModel("fix")).toBe(""); // current c-fix is the default

    section.setModel("review", "my-review");
    section.setModel("fix", "c-fix");
    expect(section.customModel("review")).toBe("my-review");
    expect(section.customModel("fix")).toBe("");

    section.setStageAgent("review", AGENT_CLAUDE);
    expect(section.customModel("review")).toBe("my-review"); // claude's default is sonnet
    section.setModel("review", "sonnet");
    expect(section.customModel("review")).toBe(""); // now the default
  });

  it("keeps a saved model effort for the default model although its question is not asked", () => {
    const section = effortSection({
      review: { models: { "c-review": "xhigh" } },
    });

    expect(section.customModel("review")).toBe(""); // c-review is the default
    expect(section.chosenEffort()).toEqual({
      review: { models: { "c-review": "xhigh" } },
    });
  });

  it("keeps the current effort on an empty answer and takes any other level unchecked", () => {
    const section = effortSection({ review: { default: "low" } });

    section.setEffort("review", "  ");
    section.setEffort("fix", " no-such-level ");
    section.setModelEffort("fix", "");

    expect(section.currentEffort("review")).toBe("low");
    expect(section.currentEffort("fix")).toBe("no-such-level");
    expect(section.currentModelEffort("fix")).toBe("no-such-level");
  });

  it("chooses only the efforts that differ from the defaults and keeps other models' saved efforts", () => {
    const section = effortSection({
      review: { models: { "c-review": "low", other: "high" } },
      fix: { default: "high" },
    });

    section.setEffort("implement", "high");
    section.setEffort("summarize", "xhigh");
    section.setModelEffort("review", "medium");
    section.setEffort("fix", "high");
    section.setModelEffort("fix", "low");

    expect(section.chosenEffort()).toEqual({
      summarize: { default: "xhigh" },
      review: { models: { other: "high" } },
      fix: { models: { "c-fix": "low" } },
    });
  });
});
