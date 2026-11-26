import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CLAUDE,
  AGENT_COPILOT,
  AGENT_VIBE,
  CHOICE_NO,
  fill,
  isAgent,
  MODEL_STAGES,
} from "../config/index.js";
import { MODE_INSTALL } from "../display/index.js";
import type { CheckboxChoice, Prompts, SelectChoice } from "../wizard/index.js";
import { EXIT_ERROR, EXIT_OK } from "./index.js";
import {
  acceptingPrompts,
  firstChoice,
  Harness,
  newHarness,
  OWL_SHOCKED,
  ownFiles,
  seededEntries,
  SETTINGS_PATH,
  shippedEntries,
  tempDirs,
} from "./run.test-harness.js";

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

/** The owl poses from owl.md as the static owl prints them: one line per row, with the welcome speech bubble. */
const SPEECH_TEXT = "Let me help you setup yaawn.";

const OWL_EYES_OPEN = `,___,    ╭${"─".repeat(SPEECH_TEXT.length + 2)}╮\n(◉,◉)   < ${SPEECH_TEXT}  │\n(   )    ╰${"─".repeat(SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;

const LOVE_SPEECH_TEXT = "All done. Happy coding!";

const OWL_IN_LOVE = `,___,    ╭${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╮\n(♥,♥)   < ${LOVE_SPEECH_TEXT}  │\n(   )    ╰${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;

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

/** The same agent for every overnight stage, listed independently of MODEL_STAGES. */
function everyStage(agent: string): Record<string, string> {
  return {
    implement: agent,
    summarize: agent,
    review: agent,
    fix: agent,
    verify: agent,
  };
}

/** The settings text of the same agent for every overnight stage. */
function everyStageJson(agent: string): string {
  return JSON.stringify(everyStage(agent));
}

describe("run: pull request choice", () => {
  it.each<[string, string | undefined, string]>([
    [
      "default yes",
      undefined,
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":true}\n`,
    ],
    [
      "previous no kept",
      `{"agents":${everyStageJson("claude")},"verificationOpensPullRequest":false}`,
      `{"agents":${everyStageJson("claude")},"verificationOpensPullRequest":false}\n`,
    ],
    [
      "previous yes kept",
      '{"verificationOpensPullRequest":true}',
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":true}\n`,
    ],
    [
      "non-boolean previous falls back to yes",
      `{"agents":${everyStageJson("vibe")},"verificationOpensPullRequest":"false"}`,
      `{"agents":${everyStageJson("vibe")},"verificationOpensPullRequest":true}\n`,
    ],
    [
      "unknown keys and the old agent key dropped",
      '{"agent":"claude","verificationOpensPullRequest":false,"extra":1}',
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":false}\n`,
    ],
  ])("saves the choice: %s", async (_name, previous, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(expected);
  });

  it("saves no when the user declines, keeping the stage agents", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson("claude")},"verificationOpensPullRequest":true}`,
    );

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: decliningPullRequestPrompts,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson("claude")},"verificationOpensPullRequest":false}\n`,
    );
  });

  it("keeps the saved choice when --agent changes the agent", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson("claude")},"verificationOpensPullRequest":false}`,
    );

    const outcome = await harness.run(["--agent", "vibe"], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson("vibe")},"verificationOpensPullRequest":false}\n`,
    );
  });
});

const MODEL_PROMPT = /^\w+ model$/;
const STAGE_EFFORT_PROMPT = /^\w+ thinking effort$/;

/** Accepts every preselection like acceptingPrompts, but types the same model name for every stage. */
const typingModelPrompts: Prompts = {
  ...acceptingPrompts,
  input: async (config: { message: string }) =>
    MODEL_PROMPT.test(config.message) ? "no-such-model" : "",
};

describe("run: models choice", () => {
  it("saves the typed models in the settings file", async () => {
    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: typingModelPrompts,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":true,"models":{"implement":"no-such-model","summarize":"no-such-model","review":"no-such-model","fix":"no-such-model","verify":"no-such-model"}}\n`,
    );
  });
});

describe("run: effort choice", () => {
  it("saves the typed efforts and shows them as current on the next run", async () => {
    const typingEffort: Prompts = {
      ...acceptingPrompts,
      input: async (config: { message: string }) =>
        STAGE_EFFORT_PROMPT.test(config.message) ? "xhigh" : "",
    };
    const savedSettings =
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":true,"effort":{"implement":{"default":"xhigh"},"summarize":{"default":"xhigh"},"review":{"default":"xhigh"},"fix":{"default":"xhigh"},"verify":{"default":"xhigh"}}}\n`;

    const first = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: typingEffort,
    });
    const shown: (string | undefined)[] = [];
    const second = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: {
        ...acceptingPrompts,
        input: async (config: { message: string; default?: string }) => {
          if (config.message.includes("thinking effort")) {
            shown.push(config.default);
          }
          return "";
        },
      },
    });

    expect(first.code).toBe(EXIT_OK);
    expect(second.code).toBe(EXIT_OK);
    expect(shown).toEqual(
      Array.from({ length: MODEL_STAGES.length }, () => "xhigh"),
    );
    expect(await harness.savedSettingsText()).toBe(savedSettings);
  });

  it("asks each stage's effort right after its model, once, also for a custom model", async () => {
    const inputMessages: string[] = [];

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: {
        ...acceptingPrompts,
        input: async (config: { message: string }) => {
          inputMessages.push(config.message);
          if (MODEL_PROMPT.test(config.message)) {
            return config.message === "review model" ? "my-review-model" : "";
          }
          return "";
        },
      },
    });

    const modelEffortMessages = inputMessages.filter(
      (message) =>
        MODEL_PROMPT.test(message) || message.includes("thinking effort"),
    );

    expect(outcome.code).toBe(EXIT_OK);
    expect(modelEffortMessages).toEqual(
      MODEL_STAGES.flatMap((stage) => [
        `${stage} model`,
        `${stage} thinking effort`,
      ]),
    );
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson("copilot")},"verificationOpensPullRequest":true,"models":{"review":"my-review-model"}}\n`,
    );
  });

  it("skips the effort questions and keeps the saved efforts for vibe", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson("vibe")},"effort":{"review":{"default":"low"}}}`,
    );
    const messages: string[] = [];

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: {
        ...acceptingPrompts,
        input: async (config: { message: string }) => {
          messages.push(config.message);
          return "";
        },
      },
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(messages.filter((message) => message.includes("effort"))).toEqual(
      [],
    );
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson("vibe")},"verificationOpensPullRequest":true,"effort":{"review":{"default":"low"}}}\n`,
    );
  });
});

describe("run: stage choices", () => {
  it("saves the agent, model and effort chosen per stage and drops the old agent key", async () => {
    await harness.writeProjectFile(SETTINGS_PATH, '{"agent":"copilot"}');
    let agentSelects = 0;
    const prompts: Prompts = {
      ...acceptingPrompts,
      select: async <Value>(config: {
        choices: readonly SelectChoice<Value>[];
        default?: Value;
      }) => {
        if (!config.choices.every((choice) => isAgent(choice.value))) {
          return config.default ?? firstChoice(config.choices);
        }
        const stage = MODEL_STAGES[agentSelects];
        agentSelects += 1;
        const wanted = stage === "review" ? AGENT_CLAUDE : AGENT_COPILOT;
        return (
          config.choices.find((choice) => choice.value === wanted)?.value ??
          firstChoice(config.choices)
        );
      },
      input: async (config: { message: string }) => {
        if (config.message === "review model") {
          return "my-review-model";
        }
        return config.message === "implement thinking effort" ? "low" : "";
      },
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) =>
        config.choices
          .filter(
            (choice) =>
              !isAgent(choice.value) ||
              choice.value === AGENT_COPILOT ||
              choice.value === AGENT_CLAUDE,
          )
          .map((choice) => choice.value),
    };

    const outcome = await harness.run([], { mode: MODE_INSTALL, prompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettings()).toEqual({
      verificationOpensPullRequest: true,
      agents: {
        implement: AGENT_COPILOT,
        summarize: AGENT_COPILOT,
        review: AGENT_CLAUDE,
        fix: AGENT_COPILOT,
        verify: AGENT_COPILOT,
      },
      models: { review: "my-review-model" },
      effort: { implement: { default: "low" } },
    });
  });
});

describe("run: agent selection", () => {
  it.each<[string, string | undefined, string[], string]>([
    ["default copilot", undefined, [], AGENT_COPILOT],
    ["flag claude", undefined, ["--agent", "claude"], AGENT_CLAUDE],
    ["flag with equals", undefined, ["--agent=claude"], AGENT_CLAUDE],
    ["previous kept", `{"agents":${everyStageJson("vibe")}}`, [], AGENT_VIBE],
    [
      "flag overrides previous",
      `{"agents":${everyStageJson("claude")}}`,
      ["--agent", "copilot"],
      AGENT_COPILOT,
    ],
    [
      "broken previous falls back",
      '{"agents":{"implement":"vim"}}',
      [],
      AGENT_COPILOT,
    ],
    ["old agent key ignored", '{"agent":"vibe"}', [], AGENT_COPILOT],
  ])("saves the stage agents: %s", async (_name, previous, args, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run(args, { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    const saved = await harness.savedSettings();
    expect(saved.agents).toEqual(everyStage(expected));
    expect(saved).not.toHaveProperty("agent");
  });

  it("preselects the linked agent over the saved stage agents", async () => {
    expect((await harness.run(["--agent", "claude"])).code).toBe(EXIT_OK);
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson("vibe")}}`,
    );

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettings()).toEqual({
      agents: everyStage(AGENT_CLAUDE),
      verificationOpensPullRequest: true,
    });
  });

  it("links every checked agent and saves the stage agents", async () => {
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
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_CLAUDE),
    );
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
    await harness.expectLink(".vibe/skills", "../.yaawn/skills");
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_COPILOT),
    );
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
          agents: "copilot, claude, vibe, codex",
        }),
      );
      expect(outcome.stderr).not.toContain("vim");
      await harness.expectProjectEmpty();
    },
  );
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
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_CLAUDE),
    );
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

  it("links the Vibe skills folder without touching AGENTS.md", async () => {
    await harness.writeProjectFile("AGENTS.md", "# Team rules\n");

    const outcome = await harness.run(["--agent", "vibe"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.readProjectFile("AGENTS.md")).toBe("# Team rules\n");
    await harness.expectLink(".vibe/skills", "../.yaawn/skills");
    await harness.expectRemoved([
      ".github/skills",
      ".github/instructions",
      ".claude",
    ]);
  });

  it("writes no Vibe config file on a fresh Vibe install", async () => {
    const outcome = await harness.run(["--agent", "vibe"]);

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved([".vibe/config.toml"]);
  });

  it("keeps the Vibe skills link on a re-run", async () => {
    expect((await harness.run(["--agent", "vibe"])).code).toBe(EXIT_OK);

    const outcome = await harness.run(["--agent", "vibe"], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectLink(".vibe/skills", "../.yaawn/skills");
    await harness.expectRemoved([".vibe/config.toml"]);
  });

  it("removes the Vibe skills link and leaves a legacy config untouched when Vibe is deselected", async () => {
    const legacy = 'model = "x"\nskill_paths = [".yaawn/skills"]\n';
    expect((await harness.run(["--agent", "vibe"])).code).toBe(EXIT_OK);
    await harness.writeProjectFile(".vibe/config.toml", legacy);
    const withoutVibe: Prompts = {
      ...acceptingPrompts,
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) =>
        config.choices
          .filter((choice) => choice.value !== AGENT_VIBE)
          .map((choice) => choice.value),
    };

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: withoutVibe,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved([".vibe/skills"]);
    expect(await harness.readProjectFile(".vibe/config.toml")).toBe(legacy);
  });

  it("installs Codex next to the project's own AGENTS.md and names the line to add", async () => {
    await fs.writeFile(
      path.join(
        harness.packageRoot,
        "agents",
        "instructions",
        "yaawn-codex.instructions.md",
      ),
      "codex",
    );
    await harness.writeProjectFile("AGENTS.md", "# Team rules\n");

    const outcome = await harness.run(["--agent", "codex"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain(
      "Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.",
    );
    expect(outcome.stdout + outcome.stderr).not.toContain(
      fill(harness.messages().linksFailed, { count: "" }).trim(),
    );
    expect(await harness.readProjectFile("AGENTS.md")).toBe("# Team rules\n");
  });

  it("asks for the mode when yaawn is installed and installs again", async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.asked).toEqual(["mode"]);
    await harness.expectExists([...shippedEntries, ...ownFiles]);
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
