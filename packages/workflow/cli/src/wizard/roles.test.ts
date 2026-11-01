import { describe, expect, it } from "vitest";
import { isFileName } from "../config/index.js";
import { renderRole, ROLE_FILE_SUFFIX, roleFileName, slugify } from "./index.js";

const SAFE_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe("slugify", () => {
  it.each([
    ["Product Owner", "product-owner"],
    ["Product Owner - Lead", "product-owner-lead"],
    ["  Café Señor  ", "cafe-senor"],
    ["Ünïcödé", "unicode"],
    ["Ｐｒｏｄｕｃｔ", "product"],
    ["C++ / .NET Dev", "c-net-dev"],
    ["../../etc/passwd", "etc-passwd"],
    ["..\\..\\Windows", "windows"],
    ["console", "console"],
    ["COM 1", "com-1"],
  ])("turns %j into %j", (name, expected) => {
    expect(slugify(name)).toBe(expected);
  });

  it.each(["", "   ", "???", "---", "日本語", "CON", "prn", "Aux", "NUL", "com1", "COM9", "lpt0", "Lpt9", " nul "])(
    "has no usable slug for %j",
    (name) => {
      expect(slugify(name)).toBe("");
    },
  );

  it("caps the slug at 64 characters", () => {
    expect(slugify("a".repeat(100))).toBe("a".repeat(64));
  });

  it("drops a dash left at the cut", () => {
    expect(slugify(`${"a".repeat(63)} b`)).toBe("a".repeat(63));
  });

  it.each(["Product Owner", "../x", "a/b\\c", "x\u0000y", "./x*y", "A".repeat(200), "ÀÉÎ-õü"])(
    "keeps %j to a single safe path segment",
    (name) => {
      const slug = slugify(name);

      expect(slug).toMatch(SAFE_SLUG);
      expect(isFileName(slug)).toBe(true);
    },
  );
});

describe("roleFileName", () => {
  it.each([
    ["Product Owner", "product-owner.role.md"],
    ["Product Owner - Lead", "product-owner-lead.role.md"],
    ["Développeuse", "developpeuse.role.md"],
  ])("names the file of %j %j", (name, expected) => {
    expect(roleFileName(name)).toBe(expected);
  });

  it.each(["!!!", "AUX", ""])("is empty for the unusable name %j", (name) => {
    expect(roleFileName(name)).toBe("");
  });

  it("ends in the role file suffix", () => {
    expect(ROLE_FILE_SUFFIX).toBe(".role.md");
    expect(roleFileName("Developer").endsWith(ROLE_FILE_SUFFIX)).toBe(true);
  });
});

describe("renderRole", () => {
  it("writes the name heading, the description paragraph and the goals section", () => {
    const role = { name: "Product Owner - Lead", description: "Owns the backlog - always.", goals: "ship - fast" };

    expect(renderRole(role)).toBe("# Product Owner - Lead\n\nOwns the backlog - always.\n\n## Goals\n\nship - fast\n");
  });

  it("always contains the description paragraph", () => {
    expect(renderRole({ name: "Developer", description: "  Writes code  ", goals: "Ship features" })).toBe(
      "# Developer\n\nWrites code\n\n## Goals\n\nShip features\n",
    );
  });

  it("keeps the goals heading without goals", () => {
    expect(renderRole({ name: "Developer", description: "Writes code", goals: "" })).toBe(
      "# Developer\n\nWrites code\n\n## Goals\n",
    );
  });

  it("collapses whitespace so every field stays one line", () => {
    const role = { name: "  Product\tOwner ", description: "line one\n  line two", goals: "a\r\nb" };

    expect(renderRole(role)).toBe("# Product Owner\n\nline one line two\n\n## Goals\n\na b\n");
  });
});
