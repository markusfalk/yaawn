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
  /** The width stdout reports; unknown when omitted. */
  readonly columns?: number;
  /** Whether stdout is a terminal that supports colours. */
  readonly colors?: boolean;
  readonly env?: Readonly<Record<string, string>>;
}

interface RunOutcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly asked: readonly string[];
}

class TextSink extends Writable {
  text = "";
  readonly columns: number | undefined;
  readonly isTTY: boolean | undefined;
  private readonly colors: boolean;

  constructor(script: Script = {}) {
    super();
    this.columns = script.columns;
    this.isTTY = script.colors;
    this.colors = script.colors === true;
  }

  hasColors(): boolean {
    return this.colors;
  }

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

/** Answers the metrics issue picker with its last option, Quit. */
const quittingPicker: Prompts = {
  ...acceptingPrompts,
  select: async <Value>(config: { choices: readonly SelectChoice<Value>[] }) => {
    const quit = config.choices.at(-1);
    if (quit === undefined) {
      throw new Error("select without choices");
    }
    return quit.value;
  },
};

class Harness {
  constructor(
    readonly packageRoot: string,
    readonly projectRoot: string,
  ) {}

  async run(args: readonly string[], script: Script = {}): Promise<RunOutcome> {
    const stdout = new TextSink(script);
    const stderr = new TextSink();
    const asked: string[] = [];
    const code = await run(["--package-root", this.packageRoot, ...args], {
      stdin: Readable.from([]),
      stdout: stdout as unknown as Output,
      stderr,
      // ACCESSIBLE keeps the owl static, so the output is deterministic.
      env: { INIT_CWD: this.projectRoot, ACCESSIBLE: "1", ...script.env },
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

const METRICS_LOG = ".yaawn/metrics/yaawn-runs.jsonl";

/** One logged implement-plan run with the given sessions. */
function runLine(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({
    timestamp: "2026-11-06T08:12:44.123Z",
    issue: 106,
    state: "done",
    agent: "copilot",
    worktree: "/path/yaawn-106-slug",
    branch: "yaawn/106",
    sessions: [],
    ...fields,
  });
}

describe("run: metrics", () => {
  it("prints the trend of a single done run in a terminal", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        sessions: [
          {
            session: "overnight-session-1",
            usage: {
              mainAgent: {
                inputTokens: 54763,
                cachedTokens: 44642,
                outputTokens: 155,
              },
              subagents: {
                inputTokens: 4529,
                cachedTokens: 0,
                outputTokens: 5,
              },
            },
            peakContext: { tokens: 31200, kind: "peak" },
          },
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("59.5k");
    expect(outcome.stdout).toContain("nothing to compare yet");
  });

  it.each([
    ["a log with token data", `${usageRunLine(106)}\n`],
    ["an empty log", "\n"],
    ["a missing log", undefined],
  ])("stops without a terminal and prints no report for %s", async (_name, content) => {
    if (content !== undefined) {
      await harness.writeProjectFile(METRICS_LOG, content);
    }
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      terminal: false,
      prompts: scriptedPicker([], calls),
    });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe(`${harness.messages().metricsNoTerminal}\n`);
    expect(calls).toHaveLength(0);
  });

  it("checks for a terminal before reading the limit setting", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    await harness.writeProjectFile(SETTINGS_PATH, "not json");

    const outcome = await harness.run(["metrics"], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe(`${harness.messages().metricsNoTerminal}\n`);
  });

  it.each([
    [["metrics", "--help"]],
    [["metrics", "extra"]],
    [["metrics", "-y"]],
    [["metrics", "metrics"]],
  ])(
    "rejects the extra argument in %j with a how-to-run hint",
    async (args) => {
      const outcome = await harness.run(args, { terminal: false });

      expect(outcome.code).toBe(EXIT_ERROR);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr).toBe(`${harness.messages().metricsUsage}\n`);
      expect(outcome.stderr).toContain("npx @yaawn/workflow metrics");
      await harness.expectProjectEmpty();
    },
  );

  it("keeps today's behavior when metrics is not the first argument", async () => {
    const outcome = await harness.run(["--help", "metrics"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toBe(
      `${helpText(harness.messages(), FIXTURE_VERSION)}\n`,
    );
  });

  it("lists the metrics command in the help", async () => {
    const outcome = await harness.run(["--help"]);

    expect(outcome.stdout).toContain("npx @yaawn/workflow metrics");
  });
});

/** A done run of the given issue with one session of valid token usage. */
function usageRunLine(issue: number, fields: Readonly<Record<string, unknown>> = {}): string {
  return runLine({
    issue,
    sessions: [
      {
        session: "overnight-session-1",
        usage: { allAgents: { inputTokens: 2000, cachedTokens: 500, outputTokens: 100 } },
        peakContext: null,
      },
    ],
    ...fields,
  });
}

describe("run: metrics log reader", () => {
  it.each([
    ["a missing log", undefined],
    ["an empty log", "\n  \n"],
  ])("hints to run /yaawn-implement-plan first in a terminal and shows no picker for %s", async (_name, content) => {
    if (content !== undefined) {
      await harness.writeProjectFile(METRICS_LOG, content);
    }
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([], calls) });

    expect(calls).toHaveLength(0);
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
    expect(outcome.stdout).toContain("/yaawn-implement-plan");
  });

  it("refuses a symlinked log with an error and prints nothing", async () => {
    await harness.writeProjectFile("elsewhere.jsonl", `${usageRunLine(106)}\n`);
    await fs.mkdir(path.join(harness.projectRoot, path.dirname(METRICS_LOG)), { recursive: true });
    await fs.symlink(
      path.join(harness.projectRoot, "elsewhere.jsonl"),
      path.join(harness.projectRoot, METRICS_LOG),
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain(".yaawn/metrics/yaawn-runs.jsonl");
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("refuses a log that is a folder with an error and prints nothing", async () => {
    await fs.mkdir(path.join(harness.projectRoot, METRICS_LOG), { recursive: true });

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("reads every issue's own log next to the shared one and names their unreadable lines", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    await harness.writeProjectFile(
      ".yaawn/metrics/runs/yaawn-115.jsonl",
      `${usageRunLine(115)}\nnot json\n`,
    );
    await harness.writeProjectFile(".yaawn/metrics/runs/notes.jsonl", `${usageRunLine(301)}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("#115");
    expect(outcome.stdout).not.toContain("#301");
    expect(outcome.stdout).toContain("Unreadable lines: 1 (line numbers: yaawn-115.jsonl:2)");
  });

  it("refuses an issue-log folder that is a symbolic link", async () => {
    const outside = path.join(harness.projectRoot, "outside");
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(outside, "yaawn-115.jsonl"), `${usageRunLine(115)}\n`);
    await fs.mkdir(path.join(harness.projectRoot, ".yaawn", "metrics"), { recursive: true });
    await fs.symlink(outside, path.join(harness.projectRoot, ".yaawn", "metrics", "runs"));

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("skips unreadable lines and reports the readable runs", async () => {
    const lines = [
      "not json",
      "[1,2,3]",
      usageRunLine(201, { timestamp: "yesterday" }),
      usageRunLine(202, { state: "running" }),
      usageRunLine(203, { sessions: "none" }),
      usageRunLine(204, { worktree: "x".repeat(1024 * 1024) }),
      "",
      usageRunLine(106),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("2.1k");
    expect(outcome.stdout).toContain("Unreadable lines: 6 (line numbers: 1, 2, 3, 4, 5, 6)");
    for (const issue of [201, 202, 203, 204]) {
      expect(outcome.stdout).not.toContain(`#${issue}`);
    }
  });

  it.each([
    ["a negative count", { allAgents: { inputTokens: -1, cachedTokens: 0, outputTokens: 1 } }],
    ["a decimal count", { allAgents: { inputTokens: 1.5, cachedTokens: 0, outputTokens: 1 } }],
    ["a string count", { allAgents: { inputTokens: "10", cachedTokens: 0, outputTokens: 1 } }],
    [
      "a count beyond the safe integers",
      { allAgents: { inputTokens: Number.MAX_SAFE_INTEGER + 1, cachedTokens: 0, outputTokens: 1 } },
    ],
    ["more cached than input", { allAgents: { inputTokens: 10, cachedTokens: 11, outputTokens: 1 } }],
    [
      "a main agent without subagents",
      { mainAgent: { inputTokens: 10, cachedTokens: 0, outputTokens: 1 } },
    ],
    [
      "an invalid subagent count",
      {
        mainAgent: { inputTokens: 10, cachedTokens: 0, outputTokens: 1 },
        subagents: { inputTokens: 10, cachedTokens: 20, outputTokens: 1 },
      },
    ],
  ])("counts usage with %s as missing", async (_name, usage) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ sessions: [{ session: "overnight-session-1", usage, peakContext: null }] })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
  });

  it("counts usage with an infinite count as missing", async () => {
    // JSON.stringify writes Infinity as null, so the overflowing literal goes into the raw line.
    const line = runLine({
      sessions: [
        {
          session: "overnight-session-1",
          usage: { allAgents: { inputTokens: 0, cachedTokens: 0, outputTokens: 1 } },
          peakContext: null,
        },
      ],
    }).replace('"inputTokens":0', '"inputTokens":1e999');
    await harness.writeProjectFile(METRICS_LOG, `${line}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
  });
});

/** A logged session with the given label and token usage for all agents together. */
function usageSession(
  label: string,
  inputTokens: number,
  cachedTokens = 0,
  outputTokens = 0,
): Readonly<Record<string, unknown>> {
  return {
    session: label,
    usage: { allAgents: { inputTokens, cachedTokens, outputTokens } },
  };
}

/** The lines of the report from the heading that starts with title up to the next blank line. */
function reportSection(stdout: string, title: string): readonly string[] {
  const lines = stdout.split("\n");
  const start = lines.findIndex((line) => line.startsWith(title));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((line, index) => index > start && line === "");
  return lines.slice(start, end === -1 ? undefined : end);
}

describe("run: metrics statistics and trend", () => {
  it("summarizes the runs by state, token data, peaks and unreadable lines", async () => {
    const lines = [
      "garbage",
      runLine({
        issue: 301,
        sessions: [{ ...usageSession("overnight-session-1", 2000, 500, 100), peakContext: null }],
      }),
      runLine({ issue: 302, state: "failed", sessions: [{ session: "overnight-session-1" }] }),
      runLine({
        issue: 303,
        state: "stopped",
        sessions: [usageSession("overnight-session-1", 1000)],
      }),
      runLine({ issue: 304, sessions: [{ session: "overnight-session-1" }] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("Runs: 4 (2 done, 1 failed, 1 stopped)");
    expect(outcome.stdout).toContain("Runs with token data: 2");
    expect(outcome.stdout).toContain("Runs with peaks: 1");
    expect(outcome.stdout).toContain("Unreadable lines: 1 (line numbers: 1)");
    expect(outcome.stdout).toContain("#301");
    for (const issue of [302, 303, 304]) {
      // The run list names every run once; the trend and the limit check leave these out.
      expect(outcome.stdout.split(`#${issue}`)).toHaveLength(2);
    }
  });

  it("lists at most 10 unreadable line numbers", async () => {
    const lines = [...Array.from({ length: 12 }, () => "garbage"), usageRunLine(106)];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(
      "Unreadable lines: 12 (line numbers: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 2 more)",
    );
  });

  it("orders the done runs by time and keeps the file order on ties", async () => {
    const lines = [
      usageRunLine(402, { timestamp: "2026-11-03T08:00:00.000Z" }),
      usageRunLine(401, { timestamp: "2026-11-01T08:00:00.000Z" }),
      usageRunLine(403, { timestamp: "2026-11-03T08:00:00.000Z" }),
      usageRunLine(404, {
        timestamp: "2026-11-02T08:00:00.000Z",
        state: "failed",
        sessions: [{ ...usageSession("overnight-session-1", 2000), peakContext: { tokens: 130000, kind: "peak" } }],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    for (const title of ["Total per run:", "Total per plan step:"]) {
      const rows = reportSection(outcome.stdout, title).slice(1);
      expect(rows.map((row) => row.slice(0, "2026-11-01 #401".length))).toEqual([
        "2026-11-01 #401",
        "2026-11-03 #402",
        "2026-11-03 #403",
      ]);
    }
    // A failed run stays out of the trend but is still checked against the limit: its only rows are
    // the run list row and the limit check row.
    expect(outcome.stdout.split("#404")).toHaveLength(3);
    expect(lineWith(limitCheckLines(outcome.stdout).join("\n"), "#404")).toContain("over limit");
  });

  it.each([
    [1500, "▲ up +50% vs. the average of earlier runs"],
    [500, "▼ down -50% vs. the average of earlier runs"],
    [1050, "→ flat +5% vs. the average of earlier runs"],
    [1100, "→ flat +10% vs. the average of earlier runs"],
  ])("compares a latest run of %i tokens with the earlier average on both lines", async (latest, verdict) => {
    const lines = [1000, 1000, latest].map((tokens, index) =>
      runLine({
        issue: 500 + index,
        timestamp: `2026-11-0${index + 1}T08:00:00.000Z`,
        sessions: [usageSession("overnight-session-1", tokens)],
      }),
    );
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(`Total per run: ${verdict}`);
    expect(outcome.stdout).toContain(`Total per plan step: ${verdict}`);
  });

  it("divides the run total by its plan steps and leaves runs without steps out of that line", async () => {
    const lines = [
      runLine({
        issue: 501,
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [
          usageSession("overnight-session-1", 1000),
          usageSession("overnight-session-2", 1000),
          usageSession("overnight-review", 1000),
        ],
      }),
      runLine({
        issue: 502,
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("run", 4000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun[0]).toBe("Total per run: ▲ up +33% vs. the average of earlier runs");
    expect(perRun[1]).toMatch(/#501 .* 3k\s+-$/);
    expect(perRun[2]).toMatch(/#502 .* 4k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep).toHaveLength(2);
    expect(perStep[0]).toBe("Total per plan step: nothing to compare yet");
    expect(perStep[1]).toMatch(/#501 .* 1\.5k\s+-$/);
  });

  it("marks a run with sessions without usage as partial and keeps rows within 80 columns", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 601,
        sessions: [
          usageSession("overnight-session-1", 2000, 1000, 1000),
          { session: "overnight-session-2" },
          { session: "overnight-review" },
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const row = reportSection(outcome.stdout, "Total per run:")[1] ?? "";
    expect(row).toContain("#601");
    expect(row).toMatch(/█+▓+░+/);
    expect(row).toContain("3k");
    expect(row).toContain("partial, 2 of 3 sessions without usage");
    expect(row.length).toBeLessThanOrEqual(80);
    const stepRow = reportSection(outcome.stdout, "Total per plan step:")[1] ?? "";
    expect(stepRow).toContain("1.5k");
    expect(stepRow).toContain("partial, 2 of 3 sessions without usage");
  });

  it("merges a resumed run into one row of its issue dated by the latest run", async () => {
    const lines = [
      runLine({
        issue: 107,
        branch: "yaawn/107",
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1000)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1000), usageSession("overnight-session-2", 1000)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-3", 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(3);
    expect(perRun[0]).toBe("Total per run: ▲ up +200% vs. the average of earlier runs");
    expect(perRun[1]).toMatch(/^2026-11-01 #107 .* 1k\s+-$/);
    expect(perRun[2]).toMatch(/^2026-11-03 #108 .* 3k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep[0]).toBe("Total per plan step: → flat 0% vs. the average of earlier runs");
    expect(perStep[2]).toMatch(/^2026-11-03 #108 .* 1k\s+-$/);
    expect(outcome.stdout).toContain("Runs: 3 (3 done, 0 failed, 0 stopped)");
  });

  it("counts a plan step retried in a resumed run once", async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: "yaawn/108",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1500), usageSession("overnight-session-2", 1500)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 1500), usageSession("overnight-session-3", 1500)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/#108 .* 6k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep).toHaveLength(2);
    expect(perStep[1]).toMatch(/#108 .* 2k\s+-$/);
  });

  it("adds the failed and stopped runs before a done run to its issue's row", async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: "yaawn/108",
        state: "failed",
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 2000), { session: "overnight-session-2" }],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108",
        state: "stopped",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 500)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/^2026-11-03 #108 .* 3\.5k/);
    expect(perRun[1]).toContain("partial, 1 of 4 sessions without usage");
    expect(reportSection(outcome.stdout, "Total per plan step:")[1]).toMatch(/#108 .* 1\.8k/);
    expect(outcome.stdout).toContain("Runs: 3 (1 done, 1 failed, 1 stopped)");
  });
});

const PROJECT_SETTINGS = ".yaawn/yaawn-settings.json";

/** A logged session with the given label and peak context, without token usage. */
function peakSession(label: string, peakContext: unknown): Readonly<Record<string, unknown>> {
  return { session: label, peakContext };
}

/** The lines of the limit check that list a session: after its header, up to the next blank line. */
function limitCheckLines(stdout: string): readonly string[] {
  const lines = stdout.split("\n");
  const title = lines.findIndex((line) => line.startsWith("Peak context vs. limit"));
  expect(lines[title + 3]).toBe("");
  const end = lines.findIndex((line, index) => index > title + 3 && line === "");
  return lines.slice(title + 4, end === -1 ? undefined : end);
}

/** The only line of stdout that contains text. */
function lineWith(stdout: string, text: string): string {
  const lines = stdout.split("\n").filter((line) => line.includes(text));
  expect(lines).toHaveLength(1);
  return lines[0] ?? "";
}

describe("run: metrics limit check", () => {
  it("lists only the sessions near or over the default limit of 120k tokens, each with its issue, run time and name", async () => {
    const lines = [
      runLine({
        issue: 701,
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [
          peakSession("overnight-session-1", { tokens: 130000, kind: "peak" }),
          peakSession("review-1", { tokens: 110000, kind: "peak" }),
          peakSession("overnight-session-2", { tokens: 30000, kind: "lastTurn" }),
          peakSession("fix-session-blocking", { tokens: 125000, kind: "lastTurn" }),
          { ...usageSession("summarize", 500000), peakContext: null },
          peakSession("session-malformed", { tokens: "a lot", kind: "peak" }),
          peakSession("session-kind", { tokens: 500000, kind: "guess" }),
          usageSession("session-missing", 400000),
        ],
      }),
      runLine({
        issue: 702,
        state: "stopped",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [peakSession("overnight-session-3", { tokens: 107999, kind: "peak" })],
      }),
      runLine({
        issue: 703,
        state: "failed",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("session-pre-peak", 900000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, columns: 120 });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("Peak context vs. limit of 120k tokens");
    expect(outcome.stdout).toContain("Runs without recorded peaks left out: 1");
    const rows = limitCheckLines(outcome.stdout);
    const run = `#701 ${localMinute("2026-11-01T08:00:00.000Z")}`;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(new RegExp(`^${run} plan step 1 +█+│█+ +130k over limit$`));
    expect(rows[1]).toMatch(new RegExp(`^${run} review 1 +█+ *│ +110k ≥ 90 %$`));
    expect(rows[2]).toMatch(new RegExp(`^${run} fix blocking findings █+│█+ +125k last turn, not peak, over limit$`));
    for (const left of ["plan step 2", "plan step 3", "summary", "session-", "not recorded"]) {
      expect(outcome.stdout).not.toContain(left);
    }
    // Runs without recorded peaks are named only in the run list of the statistics, never below it.
    for (const issue of ["#702", "#703"]) {
      expect(outcome.stdout.split(issue)).toHaveLength(2);
    }
    for (const row of outcome.stdout.split("\n")) {
      expect(row.length).toBeLessThanOrEqual(120);
    }
  });

  it("lists the newest run first and each run's sessions in their order, a run without issue named so", async () => {
    const over = (label: string): Readonly<Record<string, unknown>> => ({
      ...usageSession(label, 1000),
      peakContext: { tokens: 130000, kind: "peak" },
    });
    const lines = [
      runLine({ issue: 711, timestamp: "2026-11-01T08:00:00.000Z", sessions: [over("overnight-session-2"), over("overnight-session-1")] }),
      runLine({ issue: 712, timestamp: "2026-11-03T08:00:00.000Z", sessions: [over("review-1")] }),
      runLine({ issue: undefined, timestamp: "2026-11-02T08:00:00.000Z", state: "failed", sessions: [over("summarize")] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);
    const messages = harness.messages();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(limitCheckLines(outcome.stdout).map((row) => row.replace(/ +█.*$/, ""))).toEqual([
      `#712     ${localMinute("2026-11-03T08:00:00.000Z")} review 1`,
      `${messages.metricsNoIssue} ${localMinute("2026-11-02T08:00:00.000Z")} summary`,
      `#711     ${localMinute("2026-11-01T08:00:00.000Z")} plan step 2`,
      `#711     ${localMinute("2026-11-01T08:00:00.000Z")} plan step 1`,
    ]);
  });

  it.each([
    ["every session stayed below 90 % of the limit", { tokens: 107999, kind: "peak" }, "metricsLimitAllBelow"],
    ["no run has recorded peaks", undefined, "metricsLimitNone"],
  ] as const)("says so in one line when %s", async (_name, peakContext, key) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 751, sessions: [{ ...usageSession("overnight-session-1", 1000), peakContext }] })}\n`,
    );
    const messages = harness.messages();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    const lines = outcome.stdout.split("\n");
    const title = lines.findIndex((line) => line.startsWith("Peak context vs. limit"));
    expect(lines.slice(title + 3, title + 5)).toEqual([messages[key], ""]);
    expect(outcome.stdout).not.toContain("plan step 1");
  });

  it("scales the bars to the largest peak and ticks the limit at the same column", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 711,
        sessions: [
          { ...usageSession("session-double", 1000), peakContext: { tokens: 240000, kind: "peak" } },
          peakSession("session-at-limit", { tokens: 120000, kind: "peak" }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    const double = lineWith(outcome.stdout, "session-double");
    const atLimit = lineWith(outcome.stdout, "session-at-limit");
    const tick = atLimit.indexOf("│");
    expect(tick).toBeGreaterThan(0);
    expect(double.indexOf("│")).toBe(tick);
    expect(atLimit).toMatch(/█│/);
    const filled = (row: string): number => [...row].filter((char) => char === "█").length;
    expect(Math.abs(filled(double) - 2 * filled(atLimit))).toBeLessThanOrEqual(1);
  });

  it.each([
    ["red over the limit", 130000, "\u001b[31m"],
    ["orange at the limit", 120000, "\u001b[38;2;255;135;0m"],
    ["orange at 90 % of the limit", 108000, "\u001b[38;2;255;135;0m"],
  ])("colours the peak bar %s", async (_name, tokens, colour) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 741, sessions: [{ ...usageSession("session-peak", 1000), peakContext: { tokens, kind: "peak" } }] })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, colors: true });

    expect(outcome.code).toBe(EXIT_OK);
    const row = lineWith(outcome.stdout, "session-peak");
    expect(row).toContain(`${colour}█`);
    // eslint-disable-next-line no-control-regex -- counts the colour codes in front of bar cells
    expect(row.match(/\u001b\[(?:31|38;2;[\d;]+)m█/g)).toHaveLength(1);
  });

  it("keeps every trend bar in the brand colour, totals over or near the limit included", async () => {
    const lines = [
      runLine({ issue: 901, timestamp: "2026-11-01T08:00:00.000Z", sessions: [usageSession("summarize", 130000)] }),
      runLine({ issue: 902, timestamp: "2026-11-02T08:00:00.000Z", sessions: [usageSession("summarize", 110000)] }),
      runLine({ issue: 903, timestamp: "2026-11-03T08:00:00.000Z", sessions: [usageSession("summarize", 30000)] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, colors: true });

    expect(outcome.code).toBe(EXIT_OK);
    const rows = reportSection(outcome.stdout, "Total per run:");
    const rowOf = (issue: string): string => rows.find((row) => row.includes(issue)) ?? "";
    for (const issue of ["#901", "#902", "#903"]) {
      expect(rowOf(issue)).toContain("\u001b[38;2;0;150;255m█");
      expect(rowOf(issue)).not.toContain("\u001b[31m");
      expect(rowOf(issue)).not.toContain("\u001b[38;2;255;135;0m");
    }
  });

  it("colours no peak bar without a colour palette, the markers still telling over and near", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 742,
        sessions: [
          { ...usageSession("session-over", 1000), peakContext: { tokens: 130000, kind: "peak" } },
          peakSession("session-near", { tokens: 110000, kind: "peak" }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, colors: true, env: { NO_COLOR: "1" } });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).not.toContain("\u001b");
    expect(lineWith(outcome.stdout, "session-over")).toContain("over limit");
    expect(lineWith(outcome.stdout, "session-near")).toContain("≥ 90 %");
  });

  it("checks the peaks against the contextLimitTokens of the project settings", async () => {
    await harness.writeProjectFile(PROJECT_SETTINGS, JSON.stringify({ contextLimitTokens: 50000 }));
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 721,
        sessions: [
          { ...usageSession("session-near", 1000), peakContext: { tokens: 48000, kind: "peak" } },
          peakSession("session-over", { tokens: 60000, kind: "peak" }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain("Peak context vs. limit of 50k tokens");
    expect(lineWith(outcome.stdout, "session-near")).toContain("≥ 90 %");
    expect(lineWith(outcome.stdout, "session-over")).toContain("over limit");
  });

  it.each([
    ["a string limit", JSON.stringify({ contextLimitTokens: "120000" }), "contextLimitTokens"],
    ["a zero limit", JSON.stringify({ contextLimitTokens: 0 }), "contextLimitTokens"],
    ["a decimal limit", JSON.stringify({ contextLimitTokens: 1.5 }), "contextLimitTokens"],
    ["invalid JSON", "{ contextLimitTokens: ", "yaawn-settings.json"],
  ])("stops with an error naming the bad setting for %s", async (_name, settings, named) => {
    await harness.writeProjectFile(PROJECT_SETTINGS, settings);
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(731)}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain(named);
    expect(outcome.stderr.trimEnd().split("\n")).toHaveLength(1);
  });
});

/** Two done runs with token usage and peaks, so every section of the report has rows. */
async function writeTwoPeakRuns(label = "overnight-session-1"): Promise<void> {
  const lines = [
    runLine({
      issue: 801,
      timestamp: "2026-11-01T08:00:00.000Z",
      sessions: [{ ...usageSession(label, 2000, 1000, 500), peakContext: { tokens: 110000, kind: "peak" } }],
    }),
    runLine({
      issue: 802,
      timestamp: "2026-11-02T08:00:00.000Z",
      sessions: [
        { ...usageSession("overnight-session-1", 4000, 1000, 500), peakContext: { tokens: 130000, kind: "peak" } },
      ],
    }),
  ];
  await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);
}

describe("run: metrics output", () => {
  it.each([
    ["an unknown width", undefined, 80],
    ["a wide terminal", 120, 120],
    ["a narrow terminal", 20, 40],
    ["a zero width", 0, 80],
  ])("fits the bars into %s", async (_name, columns, expected) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, ...(columns === undefined ? {} : { columns }) });

    expect(outcome.code).toBe(EXIT_OK);
    const trendRows = reportSection(outcome.stdout, "Total per run:").slice(1);
    expect(Math.max(...trendRows.map((row) => row.length))).toBe(expected);
    const sessionRows = limitCheckLines(outcome.stdout);
    expect(sessionRows).toHaveLength(2);
    for (const row of sessionRows) {
      expect(row).toMatch(/^#80\d \d{4}-\d\d-\d\d \d\d:\d\d \S/);
    }
    for (const row of [...trendRows, ...sessionRows]) {
      expect(row.length).toBeLessThanOrEqual(expected);
    }
  });

  it.each([
    ["a colour terminal", { colors: true }, true],
    ["NO_COLOR", { colors: true, env: { NO_COLOR: "1" } }, false],
    ["a terminal without colours", { colors: false }, false],
    ["a stdout of unknown colour support", {}, false],
  ])("colours the report only for %s and keeps the text markers", async (_name, script, colored) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, ...script });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout.includes("\u001b")).toBe(colored);
    expect(outcome.stdout).toContain("over limit");
    expect(outcome.stdout).toContain("Peak context vs. limit of 120k tokens");
  });

  it("prints a session label with escape sequences sanitized and shortened to fit the width", async () => {
    await writeTwoPeakRuns(`evil\u001b]0;pwned\u0007\u001b[31m${"x".repeat(200)}\nnext`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    // eslint-disable-next-line no-control-regex -- the report must contain no control characters
    expect(outcome.stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    const row = lineWith(outcome.stdout, "evilxxx");
    expect(row).toContain("110k");
    expect(row.length).toBeLessThanOrEqual(80);
  });
});

/** The limit mark and the gap after it in front of every issue option's name. */
const LIMIT_MARK_WIDTH = 2;

/** One question the issue picker asked: its message, its option names and the name of the option the cursor started on. */
interface PickerCall {
  readonly message: string;
  readonly names: readonly string[];
  /** Each option's styled name, its plain name where it has none. */
  readonly styled: readonly string[];
  readonly cursor: string | undefined;
  readonly maxItems: number | undefined;
}

/**
 * A picker that answers each question with the option whose name is, or starts with after its limit mark, the next
 * name in answers followed by two spaces, and records what it was asked.
 */
function scriptedPicker(answers: readonly string[], calls: PickerCall[]): Prompts {
  const remaining = [...answers];
  return {
    ...acceptingPrompts,
    select: async <Value>(config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
      maxItems?: number;
    }) => {
      calls.push({
        message: config.message,
        names: config.choices.map((choice) => choice.name),
        styled: config.choices.map((choice) => choice.styled ?? choice.name),
        cursor: config.choices.find((choice) => choice.value === config.default)?.name,
        maxItems: config.maxItems,
      });
      const answer = remaining.shift();
      const choice = config.choices.find(
        (option) => option.name === answer || option.name.slice(LIMIT_MARK_WIDTH).startsWith(`${String(answer)}  `),
      );
      if (choice === undefined) {
        throw new Error(`unexpected picker question, answer ${String(answer)}`);
      }
      return choice.value;
    },
  };
}

describe("run: metrics issue picker", () => {
  it("prints the report, then the picked issue's details and the picker again until Quit", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      prompts: scriptedPicker(["#106", messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.message).toBe(messages.metricsPickIssue);
      expect(call.names[0]).toContain("#106");
      expect(call.names.at(-1)).toBe(messages.metricsQuit);
    }
    const reportEnd = outcome.stdout.indexOf(messages.metricsLimitTitle.split(" {")[0] ?? "");
    const details = outcome.stdout.indexOf(fill(messages.metricsIssueDetailsTitle, { issue: "#106" }));
    expect(reportEnd).toBeGreaterThanOrEqual(0);
    expect(details).toBeGreaterThan(reportEnd);
  });

  it("lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        usageRunLine(106, { timestamp: "2026-11-01T08:00:00.000Z" }),
        usageRunLine(107, { timestamp: "2026-11-03T08:00:00.000Z", state: "failed" }),
        usageRunLine(106, { timestamp: "2026-11-04T09:30:00.000Z", state: "failed" }),
        usageRunLine(106, { timestamp: "2026-11-02T08:00:00.000Z", state: "stopped" }),
        usageRunLine(106, { timestamp: "2026-11-02T10:00:00.000Z" }),
        runLine({ issue: undefined, timestamp: "2026-11-02T12:00:00.000Z", state: "stopped", sessions: [usageSession("summarize", 1000)] }),
        runLine({ issue: 108, timestamp: "2026-11-02T12:00:00.000Z", state: "stopped", sessions: [{ session: "overnight-session-1" }] }),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      prompts: scriptedPicker(["#107", messages.metricsNoIssue, messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(3);
    expect(calls[0]?.names).toEqual([
      `  #106  ${localMinute("2026-11-04T09:30:00.000Z")}  2 done, 1 failed, 1 stopped  8.4k  -`,
      `  #107  ${localMinute("2026-11-03T08:00:00.000Z")}  1 failed  2.1k  -`,
      `  #108  ${localMinute("2026-11-02T12:00:00.000Z")}  1 stopped  no data  -`,
      `  ${messages.metricsNoIssue}  ${localMinute("2026-11-02T12:00:00.000Z")}  1 stopped  1k  -`,
      messages.metricsQuit,
    ]);
    for (const call of calls) {
      expect(call.names).toEqual(calls[0]?.names);
      expect(call.maxItems).toBe(10);
    }
    const names = calls[0]?.names ?? [];
    expect(calls.map((call) => call.cursor)).toEqual([names[0], names[1], names[3]]);
  });

  it("totals all five steps of an issue on its picker row and lists step lines without an issue under no issue", async () => {
    const stepLine = (step: string, issue: number | undefined, timestamp: string, inputTokens: number): string =>
      runLine({ issue, step, timestamp, worktree: undefined, branch: undefined, sessions: [usageSession(step, inputTokens)] });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        stepLine("prepare", 190, "2026-11-01T08:00:00.000Z", 1000),
        stepLine("prepare", undefined, "2026-11-02T08:00:00.000Z", 300),
        runLine({ issue: 190, timestamp: "2026-11-04T08:00:00.000Z", sessions: [usageSession("overnight-session-1", 2000)] }),
        stepLine("verify", 190, "2026-11-05T08:00:00.000Z", 500),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([messages.metricsQuit], calls) });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls[0]?.names).toEqual([
      `  #190  ${localMinute("2026-11-05T08:00:00.000Z")}  3 done  3.5k  -`,
      `  ${messages.metricsNoIssue}  ${localMinute("2026-11-02T08:00:00.000Z")}  1 done  300  -`,
      messages.metricsQuit,
    ]);
  });

  it.each([
    ["a red or orange dot on a colour terminal", { colors: true }, "●", "●", "\u001b[31m●\u001b[39m", "\u001b[38;2;255;135;0m●\u001b[39m"],
    ["a plain ! or ~ without colours", { colors: true, env: { NO_COLOR: "1" } }, "!", "~", "!", "~"],
  ])("marks an issue with a recorded peak over or near the limit with %s, the worse winning", async (_name, script, over, near, styledOver, styledNear) => {
    const peaked = (tokens: number | null): Readonly<Record<string, unknown>> => ({
      ...usageSession("overnight-session-1", 1000),
      peakContext: tokens === null ? null : { tokens, kind: "peak" },
    });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        runLine({ issue: 761, timestamp: "2026-11-04T08:00:00.000Z", sessions: [peaked(110000)] }),
        runLine({ issue: 761, timestamp: "2026-11-03T08:00:00.000Z", state: "failed", sessions: [peaked(130000)] }),
        runLine({ issue: 762, timestamp: "2026-11-02T08:00:00.000Z", sessions: [peaked(108000), peaked(1000)] }),
        runLine({ issue: 763, timestamp: "2026-11-01T08:00:00.000Z", sessions: [peaked(107999), peaked(null)] }),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([messages.metricsQuit], calls), ...script });

    expect(outcome.code).toBe(EXIT_OK);
    const [names = [], styled = []] = [calls[0]?.names, calls[0]?.styled];
    expect(names.map((name) => name.slice(0, LIMIT_MARK_WIDTH + 4))).toEqual([`${over} #761`, `${near} #762`, "  #763", messages.metricsQuit]);
    expect(styled.slice(0, 3).map((name) => name.split(" #")[0])).toEqual([styledOver, styledNear, " "]);
    for (const [index, name] of names.slice(0, 3).entries()) {
      expect(styled[index]?.endsWith(name.slice(LIMIT_MARK_WIDTH))).toBe(true);
    }
  });

  it("ends with exit 0 and no error line when the picker is cancelled with Escape or Ctrl+C", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();

    const outcome = await harness.run(["metrics"], { prompts: cancellingPrompts });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain(messages.metricsLimitTitle.split(" {")[0] ?? "");
  });

  it("ends with one sanitized error line and exit 1 when the picker fails otherwise", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const failingPicker: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("tty lost\u001b[31m\nreally")),
    };

    const outcome = await harness.run(["metrics"], { prompts: failingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toBe(`${fill(messages.metricsPickerFailed, { error: "tty lost really" })}\n`);
  });
});

/** The local date and time of an ISO timestamp as YYYY-MM-DD HH:MM. */
function localMinute(timestamp: string): string {
  const date = new Date(timestamp);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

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
