import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Config,
  createConfig,
  loadConfig,
  PathEscapeError,
} from "../config/index.js";
import {
  applyInstall,
  applySync,
  applyUninstall,
  detectLanguages,
  expandLanguages,
  FileChangeConflictError,
  type FileChangeInput,
  installedLanguageTags,
  isUninstallPlanEmpty,
  languageLabel,
  planFileChanges,
  planInstall,
  planSync,
  planUninstall,
  type TargetPlan,
  uninstallEntries,
  type UninstallPlan,
  writeFileChanges,
} from "./index.js";

const packageConfigRoot = fileURLToPath(new URL("../../..", import.meta.url));

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-sync-")),
  );
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

async function writeFiles(
  root: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [relative, content] of Object.entries(files)) {
    const filePath = path.join(root, ...relative.split("/"));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
  }
}

interface Fixture {
  readonly config: Config;
  readonly packageRoot: string;
  readonly projectRoot: string;
  project(relative: string): string;
}

/** Uses the shipped install-tasks.json, so the tests follow its real layout: agents/ and yaawn/ both sync to .yaawn. */
async function newFixture(
  options: { readonly gitignoreRename?: boolean; readonly metricsSeed?: boolean } = {},
): Promise<Fixture> {
  const config = loadConfig(packageConfigRoot);
  const [packageRoot, projectRoot] = await Promise.all([
    makeTempDir(),
    makeTempDir(),
  ]);
  await writeFiles(packageRoot, {
    "agents/skills/yaawn-a/SKILL.md": "skill",
    "agents/instructions/yaawn-x.ts.instructions.md": "ts",
    "agents/instructions/yaawn-y.css.instructions.md": "css",
    "agents/instructions/yaawn-z.instructions.md": "untagged",
    "yaawn/yaawn-definition-of-done.md": "seed dod",
    "yaawn/yaawn-verification-commands.md": "seed commands",
  });
  if (options.metricsSeed === true) {
    await writeFiles(packageRoot, {
      "yaawn/metrics/README.md": "seed metrics",
    });
  }
  await writeFiles(projectRoot, {
    ".yaawn/skills/yaawn-old/SKILL.md": "old",
    ".yaawn/skills/my-skill/SKILL.md": "mine",
    ".yaawn/instructions/yaawn-x.ts.instructions.md": "old ts",
    ".yaawn/yaawn-definition-of-done.md": "custom dod",
  });
  if (options.gitignoreRename === true) {
    await writeFiles(packageRoot, {
      "yaawn/gitignore": "yaawn-settings.json\n",
    });
  }
  return {
    config,
    packageRoot,
    projectRoot,
    project: (relative) => path.join(projectRoot, ...relative.split("/")),
  };
}

async function newUninstallFixture(
  options: { readonly gitignoreRename?: boolean } = {},
): Promise<Fixture> {
  const fixture = await newFixture(options);
  await writeFiles(fixture.packageRoot, {
    "github/ISSUE_TEMPLATE/yaawn-bug.md": "bug",
  });
  await writeFiles(fixture.projectRoot, {
    ".yaawn/skills/yaawn-a/SKILL.md": "skill",
    ".yaawn/skills/yaawn-a/references/extra.md": "extra",
    ".yaawn/instructions/yaawn-y.css.instructions.md": "css",
    ".yaawn/instructions/my-rules.instructions.md": "my rules",
    ".yaawn/yaawn-verification-commands.md": "commands",
    ".yaawn/plans/issue-1.md": "plan",
    ".github/ISSUE_TEMPLATE/yaawn-bug.md": "bug",
  });
  await fs.mkdir(fixture.project(".yaawn/hooks"), { recursive: true });
  return fixture;
}

function copyDestinations(plan: TargetPlan | undefined): string[] {
  return (plan?.copies ?? []).map((copy) => copy.destination);
}

function sorted(values: readonly string[] | undefined): string[] {
  return [...(values ?? [])].sort();
}

function displays(plan: UninstallPlan): string[] {
  return uninstallEntries(plan).map((entry) => entry.display);
}

async function readText(filePath: string): Promise<string> {
  return fs.readFile(filePath, "utf8");
}

async function expectMissing(filePath: string): Promise<void> {
  await expect(fs.lstat(filePath)).rejects.toMatchObject({ code: "ENOENT" });
}

/** Lists every entry below root with its type, so a test can prove nothing changed. */
async function snapshot(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .map(
      (entry) =>
        `${path.relative(root, path.join(entry.parentPath, entry.name))}:${entry.isDirectory() ? "d" : "f"}`,
    )
    .sort();
}

describe("languageLabel", () => {
  it.each([
    ["ts", "TypeScript"],
    ["go", "Go"],
    ["rust", "Rust"],
  ])("labels %s as %s", (tag, expected) => {
    expect(languageLabel(tag, { ts: "TypeScript" })).toBe(expected);
  });
});

describe("detectLanguages", () => {
  it("lists the package's language tags and marks the installed ones", async () => {
    const fixture = await newFixture();

    const languages = await detectLanguages(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );

    expect(languages.options).toEqual([
      { tag: "css", label: "CSS", installed: false },
      { tag: "ts", label: "TypeScript", installed: true },
    ]);
    expect(installedLanguageTags(languages)).toEqual(["ts"]);
  });
});

describe("expandLanguages", () => {
  const implications = { ts: ["js", "javascript"] };

  it.each<[string, string[], string[]]>([
    ["adds implied tags", ["ts"], ["ts", "js", "javascript"]],
    ["no reverse implication", ["js"], ["js"]],
    ["no duplicates", ["js", "ts"], ["js", "ts", "javascript"]],
    ["empty selection", [], []],
  ])("%s", (_name, selected, expected) => {
    expect(expandLanguages(selected, implications)).toEqual(expected);
  });
});

describe("planSync", () => {
  it("plans removals, copies and kept seeds without touching the file system", async () => {
    const fixture = await newFixture();

    const plan = await planSync(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
      ["ts"],
    );

    const [agents, yaawn, github] = plan.targets;
    expect(sorted(agents?.removals)).toEqual([
      ".yaawn/instructions/yaawn-x.ts.instructions.md",
      ".yaawn/skills/yaawn-old",
    ]);
    expect(sorted(copyDestinations(agents))).toEqual([
      ".yaawn/instructions/yaawn-x.ts.instructions.md",
      ".yaawn/instructions/yaawn-z.instructions.md",
      ".yaawn/skills/yaawn-a/SKILL.md",
    ]);
    expect(yaawn?.removals).toEqual([]);
    expect(yaawn?.seedKept).toEqual([".yaawn/yaawn-definition-of-done.md"]);
    expect(copyDestinations(yaawn)).toEqual([
      ".yaawn/yaawn-verification-commands.md",
    ]);
    expect(github?.sourceMissing).toBe(true);
    expect(plan.hasLanguageFiles).toBe(true);
    expect(plan.languages.map((language) => language.tag)).toEqual(["ts"]);
    expect(
      (await fs.stat(fixture.project(".yaawn/skills/yaawn-old"))).isDirectory(),
    ).toBe(true);
  });

  it("plans the nested metrics seed as a copy when missing and as kept when present", async () => {
    const fixture = await newFixture({ metricsSeed: true });

    const missing = await planSync(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
      ["ts"],
    );
    const yaawnMissing = missing.targets[1];
    expect(yaawnMissing?.dirs).toContain(".yaawn/metrics");
    expect(copyDestinations(yaawnMissing)).toContain(
      ".yaawn/metrics/README.md",
    );
    expect(yaawnMissing?.seedKept).toEqual([".yaawn/yaawn-definition-of-done.md"]);

    await writeFiles(fixture.projectRoot, {
      ".yaawn/metrics/README.md": "custom metrics",
    });
    const present = await planSync(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
      ["ts"],
    );
    const yaawnPresent = present.targets[1];
    expect(sorted(yaawnPresent?.seedKept)).toEqual([
      ".yaawn/metrics/README.md",
      ".yaawn/yaawn-definition-of-done.md",
    ]);
    expect(copyDestinations(yaawnPresent)).not.toContain(
      ".yaawn/metrics/README.md",
    );
  });

  it.each<[string, string[], string[]]>([
    [
      "ts implies js and javascript",
      ["ts"],
      ["yaawn-j.js", "yaawn-k.javascript", "yaawn-x.ts"],
    ],
    [
      "typescript implies js and javascript",
      ["typescript"],
      ["yaawn-j.js", "yaawn-k.javascript", "yaawn-t.typescript"],
    ],
    ["js does not imply typescript", ["js"], ["yaawn-j.js"]],
    [
      "javascript does not imply typescript",
      ["javascript"],
      ["yaawn-k.javascript"],
    ],
    [
      "every tag selected installs all",
      ["css", "javascript", "js", "ts", "typescript"],
      [
        "yaawn-j.js",
        "yaawn-k.javascript",
        "yaawn-t.typescript",
        "yaawn-x.ts",
        "yaawn-y.css",
      ],
    ],
  ])(
    "applies language implications: %s",
    async (_name, selected, expectedNames) => {
      const fixture = await newFixture();
      await writeFiles(fixture.packageRoot, {
        "agents/instructions/yaawn-j.js.instructions.md": "js",
        "agents/instructions/yaawn-k.javascript.instructions.md": "javascript",
        "agents/instructions/yaawn-t.typescript.instructions.md": "typescript",
      });

      const plan = await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        selected,
      );

      expect(sorted(copyDestinations(plan.targets[0]))).toEqual(
        sorted([
          ".yaawn/instructions/yaawn-z.instructions.md",
          ".yaawn/skills/yaawn-a/SKILL.md",
          ...expectedNames.map(
            (name) => `.yaawn/instructions/${name}.instructions.md`,
          ),
        ]),
      );
    },
  );

  it("rejects a target directory symlinked outside the project", async () => {
    const fixture = await newFixture();
    const outside = await makeTempDir();
    await fs.symlink(outside, fixture.project(".github"));
    await writeFiles(fixture.packageRoot, {
      "github/ISSUE_TEMPLATE/yaawn-bug.md": "bug",
    });

    await expect(
      planSync(fixture.config, fixture.packageRoot, fixture.projectRoot, []),
    ).rejects.toBeInstanceOf(PathEscapeError);
  });
});

describe("applySync", () => {
  it("removes stale entries, copies the payload and keeps user files", async () => {
    const fixture = await newFixture();
    const plan = await planSync(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
      ["ts"],
    );

    const result = await applySync(plan);

    expect(result.targets[0]?.removed).toBe(2);
    expect(result.targets[0]?.copied).toBe(3);
    expect(
      await readText(
        fixture.project(".yaawn/instructions/yaawn-x.ts.instructions.md"),
      ),
    ).toBe("ts");
    expect(
      await readText(fixture.project(".yaawn/skills/my-skill/SKILL.md")),
    ).toBe("mine");
    expect(
      await readText(fixture.project(".yaawn/yaawn-definition-of-done.md")),
    ).toBe("custom dod");
    expect(
      await readText(fixture.project(".yaawn/yaawn-verification-commands.md")),
    ).toBe("seed commands");
    await expectMissing(fixture.project(".yaawn/skills/yaawn-old"));
    await expectMissing(
      fixture.project(".yaawn/instructions/yaawn-y.css.instructions.md"),
    );
  });

  it("installs a renamed file under its new name", async () => {
    const fixture = await newFixture({ gitignoreRename: true });
    await writeFiles(fixture.projectRoot, { ".yaawn/.gitignore": "stale" });

    await applySync(
      await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        [],
      ),
    );

    expect(await readText(fixture.project(".yaawn/.gitignore"))).toBe(
      "yaawn-settings.json\n",
    );
    await expectMissing(fixture.project(".yaawn/gitignore"));
  });

  it("seeds the nested metrics README once and never overwrites it on a later sync", async () => {
    const fixture = await newFixture({ metricsSeed: true });

    await applySync(
      await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        ["ts"],
      ),
    );

    expect(await readText(fixture.project(".yaawn/metrics/README.md"))).toBe(
      "seed metrics",
    );

    await writeFiles(fixture.projectRoot, {
      ".yaawn/metrics/README.md": "custom metrics",
    });
    await applySync(
      await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        ["ts"],
      ),
    );

    expect(await readText(fixture.project(".yaawn/metrics/README.md"))).toBe(
      "custom metrics",
    );
  });

  it("syncs the payload and the seeds into .yaawn without touching the settings file", async () => {
    const fixture = await newFixture({ gitignoreRename: true });
    await writeFiles(fixture.packageRoot, {
      "agents/yaawn-grilling.md": "grilling",
    });
    await writeFiles(fixture.projectRoot, {
      ".yaawn/yaawn-settings.json": '{"agent":"claude"}\n',
    });

    await applySync(
      await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        [],
      ),
    );

    expect(await readText(fixture.project(".yaawn/yaawn-grilling.md"))).toBe(
      "grilling",
    );
    expect(
      await readText(fixture.project(".yaawn/yaawn-definition-of-done.md")),
    ).toBe("custom dod");
    expect(
      await readText(fixture.project(".yaawn/yaawn-verification-commands.md")),
    ).toBe("seed commands");
    expect(await readText(fixture.project(".yaawn/.gitignore"))).toBe(
      "yaawn-settings.json\n",
    );
    expect(await readText(fixture.project(".yaawn/yaawn-settings.json"))).toBe(
      '{"agent":"claude"}\n',
    );
  });
});

describe("planUninstall", () => {
  it("lists the shipped entries, but no seed-only file, without changing the file system", async () => {
    const fixture = await newUninstallFixture();
    const before = await snapshot(fixture.projectRoot);

    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );

    expect(sorted(displays(plan))).toEqual(
      sorted([
        ".yaawn/instructions/yaawn-x.ts.instructions.md",
        ".yaawn/instructions/yaawn-y.css.instructions.md",
        ".yaawn/skills/yaawn-a",
        ".github/ISSUE_TEMPLATE/yaawn-bug.md",
      ]),
    );
    expect(isUninstallPlanEmpty(plan)).toBe(false);
    expect(plan.keptPlans).toBe(true);
    expect(await snapshot(fixture.projectRoot)).toEqual(before);
  });

  it("lists the entries of both .yaawn targets once, with the settings file but without the seeds", async () => {
    const fixture = await newUninstallFixture({ gitignoreRename: true });
    await writeFiles(fixture.packageRoot, {
      "agents/yaawn-grilling.md": "grilling",
    });
    await applySync(
      await planSync(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
        [],
      ),
    );
    await writeFiles(fixture.projectRoot, {
      ".yaawn/yaawn-settings.json": '{"agent":"claude"}\n',
    });

    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );

    expect(sorted(displays(plan))).toEqual(
      sorted([
        ".yaawn/yaawn-settings.json",
        ".yaawn/.gitignore",
        ".yaawn/yaawn-grilling.md",
        ".yaawn/instructions/yaawn-z.instructions.md",
        ".yaawn/skills/yaawn-a",
        ".github/ISSUE_TEMPLATE/yaawn-bug.md",
      ]),
    );
  });

  it("is empty for a project without yaawn", async () => {
    const fixture = await newFixture();

    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      await makeTempDir(),
    );

    expect(isUninstallPlanEmpty(plan)).toBe(true);
    expect(plan.keptPlans).toBe(false);
  });

  it("does not list the user's own persona files", async () => {
    const fixture = await newFixture();
    await writeFiles(fixture.packageRoot, {
      "agents/personas/yaawn-developer.md": "developer",
    });
    await writeFiles(fixture.projectRoot, {
      ".yaawn/personas/yaawn-developer.md": "developer",
      ".yaawn/personas/my-persona.md": "mine",
    });

    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );
    const result = await applyUninstall(plan);

    expect(displays(plan)).not.toContain(".yaawn/personas/my-persona.md");
    expect(result.removed).toContain(".yaawn/personas/yaawn-developer.md");
    await expectMissing(fixture.project(".yaawn/personas/yaawn-developer.md"));
    expect(
      await readText(fixture.project(".yaawn/personas/my-persona.md")),
    ).toBe("mine");
  });

  it("rejects a target directory symlinked outside the project and leaves it untouched", async () => {
    const fixture = await newFixture();
    const outside = await makeTempDir();
    await writeFiles(outside, { "ISSUE_TEMPLATE/yaawn-bug.md": "bug" });
    await fs.symlink(outside, fixture.project(".github"));
    await writeFiles(fixture.packageRoot, {
      "github/ISSUE_TEMPLATE/yaawn-bug.md": "bug",
    });

    await expect(
      planUninstall(fixture.config, fixture.packageRoot, fixture.projectRoot),
    ).rejects.toBeInstanceOf(PathEscapeError);
    expect(
      await readText(path.join(outside, "ISSUE_TEMPLATE", "yaawn-bug.md")),
    ).toBe("bug");
  });
});

describe("applyUninstall", () => {
  it("removes the shipped entries, prunes emptied directories and keeps user files", async () => {
    const fixture = await newUninstallFixture();
    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );

    const result = await applyUninstall(plan);

    expect(result.removed).toHaveLength(4);
    expect(result.keptPlans).toBe(true);
    expect(result.pruned).toEqual([".github/ISSUE_TEMPLATE"]);
    expect(
      await readText(fixture.project(".yaawn/yaawn-definition-of-done.md")),
    ).toBe("custom dod");
    expect(
      await readText(fixture.project(".yaawn/yaawn-verification-commands.md")),
    ).toBe("commands");
    expect(
      await readText(fixture.project(".yaawn/skills/my-skill/SKILL.md")),
    ).toBe("mine");
    expect(
      await readText(fixture.project(".yaawn/skills/yaawn-old/SKILL.md")),
    ).toBe("old");
    expect(
      await readText(
        fixture.project(".yaawn/instructions/my-rules.instructions.md"),
      ),
    ).toBe("my rules");
    expect(await readText(fixture.project(".yaawn/plans/issue-1.md"))).toBe(
      "plan",
    );
    for (const kept of [
      ".yaawn",
      ".yaawn/hooks",
      ".yaawn/skills",
      ".yaawn/instructions",
      ".github",
    ]) {
      expect((await fs.lstat(fixture.project(kept))).isDirectory()).toBe(true);
    }
    for (const gone of [...result.removed, ...result.pruned]) {
      await expectMissing(fixture.project(gone));
    }
  });

  it("removes a renamed file", async () => {
    const fixture = await newUninstallFixture({ gitignoreRename: true });
    await writeFiles(fixture.projectRoot, {
      ".yaawn/.gitignore": "yaawn-settings.json\n",
    });
    const plan = await planUninstall(
      fixture.config,
      fixture.packageRoot,
      fixture.projectRoot,
    );

    expect(displays(plan)).toContain(".yaawn/.gitignore");

    const result = await applyUninstall(plan);

    expect(result.removed).toContain(".yaawn/.gitignore");
    await expectMissing(fixture.project(".yaawn/.gitignore"));
    expect(await readText(fixture.project(".yaawn/plans/issue-1.md"))).toBe(
      "plan",
    );
  });

  it("keeps a directory standing in place of a renamed file", async () => {
    const fixture = await newUninstallFixture({ gitignoreRename: true });
    await writeFiles(fixture.projectRoot, {
      ".yaawn/.gitignore/mine.txt": "mine",
    });

    await applyUninstall(
      await planUninstall(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
      ),
    );

    expect(await readText(fixture.project(".yaawn/.gitignore/mine.txt"))).toBe(
      "mine",
    );
  });

  it("removes a symlinked entry without following it", async () => {
    const fixture = await newFixture();
    const outside = await makeTempDir();
    await writeFiles(outside, { "SKILL.md": "shared" });
    const link = fixture.project(".yaawn/skills/yaawn-a");
    await fs.symlink(outside, link);

    await applyUninstall(
      await planUninstall(
        fixture.config,
        fixture.packageRoot,
        fixture.projectRoot,
      ),
    );

    await expectMissing(link);
    expect(await readText(path.join(outside, "SKILL.md"))).toBe("shared");
  });
});

describe("planFileChanges and writeFileChanges", () => {
  function roleChange(
    projectRoot: string,
    fileName: string,
    content = `# ${fileName}\n`,
  ): FileChangeInput {
    return {
      fileName: `roles/${fileName}`,
      path: path.join(projectRoot, ".yaawn", "roles", fileName),
      content,
      added: 1,
      createOnly: true,
    };
  }

  it("creates the roles directory and writes each create-only change", async () => {
    const projectRoot = await makeTempDir();

    const planned = planFileChanges(projectRoot, [
      roleChange(projectRoot, "developer.role.md"),
    ]);
    const results = await writeFileChanges(projectRoot, planned);

    expect(planned).toEqual([
      {
        fileName: "roles/developer.role.md",
        destination: ".yaawn/roles/developer.role.md",
        content: "# developer.role.md\n",
        added: 1,
        createOnly: true,
      },
    ]);
    expect(results).toEqual([
      { fileName: "roles/developer.role.md", added: 1 },
    ]);
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
      ),
    ).toBe("# developer.role.md\n");
  });

  it("refuses a create-only change to an existing file before anything is written", async () => {
    const projectRoot = await makeTempDir();
    await writeFiles(projectRoot, { ".yaawn/roles/developer.role.md": "mine" });
    const changes = [
      roleChange(projectRoot, "tester.role.md"),
      roleChange(projectRoot, "developer.role.md"),
    ];

    expect(() => planFileChanges(projectRoot, changes)).toThrow(
      FileChangeConflictError,
    );
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
      ),
    ).toBe("mine");
    await expectMissing(
      path.join(projectRoot, ".yaawn", "roles", "tester.role.md"),
    );
  });

  it("refuses a create-only change to an existing directory", async () => {
    const projectRoot = await makeTempDir();
    await fs.mkdir(
      path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
      { recursive: true },
    );

    expect(() =>
      planFileChanges(projectRoot, [
        roleChange(projectRoot, "developer.role.md"),
      ]),
    ).toThrow(FileChangeConflictError);
  });

  it("names the clashing destination", async () => {
    const projectRoot = await makeTempDir();
    await writeFiles(projectRoot, { ".yaawn/roles/developer.role.md": "mine" });

    expect(() =>
      planFileChanges(projectRoot, [
        roleChange(projectRoot, "developer.role.md"),
      ]),
    ).toThrow("refusing to overwrite .yaawn/roles/developer.role.md");
  });

  it("refuses two changes to the same destination regardless of case", async () => {
    const projectRoot = await makeTempDir();
    const changes = [
      roleChange(projectRoot, "developer.role.md"),
      roleChange(projectRoot, "Developer.role.md"),
    ];

    expect(() => planFileChanges(projectRoot, changes)).toThrow(
      FileChangeConflictError,
    );
  });

  it("refuses a create-only file that appeared since planning and keeps it", async () => {
    const projectRoot = await makeTempDir();
    const planned = planFileChanges(projectRoot, [
      roleChange(projectRoot, "developer.role.md", "# Developer\n"),
    ]);
    await writeFiles(projectRoot, { ".yaawn/roles/developer.role.md": "mine" });

    await expect(writeFileChanges(projectRoot, planned)).rejects.toBeInstanceOf(
      FileChangeConflictError,
    );
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
      ),
    ).toBe("mine");
  });

  it("still overwrites a change that is not create-only", async () => {
    const projectRoot = await makeTempDir();
    await writeFiles(projectRoot, {
      ".yaawn/yaawn-definition-of-done.md": "# DoD\n",
    });
    const change = {
      fileName: "yaawn-definition-of-done.md",
      path: path.join(projectRoot, ".yaawn", "yaawn-definition-of-done.md"),
      content: "# DoD\n- [ ] Docs\n",
      added: 1,
    };

    const planned = planFileChanges(projectRoot, [change]);
    await writeFileChanges(projectRoot, planned);

    expect(planned[0]?.createOnly).toBe(false);
    expect(await readText(change.path)).toBe("# DoD\n- [ ] Docs\n");
  });

  it("rejects a change outside the project", async () => {
    const projectRoot = await makeTempDir();
    const outside = await makeTempDir();
    const change = {
      ...roleChange(projectRoot, "x.role.md"),
      path: path.join(outside, "x.role.md"),
    };

    expect(() => planFileChanges(projectRoot, [change])).toThrow(
      PathEscapeError,
    );
  });

  it("rejects a roles directory symlinked outside the project", async () => {
    const projectRoot = await makeTempDir();
    const outside = await makeTempDir();
    await fs.mkdir(path.join(projectRoot, ".yaawn"));
    await fs.symlink(outside, path.join(projectRoot, ".yaawn", "roles"));

    expect(() =>
      planFileChanges(projectRoot, [
        roleChange(projectRoot, "developer.role.md"),
      ]),
    ).toThrow(PathEscapeError);
    expect(await fs.readdir(outside)).toEqual([]);
  });
});

describe("install with role files", () => {
  it("writes the role files and leaves the legacy user roles file and existing roles untouched", async () => {
    const config = loadConfig(packageConfigRoot);
    const [packageRoot, projectRoot] = await Promise.all([
      makeTempDir(),
      makeTempDir(),
    ]);
    await writeFiles(packageRoot, {
      "yaawn/yaawn-definition-of-done.md": "seed dod",
    });
    await writeFiles(projectRoot, {
      ".yaawn/yaawn-user-roles.md": "# User Roles\n- Legacy\n",
      ".yaawn/roles/tester.role.md": "# Tester\n",
    });
    const changes: FileChangeInput[] = [
      {
        fileName: "roles/developer.role.md",
        path: path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
        content: "# Developer\n\n## Goals\n",
        added: 1,
        createOnly: true,
      },
    ];

    const plan = await planInstall(config, packageRoot, projectRoot, {
      languages: [],
      changes,
      projectNames: [],
    });
    const result = await applyInstall(config, plan);

    expect(plan.sync.targets.flatMap((target) => target.removals)).toEqual([]);
    expect(result.changes).toEqual([
      { fileName: "roles/developer.role.md", added: 1 },
    ]);
    expect(
      await readText(path.join(projectRoot, ".yaawn", "yaawn-user-roles.md")),
    ).toBe("# User Roles\n- Legacy\n");
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "roles", "tester.role.md"),
      ),
    ).toBe("# Tester\n");
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "roles", "developer.role.md"),
      ),
    ).toBe("# Developer\n\n## Goals\n");
    expect(
      await readText(
        path.join(projectRoot, ".yaawn", "yaawn-definition-of-done.md"),
      ),
    ).toBe("seed dod");
  });

  it("writes no roles directory without role changes", async () => {
    const config = loadConfig(packageConfigRoot);
    const [packageRoot, projectRoot] = await Promise.all([
      makeTempDir(),
      makeTempDir(),
    ]);
    await writeFiles(packageRoot, {
      "yaawn/yaawn-definition-of-done.md": "seed dod",
    });

    await applyInstall(
      config,
      await planInstall(config, packageRoot, projectRoot, {
        languages: [],
        changes: [],
        projectNames: [],
      }),
    );

    await expectMissing(path.join(projectRoot, ".yaawn", "roles"));
  });

  it("keeps the roles directory when the sync removes stale yaawn entries", async () => {
    const fixture = await newFixture();
    const base = fixture.config;
    const config = createConfig(base.settings, base.wizard, {
      syncTargets: base.tasks.syncTargets.map((target) =>
        target.source === "yaawn"
          ? { ...target, removeFirst: ["yaawn-*"] }
          : target,
      ),
    });
    await writeFiles(fixture.projectRoot, {
      ".yaawn/yaawn-stale.md": "stale",
      ".yaawn/roles/developer.role.md": "# Developer\n",
    });

    const plan = await planSync(
      config,
      fixture.packageRoot,
      fixture.projectRoot,
      [],
    );
    await applySync(plan);

    expect(plan.targets[1]?.removals).toEqual([".yaawn/yaawn-stale.md"]);
    expect(
      await readText(fixture.project(".yaawn/roles/developer.role.md")),
    ).toBe("# Developer\n");
  });
});
