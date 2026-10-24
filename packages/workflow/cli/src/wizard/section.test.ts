import { describe, expect, it } from "vitest";
import { KIND_MULTISELECT, KIND_TEXT_LIST, type Section as SectionSpec, type SectionKind } from "../config/index.js";
import {
  ChecklistFormat,
  CommandFormat,
  ControlCharacterError,
  DuplicateItemError,
  EmptyItemError,
  type ListFormat,
  type Option,
  Section,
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
