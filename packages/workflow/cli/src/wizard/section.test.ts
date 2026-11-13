import { describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  KIND_MODELS_LIST,
  KIND_MULTISELECT,
  KIND_ROLES_LIST,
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
};

function modelsSection(previous?: ModelsSetting): Section {
  return new Section(spec(KIND_MODELS_LIST), {
    models: { defaults: MODEL_DEFAULTS, previous, agent: AGENT_COPILOT },
  });
}

describe("Section models", () => {
  it("is a models-list section", () => {
    expect(modelsSection().isModelsList()).toBe(true);
  });

  it("shows the overnight agent's default model as current", () => {
    const section = modelsSection();

    expect(section.currentModel("review")).toBe("c-review");

    section.useAgent(AGENT_CLAUDE);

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

  it("chooses only the models that differ from the overnight agent's defaults", () => {
    const section = modelsSection({ review: "saved-review", fix: "c-fix" });

    section.setModel("implement", "my-model");
    section.setModel("verify", "c-verify");

    expect(section.chosenModels()).toEqual({ implement: "my-model", review: "saved-review" });
  });
});
