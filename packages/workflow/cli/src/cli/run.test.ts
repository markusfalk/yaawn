import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  AGENT_VIBE,
  CHOICE_NO,
  CONFIG_DIR,
  fill,
  INSTALL_TASKS_FILE,
  isAgent,
  loadConfig,
  type Messages,
  SETTINGS_FILE,
  WIZARD_FILE,
} from "../config/index.js";
import {
  type Mode,
  MODE_INSTALL,
  MODE_UNINSTALL,
  type Output,
  type OwlInput,
  Renderer,
} from "../display/index.js";
import type { CheckboxChoice, Prompts, SelectChoice } from "../wizard/index.js";
import {
  EXIT_ERROR,
  EXIT_INTERRUPTED,
  EXIT_OK,
  fallbackMissingPackageRoot,
  helpText,
  parseArgs,
  run,
  versionText,
} from "./index.js";

const realPackageRoot = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE_VERSION = "9.8.7";
const SETTINGS_PATH = ".yaawn/yaawn-settings.json";

/** The shipped entries uninstall removes. */
const shippedEntries = [
  ".yaawn/skills/yaawn-a",
  ".yaawn/instructions/yaawn-x.ts.instructions.md",
  ".yaawn/instructions/yaawn-y.css.instructions.md",
  ".github/ISSUE_TEMPLATE/yaawn-bug.md",
];

/** The seed-only files: installed once, kept by uninstall. */
const seededEntries = [
  ".yaawn/yaawn-definition-of-done.md",
  ".yaawn/yaawn-verification-commands.md",
];

const ownFiles = [
  ".agents/skills/my-skill/SKILL.md",
  ".agents/instructions/my.instructions.md",
  ".github/ISSUE_TEMPLATE/bug.md",
  ".yaawn/plans/42/plan.md",
  "AGENTS.md",
  ".claude/CLAUDE.md",
];

const CANCEL = "cancel";

/** The owl poses from owl.md as the static owl prints them: one line per row, with the welcome speech bubble. */
const SPEECH_TEXT = "Let me help you setup yaawn.";
const OWL_EYES_OPEN = `,___,    ╭${"─".repeat(SPEECH_TEXT.length + 2)}╮\n(◉,◉)   < ${SPEECH_TEXT}  │\n(   )    ╰${"─".repeat(SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;
const LOVE_SPEECH_TEXT = "All done. Happy coding!";
const OWL_IN_LOVE = `,___,    ╭${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╮\n(♥,♥)   < ${LOVE_SPEECH_TEXT}  │\n(   )    ╰${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;
const OWL_SHOCKED = ',___,\n(x,x)\n(   )\n-"-"-\n';

/** What the fake terminal answers; a question without an answer fails the run. */
interface Script {
  readonly prompts?: Prompts;
  readonly mode?: Mode | typeof CANCEL;
  readonly confirm?: boolean | typeof CANCEL;
  readonly terminal?: boolean;
}

interface RunOutcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly asked: readonly string[];
}

class TextSink extends Writable {
  text = "";

  override _write(
    chunk: unknown,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ): void {
    this.text += String(chunk);
    done();
  }
}

function cancellation(): Error {
  return Object.assign(new Error("cancelled"), { name: "ExitPromptError" });
}

function scripted<T>(
  answer: T | typeof CANCEL | undefined,
  question: string,
): Promise<T> {
  if (answer === undefined) {
    return Promise.reject(new Error(`unexpected ${question} question`));
  }
  return answer === CANCEL
    ? Promise.reject(cancellation())
    : Promise.resolve(answer);
}

/** Answers the mode menu and the uninstall confirmation from the script instead of the terminal. */
class ScriptedRenderer extends Renderer {
  constructor(
    messages: Messages,
    brandColor: string,
    output: Output,
    input: OwlInput,
    env: NodeJS.ProcessEnv,
    private readonly script: Script,
    private readonly asked: string[],
  ) {
    super(messages, brandColor, output, input, env);
  }

  override chooseMode(): Promise<Mode> {
    this.asked.push("mode");
    this.startOwl();
    return scripted(this.script.mode, "mode");
  }

  override confirmUninstall(entries: readonly string[]): Promise<boolean> {
    this.asked.push(`confirm: ${entries.join(", ")}`);
    return scripted(this.script.confirm, "confirm");
  }
}

function firstChoice<Value>(choices: readonly SelectChoice<Value>[]): Value {
  const choice = choices[0];
  if (choice === undefined) {
    throw new Error("select without choices");
  }
  return choice.value;
}

/** Accepts every preselection, checks every language and submits every list empty. */
const acceptingPrompts: Prompts = {
  select: async <Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }) => config.default ?? firstChoice(config.choices),
  input: async () => "",
  checkbox: async <Value>(config: {
    choices: readonly CheckboxChoice<Value>[];
  }) =>
    config.choices
      .filter((choice) => choice.checked || !isAgent(choice.value))
      .map((choice) => choice.value),
};

const cancellingPrompts: Prompts = {
  select: () => Promise.reject(cancellation()),
  input: () => Promise.reject(cancellation()),
  checkbox: () => Promise.reject(cancellation()),
};

class Harness {
  constructor(
    readonly packageRoot: string,
    readonly projectRoot: string,
  ) {}

  async run(args: readonly string[], script: Script = {}): Promise<RunOutcome> {
    const stdout = new TextSink();
    const stderr = new TextSink();
    const asked: string[] = [];
    const code = await run(["--package-root", this.packageRoot, ...args], {
      stdin: Readable.from([]),
      stdout: stdout as unknown as Output,
      stderr,
      // ACCESSIBLE keeps the owl static, so the output is deterministic.
      env: { INIT_CWD: this.projectRoot, ACCESSIBLE: "1" },
      cwd: () => path.join(this.projectRoot, "unused"),
      isTTY: () => script.terminal ?? true,
      prompts: script.prompts ?? acceptingPrompts,
      createUi: (messages, brandColor, output, input, env) =>
        new ScriptedRenderer(
          messages,
          brandColor,
          output,
          input,
          env,
          script,
          asked,
        ),
    });
    return { code, stdout: stdout.text, stderr: stderr.text, asked };
  }

  messages(): Messages {
    return loadConfig(this.packageRoot).wizard.messages;
  }

  project(relative: string): string {
    return path.join(this.projectRoot, ...relative.split("/"));
  }

  async writeProjectFile(relative: string, content: string): Promise<void> {
    await writeFile(this.project(relative), content);
  }

  async installWithOwnFiles(): Promise<void> {
    expect((await this.run([])).code).toBe(EXIT_OK);
    for (const relative of ownFiles) {
      await this.writeProjectFile(relative, "mine");
    }
  }

  async savedSettings(): Promise<{ agent: string }> {
    return JSON.parse(
      await fs.readFile(this.project(SETTINGS_PATH), "utf8"),
    ) as { agent: string };
  }

  async savedSettingsText(): Promise<string> {
    return fs.readFile(this.project(SETTINGS_PATH), "utf8");
  }

  async expectExists(relatives: readonly string[]): Promise<void> {
    for (const relative of relatives) {
      await expect(fs.lstat(this.project(relative))).resolves.toBeDefined();
    }
  }

  async expectRemoved(relatives: readonly string[]): Promise<void> {
    for (const relative of relatives) {
      await expect(fs.lstat(this.project(relative))).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
  }

  async expectProjectEmpty(): Promise<void> {
    expect(await fs.readdir(this.projectRoot)).toEqual([]);
  }

  async expectLink(relative: string, target: string): Promise<void> {
    expect(await fs.readlink(this.project(relative))).toBe(target);
  }

  async readProjectFile(relative: string): Promise<string> {
    return fs.readFile(this.project(relative), "utf8");
  }
}

async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-cli-")),
  );
  tempDirs.push(dir);
  return dir;
}

async function newHarness(): Promise<Harness> {
  const [packageRoot, projectRoot] = await Promise.all([
    makeTempDir(),
    makeTempDir(),
  ]);
  for (const name of [SETTINGS_FILE, WIZARD_FILE, INSTALL_TASKS_FILE]) {
    await writeFile(
      path.join(packageRoot, CONFIG_DIR, name),
      await fs.readFile(path.join(realPackageRoot, CONFIG_DIR, name), "utf8"),
    );
  }
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      name: "@yaawn/workflow",
      version: FIXTURE_VERSION,
    }),
    "agents/skills/yaawn-a/SKILL.md": "skill",
    "agents/instructions/yaawn-x.ts.instructions.md": "ts",
    "agents/instructions/yaawn-y.css.instructions.md": "css",
    "yaawn/yaawn-definition-of-done.md": "# Done\n",
    "yaawn/yaawn-verification-commands.md": "# Commands\n",
    "github/ISSUE_TEMPLATE/yaawn-bug.md": "bug",
  };
  for (const [relative, content] of Object.entries(files)) {
    await writeFile(path.join(packageRoot, ...relative.split("/")), content);
  }
  return new Harness(packageRoot, projectRoot);
}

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

describe("run: help and version", () => {
  it.each(["-h", "--help"])(
    "prints the help for %s and writes nothing",
    async (flag) => {
      const outcome = await harness.run([flag]);

      expect(outcome.code).toBe(EXIT_OK);
      expect(outcome.stdout).toBe(
        `${helpText(harness.messages(), FIXTURE_VERSION)}\n`,
      );
      expect(outcome.stdout).toContain(
        "passing verification opens a pull request (default yes; saved in",
      );
      expect(outcome.stdout).toContain(".yaawn/yaawn-settings.json");
      await harness.expectProjectEmpty();
    },
  );

  it.each(["-v", "--version"])("prints the version for %s", async (flag) => {
    const outcome = await harness.run([flag]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toBe(
      `${versionText(harness.messages(), FIXTURE_VERSION)}\n`,
    );
  });
});

describe("run: process contract", () => {
  it("stops without a terminal and writes nothing", async () => {
    const outcome = await harness.run([], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(harness.messages().noTerminal);
    await harness.expectProjectEmpty();
  });

  it.each(["--yes", "-y"])(
    "rejects the removed %s flag as a usage error and writes nothing",
    async (flag) => {
      const outcome = await harness.run([flag]);

      expect(outcome.code).toBe(EXIT_ERROR);
      expect(outcome.stderr).toContain(flag);
      await harness.expectProjectEmpty();
    },
  );

  it("ignores other unknown flags", async () => {
    const outcome = await harness.run(["--unknown-flag"]);

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectExists(shippedEntries);
  });

  it("names the file and field of an invalid config and writes nothing", async () => {
    const settings = path.join(harness.packageRoot, CONFIG_DIR, SETTINGS_FILE);
    await fs.writeFile(
      settings,
      (await fs.readFile(settings, "utf8")).replace('"#0096ff"', '"blue"'),
    );

    const outcome = await harness.run([]);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toContain(SETTINGS_FILE);
    expect(outcome.stderr).toContain("brandColor");
    await harness.expectProjectEmpty();
  });

  it.each([["--package-root"], ["--package-root="]])(
    "fails on %s without a value",
    async (flag) => {
      const stderr = new TextSink();

      const code = await run([flag], {
        stdin: Readable.from([]),
        stdout: new TextSink() as unknown as Output,
        stderr,
        env: { INIT_CWD: harness.projectRoot },
        cwd: () => harness.projectRoot,
        isTTY: () => true,
      });

      expect(code).toBe(EXIT_ERROR);
      expect(stderr.text).toBe(`${fallbackMissingPackageRoot}\n`);
      await harness.expectProjectEmpty();
    },
  );

  it("exits 130 and writes nothing when a wizard prompt is cancelled with Ctrl+C", async () => {
    const outcome = await harness.run([], { prompts: cancellingPrompts });

    expect(outcome.code).toBe(EXIT_INTERRUPTED);
    expect(outcome.stderr).toContain(harness.messages().installCancelled);
    await harness.expectProjectEmpty();
  });

  it("shows no final owl face when a wizard prompt is cancelled with Ctrl+C", async () => {
    const outcome = await harness.run([], { prompts: cancellingPrompts });

    expect(outcome.stdout).not.toMatch(/\((♥,♥|x,x)\)/);
  });

  it("fails closed with one line and writes nothing when a prompt fails", async () => {
    const failing: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("boom")),
    };

    const outcome = await harness.run([], { prompts: failing });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toBe(
      `${fill(harness.messages().installFailed, { error: "boom" })}\n`,
    );
    await harness.expectProjectEmpty();
  });

  it("shows the shocked owl when a prompt fails", async () => {
    const failing: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("boom")),
    };

    const outcome = await harness.run([], { prompts: failing });

    expect(outcome.stdout).toContain(OWL_SHOCKED);
  });
});

/** Accepts every preselection like acceptingPrompts, but answers the pull-request question with no. */
const decliningPullRequestPrompts: Prompts = {
  ...acceptingPrompts,
  select: async <Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }) =>
    config.choices.find((choice) => choice.value === CHOICE_NO)?.value ??
    config.default ??
    firstChoice(config.choices),
};

describe("run: pull request choice", () => {
  it.each<[string, string | undefined, string]>([
    [
      "default yes",
      undefined,
      '{"agent":"copilot","verificationOpensPullRequest":true}\n',
    ],
    [
      "previous no kept",
      '{"agent":"claude","verificationOpensPullRequest":false}',
      '{"agent":"claude","verificationOpensPullRequest":false}\n',
    ],
    [
      "previous yes kept",
      '{"verificationOpensPullRequest":true}',
      '{"agent":"copilot","verificationOpensPullRequest":true}\n',
    ],
    [
      "non-boolean previous falls back to yes",
      '{"agent":"vibe","verificationOpensPullRequest":"false"}',
      '{"agent":"vibe","verificationOpensPullRequest":true}\n',
    ],
    [
      "unknown keys dropped",
      '{"agent":"claude","verificationOpensPullRequest":false,"extra":1}',
      '{"agent":"claude","verificationOpensPullRequest":false}\n',
    ],
  ])("saves the choice: %s", async (_name, previous, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(expected);
  });

  it("saves no when the user declines, keeping the agent", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      '{"agent":"claude","verificationOpensPullRequest":true}',
    );

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: decliningPullRequestPrompts,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      '{"agent":"claude","verificationOpensPullRequest":false}\n',
    );
  });

  it("keeps the saved choice when --agent changes the agent", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      '{"agent":"claude","verificationOpensPullRequest":false}',
    );

    const outcome = await harness.run(["--agent", "vibe"], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      '{"agent":"vibe","verificationOpensPullRequest":false}\n',
    );
  });
});

describe("run: agent selection", () => {
  it.each<[string, string | undefined, string[], string]>([
    ["default copilot", undefined, [], AGENT_COPILOT],
    ["flag claude", undefined, ["--agent", "claude"], AGENT_CLAUDE],
    ["flag with equals", undefined, ["--agent=claude"], AGENT_CLAUDE],
    ["previous kept", '{"agent":"vibe"}', [], AGENT_VIBE],
    [
      "flag overrides previous",
      '{"agent":"claude"}',
      ["--agent", "copilot"],
      AGENT_COPILOT,
    ],
    ["broken previous falls back", '{"agent":"vim"}', [], AGENT_COPILOT],
  ])("saves the agent: %s", async (_name, previous, args, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run(args, { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect((await harness.savedSettings()).agent).toBe(expected);
  });

  it("preselects the linked agent over the saved one", async () => {
    expect((await harness.run(["--agent", "claude"])).code).toBe(EXIT_OK);
    await harness.writeProjectFile(SETTINGS_PATH, '{"agent":"vibe"}');

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettings()).toEqual({
      agent: AGENT_CLAUDE,
      verificationOpensPullRequest: true,
    });
  });

  it("links every checked agent and saves the overnight one", async () => {
    const prompts: Prompts = {
      ...acceptingPrompts,
      select: async <Value>(config: {
        choices: readonly SelectChoice<Value>[];
        default?: Value;
      }) =>
        config.choices.find((choice) => choice.value === AGENT_CLAUDE)?.value ??
        (config.default as Value),
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) =>
        config.choices
          .filter((choice) => choice.value !== AGENT_VIBE)
          .map((choice) => choice.value),
    };

    const outcome = await harness.run([], { prompts });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectLink(".github/skills", "../.yaawn/skills");
    await harness.expectLink(
      ".claude/rules/yaawn",
      "../../.yaawn/instructions",
    );
    await harness.expectRemoved([".vibe"]);
    expect((await harness.savedSettings()).agent).toBe(AGENT_CLAUDE);
  });

  it("keeps the links of every agent still linked on a re-run", async () => {
    const checkAll: Prompts = {
      ...acceptingPrompts,
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) => config.choices.map((choice) => choice.value),
    };
    expect((await harness.run([], { prompts: checkAll })).code).toBe(EXIT_OK);

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectLink(".github/skills", "../.yaawn/skills");
    await harness.expectLink(
      ".claude/rules/yaawn",
      "../../.yaawn/instructions",
    );
    expect(await harness.readProjectFile(".vibe/config.toml")).toContain(
      ".yaawn/skills",
    );
    expect((await harness.savedSettings()).agent).toBe(AGENT_COPILOT);
  });

  it.each([
    [["--agent", "vim"]],
    [["--agent=Claude"]],
    [["--agent"]],
    [["--agent", "copilot,claude"]],
    [["--agent", "vim", "--agent", "claude"]],
  ])(
    "rejects the unknown agent in %j without echoing it or writing",
    async (args) => {
      const outcome = await harness.run(args);

      expect(outcome.code).toBe(EXIT_ERROR);
      expect(outcome.stderr).toContain(
        fill(harness.messages().invalidAgent, {
          agents: "copilot, claude, vibe",
        }),
      );
      expect(outcome.stderr).not.toContain("vim");
      await harness.expectProjectEmpty();
    },
  );
});

describe("parseArgs", () => {
  it("reads a valid --agent value", () => {
    expect(parseArgs(["--agent", "claude"])).toMatchObject({
      agent: AGENT_CLAUDE,
      invalidAgent: false,
    });
  });

  it("leaves the agent unset without --agent", () => {
    expect(parseArgs([])).toMatchObject({
      agent: undefined,
      invalidAgent: false,
    });
  });

  it("flags an invalid --agent value", () => {
    expect(parseArgs(["--agent", "rm -rf /"])).toMatchObject({
      agent: undefined,
      invalidAgent: true,
    });
  });

  it("records the removed --yes flag", () => {
    expect(parseArgs(["-y", "--agent", "claude"])).toMatchObject({
      removedFlag: "-y",
      agent: AGENT_CLAUDE,
    });
  });
});

describe("run: install", () => {
  it("installs the payload to .yaawn and links only the chosen agent", async () => {
    const copilot = await harness.run([]);

    expect(copilot.code).toBe(EXIT_OK);
    expect(copilot.asked).toEqual([]);
    await harness.expectExists([...shippedEntries, ...seededEntries]);
    await harness.expectRemoved([".agents", ".claude", ".vibe"]);
    await harness.expectLink(".github/skills", "../.yaawn/skills");
    await harness.expectLink(
      ".github/instructions/yaawn",
      "../../.yaawn/instructions",
    );
    expect(copilot.stdout).toContain(
      fill(harness.messages().linkCreated, {
        path: ".github/skills",
        target: "../.yaawn/skills",
      }),
    );
    expect(
      copilot.stdout.split(
        fill(harness.messages().synced, { target: ".yaawn" }),
      ).length - 1,
    ).toBe(1);
    expect(copilot.stdout).toContain(
      fill(harness.messages().synced, { target: ".github" }),
    );
    expect(copilot.stdout).not.toMatch(/Synced (agents|yaawn|github)\//);

    const claude = await harness.run(["--agent", "claude"], {
      mode: MODE_INSTALL,
    });

    expect(claude.code).toBe(EXIT_OK);
    expect(claude.asked).toEqual(["mode"]);
    await harness.expectLink(
      ".claude/rules/yaawn",
      "../../.yaawn/instructions",
    );
    await harness.expectLink(
      ".claude/skills/yaawn-a",
      "../../.yaawn/skills/yaawn-a",
    );
    await harness.expectRemoved([
      ".github/skills",
      ".github/instructions",
      ".vibe",
    ]);
  });

  it("leaves the project's own files byte-identical", async () => {
    const own: Record<string, string> = {
      "AGENTS.md": "# Team rules\n",
      ".claude/CLAUDE.md": "@../AGENTS.md\n",
      ".vscode/settings.json": "{}\n",
      ".agents/skills/my-skill/SKILL.md": "mine",
      ".agents/instructions/my.instructions.md": "mine",
    };
    for (const [relative, content] of Object.entries(own)) {
      await harness.writeProjectFile(relative, content);
    }

    for (const [index, agent] of [
      AGENT_COPILOT,
      AGENT_CLAUDE,
      AGENT_VIBE,
    ].entries()) {
      const outcome = await harness.run(
        ["--agent", agent],
        index === 0 ? {} : { mode: MODE_INSTALL },
      );

      expect(outcome.code).toBe(EXIT_OK);
      for (const [relative, content] of Object.entries(own)) {
        expect(await harness.readProjectFile(relative)).toBe(content);
      }
    }
    expect(await fs.readdir(harness.project(".agents"))).toEqual([
      "instructions",
      "skills",
    ]);
  });

  it("removes the links of the previously chosen agent", async () => {
    expect((await harness.run(["--agent", "claude"])).code).toBe(EXIT_OK);

    const outcome = await harness.run(["--agent", "copilot"], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved([".claude"]);
    await harness.expectLink(".github/skills", "../.yaawn/skills");
  });

  it("changes nothing on a second run with the same answers", async () => {
    expect((await harness.run(["--agent", "claude"])).code).toBe(EXIT_OK);
    const before = await snapshot(harness.projectRoot);

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await snapshot(harness.projectRoot)).toEqual(before);
  });

  it("finishes the install and then fails after reporting a failed link", async () => {
    await harness.writeProjectFile(".claude", "not a folder");

    const outcome = await harness.run(["--agent", "claude"]);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toContain(
      "ln -s ../../.yaawn/instructions .claude/rules/yaawn",
    );
    expect(outcome.stdout + outcome.stderr).toContain(
      fill(harness.messages().linksFailed, { count: "" }).trim(),
    );
    expect((await harness.savedSettings()).agent).toBe(AGENT_CLAUDE);
  });

  it("fails after reporting a taken link path with its ln -s command", async () => {
    await harness.writeProjectFile(
      ".claude/skills/yaawn-a",
      "the project's own file",
    );

    const outcome = await harness.run(["--agent", "claude"]);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toContain(
      "ln -s ../../.yaawn/skills/yaawn-a .claude/skills/yaawn-a",
    );
    await harness.expectLink(
      ".claude/rules/yaawn",
      "../../.yaawn/instructions",
    );
    expect(await harness.readProjectFile(".claude/skills/yaawn-a")).toBe(
      "the project's own file",
    );
  });

  it("shows the shocked owl at the summary of a failed install", async () => {
    await harness.writeProjectFile(".claude", "not a folder");

    const outcome = await harness.run(["--agent", "claude"]);

    expect(outcome.stdout).toContain(OWL_SHOCKED);
  });

  it("shows the owl with open eyes before the welcome", async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout.startsWith(OWL_EYES_OPEN)).toBe(true);
    expect(outcome.stdout).toContain(OWL_EYES_OPEN);
  });

  it("shows the welcome speech bubble next to the owl", async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain("Let me help you setup yaawn.");
  });

  it("shows the owl in love at the summary of a successful install", async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain(OWL_IN_LOVE);
  });

  it("shows the love speech bubble next to the in-love owl", async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain("All done. Happy coding!");
  });

  it("adds the Vibe skill path without touching AGENTS.md", async () => {
    await harness.writeProjectFile("AGENTS.md", "# Team rules\n");

    const outcome = await harness.run(["--agent", "vibe"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.readProjectFile("AGENTS.md")).toBe("# Team rules\n");
    expect(await harness.readProjectFile(".vibe/config.toml")).toBe(
      'skill_paths = [".yaawn/skills"]\n',
    );
    await harness.expectRemoved([
      ".github/skills",
      ".github/instructions",
      ".claude",
      ".vibe/skills",
    ]);
  });

  it("asks for the mode when yaawn is installed and installs again", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.asked).toEqual(["mode"]);
    await harness.expectExists([...shippedEntries, ...ownFiles]);
  });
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

  it("removes only the Vibe skill path and keeps the other keys", async () => {
    await harness.installWithOwnFiles();
    await harness.writeProjectFile(".vibe/config.toml", 'model = "x"\n');
    expect(
      (await harness.run(["--agent", "vibe"], { mode: MODE_INSTALL })).code,
    ).toBe(EXIT_OK);

    const outcome = await harness.run(["--uninstall"], { confirm: true });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved([
      ".github/skills",
      ".github/instructions",
      SETTINGS_PATH,
    ]);
    await harness.expectExists(ownFiles);
    expect(await harness.readProjectFile(".vibe/config.toml")).toBe(
      'model = "x"\n',
    );
  });
});

/** Every path below root with its link target or file content, to compare two runs. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const entries: Record<string, string> = {};
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(root, full);
      if (entry.isSymbolicLink()) {
        entries[relative] = `-> ${await fs.readlink(full)}`;
      } else if (entry.isDirectory()) {
        entries[relative] = "dir";
        await walk(full);
      } else {
        entries[relative] = await fs.readFile(full, "utf8");
      }
    }
  };
  await walk(root);
  return entries;
}
