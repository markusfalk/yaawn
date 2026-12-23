import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  CHOICE_NO,
  fill,
  isAgent,
  MODEL_STAGES,
  REVIEW_PERSPECTIVE_IDS,
} from '../config/index.js';
import { MODE_INSTALL, MODE_UNINSTALL } from '../display/index.js';
import type { CheckboxChoice, Prompts, SelectChoice } from '../wizard/index.js';
import { EXIT_ERROR, EXIT_OK } from './index.js';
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
} from './run.test-harness.js';

let harness: Harness;

const ENTER_ALTERNATE_SCREEN = '\u001b[?1049h';

/** A full-screen run in a 70×20 terminal, below the 80×24 minimum. */
const BELOW_MINIMUM_FULL_SCREEN = {
  fullScreen: true,
  columns: 70,
  rows: 20,
} as const;

/** Opts into the inline shell instead of the full-screen one. */
const INLINE_OPT_IN = { env: { YAAWN_INLINE: '1' } } as const;

/**
 * A full-screen run gets no scripted wizard prompts, so the inline runs go
 * through uninstall: its mode menu and confirmation are the only questions,
 * and the scripted renderer answers both.
 */
const UNINSTALL_WITHOUT_WIZARD_PROMPTS = {
  mode: MODE_UNINSTALL,
  confirm: true,
} as const;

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
const SPEECH_TEXT = 'Let me help you setup yaawn.';

const OWL_EYES_OPEN = `,___,    ╭${'─'.repeat(SPEECH_TEXT.length + 2)}╮\n(◉,◉)   < ${SPEECH_TEXT}  │\n(   )    ╰${'─'.repeat(SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;

const LOVE_SPEECH_TEXT = 'Start your first story with /yaawn-refine';

const OWL_IN_LOVE = `,___,    ╭${'─'.repeat(LOVE_SPEECH_TEXT.length + 2)}╮\n(♥,♥)   < ${LOVE_SPEECH_TEXT}  │\n(   )    ╰${'─'.repeat(LOVE_SPEECH_TEXT.length + 2)}╯\n-"-"-\n`;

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

/** The review settings a project gets when it keeps the wizard's preset: every perspective on, one cycle. */
const REVIEW_DEFAULTS = {
  reviewPerspectives: Object.fromEntries(
    REVIEW_PERSPECTIVE_IDS.map((id) => [id, true]),
  ),
  reviewCycles: 1,
};

/** REVIEW_DEFAULTS as the end of the settings text, after every other key. */
const REVIEW_DEFAULTS_JSON = JSON.stringify(REVIEW_DEFAULTS).slice(1, -1);

/** The settings text of the same agent for every overnight stage. */
function everyStageJson(agent: string): string {
  return JSON.stringify(everyStage(agent));
}

describe('run: pull request choice', () => {
  it.each<[string, string | undefined, string]>([
    [
      'default yes',
      undefined,
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true,${REVIEW_DEFAULTS_JSON}}\n`,
    ],
    [
      'previous no kept',
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":false}`,
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":false,${REVIEW_DEFAULTS_JSON}}\n`,
    ],
    [
      'previous yes kept',
      '{"verificationOpensPullRequest":true}',
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true,${REVIEW_DEFAULTS_JSON}}\n`,
    ],
    [
      'non-boolean previous falls back to yes',
      `{"agents":${everyStageJson('vibe')},"verificationOpensPullRequest":"false"}`,
      `{"agents":${everyStageJson('vibe')},"verificationOpensPullRequest":true,${REVIEW_DEFAULTS_JSON}}\n`,
    ],
    [
      'unknown keys and the old agent key dropped',
      '{"agent":"claude","verificationOpensPullRequest":false,"extra":1}',
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":false,${REVIEW_DEFAULTS_JSON}}\n`,
    ],
  ])('saves the choice: %s', async (_name, previous, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(expected);
  });

  it('saves no when the user declines, keeping the stage agents', async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true}`,
    );

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: decliningPullRequestPrompts,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":false,${REVIEW_DEFAULTS_JSON}}\n`,
    );
  });

  it('keeps the saved choice when --agent changes the agent', async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":false}`,
    );

    const outcome = await harness.run(['--agent', 'vibe'], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson('vibe')},"verificationOpensPullRequest":false,${REVIEW_DEFAULTS_JSON}}\n`,
    );
  });
});

const MODEL_PROMPT = /^\w+ model$/;
const STAGE_EFFORT_PROMPT = /^\w+ thinking effort$/;

/** Accepts every preselection like acceptingPrompts, but types the same model name for every stage. */
const typingModelPrompts: Prompts = {
  ...acceptingPrompts,
  input: async (config: { message: string }) =>
    MODEL_PROMPT.test(config.message) ? 'no-such-model' : '',
};

describe('run: models choice', () => {
  it('saves the typed models in the settings file', async () => {
    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: typingModelPrompts,
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true,"models":{"implement":"no-such-model","summarize":"no-such-model","review":"no-such-model","fix":"no-such-model","verify":"no-such-model"},${REVIEW_DEFAULTS_JSON}}\n`,
    );
  });
});

describe('run: effort choice', () => {
  it('saves the typed efforts and shows them as current on the next run', async () => {
    const typingEffort: Prompts = {
      ...acceptingPrompts,
      input: async (config: { message: string }) =>
        STAGE_EFFORT_PROMPT.test(config.message) ? 'xhigh' : '',
    };
    const savedSettings =
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true,"effort":{"implement":{"default":"xhigh"},"summarize":{"default":"xhigh"},"review":{"default":"xhigh"},"fix":{"default":"xhigh"},"verify":{"default":"xhigh"}},${REVIEW_DEFAULTS_JSON}}\n`;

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
          if (config.message.includes('thinking effort')) {
            shown.push(config.default);
          }
          return '';
        },
      },
    });

    expect(first.code).toBe(EXIT_OK);
    expect(second.code).toBe(EXIT_OK);
    expect(shown).toEqual(
      Array.from({ length: MODEL_STAGES.length }, () => 'xhigh'),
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
            return config.message === 'review model' ? 'my-review-model' : '';
          }
          return '';
        },
      },
    });

    const modelEffortMessages = inputMessages.filter(
      (message) =>
        MODEL_PROMPT.test(message) || message.includes('thinking effort'),
    );

    expect(outcome.code).toBe(EXIT_OK);
    expect(modelEffortMessages).toEqual(
      MODEL_STAGES.flatMap((stage) => [
        `${stage} model`,
        `${stage} thinking effort`,
      ]),
    );
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true,"models":{"review":"my-review-model"},${REVIEW_DEFAULTS_JSON}}\n`,
    );
  });

  it("asks each stage's effort for vibe, shows the saved effort, and keeps it", async () => {
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson('vibe')},"effort":{"review":{"default":"low"}}}`,
    );
    const shown: [string, string | undefined][] = [];

    const outcome = await harness.run([], {
      mode: MODE_INSTALL,
      prompts: {
        ...acceptingPrompts,
        input: async (config: { message: string; default?: string }) => {
          if (config.message.includes('thinking effort')) {
            shown.push([config.message, config.default]);
          }
          return '';
        },
      },
    });

    expect(outcome.code).toBe(EXIT_OK);
    expect(shown).toEqual([
      ['implement thinking effort', 'high'],
      ['summarize thinking effort', 'medium'],
      ['review thinking effort', 'low'],
      ['fix thinking effort', 'high'],
      ['verify thinking effort', 'max'],
    ]);
    expect(await harness.savedSettingsText()).toBe(
      `{"agents":${everyStageJson('vibe')},"verificationOpensPullRequest":true,"effort":{"review":{"default":"low"}},${REVIEW_DEFAULTS_JSON}}\n`,
    );
  });
});

describe('run: stage choices', () => {
  it('saves the agent, model and effort chosen per stage and drops the old agent key', async () => {
    await harness.writeProjectFile(SETTINGS_PATH, '{"agent":"codex"}');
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
        const wanted = stage === 'review' ? AGENT_CLAUDE : AGENT_CODEX;
        return (
          config.choices.find((choice) => choice.value === wanted)?.value ??
          firstChoice(config.choices)
        );
      },
      input: async (config: { message: string }) => {
        if (config.message === 'review model') {
          return 'my-review-model';
        }
        return config.message === 'implement thinking effort' ? 'low' : '';
      },
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) =>
        config.choices
          .filter(
            (choice) =>
              !isAgent(choice.value) ||
              choice.value === AGENT_CODEX ||
              choice.value === AGENT_CLAUDE,
          )
          .map((choice) => choice.value),
    };

    const outcome = await harness.run([], { mode: MODE_INSTALL, prompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettings()).toEqual({
      verificationOpensPullRequest: true,
      ...REVIEW_DEFAULTS,
      agents: {
        implement: AGENT_CODEX,
        summarize: AGENT_CODEX,
        review: AGENT_CLAUDE,
        fix: AGENT_CODEX,
        verify: AGENT_CODEX,
      },
      models: { review: 'my-review-model' },
      effort: { implement: { default: 'low' } },
    });
  });
});

/** The start of the update note; short enough that the terminal does not wrap it. */
const UPDATE_NOTE_START = 'The overnight review now runs six';

/** The start of the review cycles note; short enough that the terminal does not wrap it. */
const CYCLES_NOTE_START = 'Each cycle can run every checked';

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** Accepts every preselection like acceptingPrompts and records the review perspectives and review cycles questions. */
class RecordingReviewPrompts implements Prompts {
  readonly perspectives: { choices: readonly CheckboxChoice<unknown>[]; required?: boolean | undefined }[] = [];
  readonly cycles: (string | undefined)[] = [];

  constructor(
    private readonly checkedPerspectives?: readonly string[],
    private readonly typedCycles = '',
  ) {}

  select<Value>(config: { message: string; choices: readonly SelectChoice<Value>[]; default?: Value }): Promise<Value> {
    return acceptingPrompts.select(config);
  }

  async input(config: { message: string; default?: string }): Promise<string> {
    if (config.message !== 'Review Cycles') {
      return '';
    }
    this.cycles.push(config.default);
    return this.typedCycles;
  }

  async checkbox<Value>(config: {
    message: string;
    choices: readonly CheckboxChoice<Value>[];
    required?: boolean;
  }): Promise<Value[]> {
    if (!config.choices.every((choice) => (REVIEW_PERSPECTIVE_IDS as readonly unknown[]).includes(choice.value))) {
      return acceptingPrompts.checkbox(config);
    }
    this.perspectives.push({ choices: config.choices, required: config.required });
    const checked = this.checkedPerspectives;
    return config.choices
      .filter((choice) => (checked === undefined ? choice.checked : checked.includes(String(choice.value))))
      .map((choice) => choice.value);
  }
}

describe('run: review perspectives and cycles', () => {
  it('asks both questions on a first install with all six preselected and 1 preset, shows no note and saves them', async () => {
    const prompts = new RecordingReviewPrompts();

    const outcome = await harness.run([], { prompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(prompts.perspectives).toHaveLength(1);
    expect(prompts.perspectives[0]?.required).toBe(false);
    expect(
      prompts.perspectives[0]?.choices.map((choice) => [choice.value, choice.checked]),
    ).toEqual(REVIEW_PERSPECTIVE_IDS.map((id) => [id, true]));
    expect(prompts.cycles).toEqual(['1']);
    expect(outcome.stdout).not.toContain(UPDATE_NOTE_START);
    expect(await harness.savedSettings()).toMatchObject(REVIEW_DEFAULTS);
  });

  it('shows the update note once to an installed project without a perspective choice, and no more once it is saved', async () => {
    expect((await harness.run([])).code).toBe(EXIT_OK);
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson('claude')},"verificationOpensPullRequest":true}`,
    );

    const update = await harness.run([], { mode: MODE_INSTALL });
    const second = await harness.run([], { mode: MODE_INSTALL });

    expect(update.code).toBe(EXIT_OK);
    expect(occurrences(update.stdout, UPDATE_NOTE_START)).toBe(1);
    expect(update.stdout.indexOf(UPDATE_NOTE_START)).toBeGreaterThan(
      update.stdout.indexOf('Review Perspectives'),
    );
    expect(second.code).toBe(EXIT_OK);
    expect(second.stdout).not.toContain(UPDATE_NOTE_START);
    expect(await harness.savedSettings()).toMatchObject(REVIEW_DEFAULTS);
  });

  it('warns on every install, right above the cycles question, that each cycle can cost as much as the first', async () => {
    const first = await harness.run([]);
    const update = await harness.run([], { mode: MODE_INSTALL });

    expect(first.code).toBe(EXIT_OK);
    expect(update.code).toBe(EXIT_OK);
    for (const { stdout } of [first, update]) {
      expect(occurrences(stdout, CYCLES_NOTE_START)).toBe(1);
      expect(stdout.indexOf(CYCLES_NOTE_START)).toBeGreaterThan(stdout.indexOf('Review Cycles'));
    }
  });

  it('preselects the five perspectives a partly saved choice leaves on and saves all six back', async () => {
    await harness.writeProjectFile(SETTINGS_PATH, '{"reviewPerspectives":{"api":false}}');
    const prompts = new RecordingReviewPrompts();

    const outcome = await harness.run([], { mode: MODE_INSTALL, prompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(
      prompts.perspectives[0]?.choices.map((choice) => [choice.value, choice.checked]),
    ).toEqual(REVIEW_PERSPECTIVE_IDS.map((id) => [id, id !== 'api']));
    expect((await harness.savedSettings())['reviewPerspectives']).toEqual(
      Object.fromEntries(REVIEW_PERSPECTIVE_IDS.map((id) => [id, id !== 'api'])),
    );
  });

  it('saves every perspective switched off and preselects none on the next run', async () => {
    const offPrompts = new RecordingReviewPrompts([], '3');
    const nextPrompts = new RecordingReviewPrompts();

    const outcome = await harness.run([], { prompts: offPrompts });
    const next = await harness.run([], { mode: MODE_INSTALL, prompts: nextPrompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(next.code).toBe(EXIT_OK);
    expect(next.stdout).not.toContain(UPDATE_NOTE_START);
    expect(
      nextPrompts.perspectives[0]?.choices.map((choice) => choice.checked),
    ).toEqual(REVIEW_PERSPECTIVE_IDS.map(() => false));
    expect(nextPrompts.cycles).toEqual(['3']);
    expect(await harness.savedSettings()).toMatchObject({
      reviewPerspectives: Object.fromEntries(
        REVIEW_PERSPECTIVE_IDS.map((id) => [id, false]),
      ),
      reviewCycles: 3,
    });
  });
});

/** Accepts every preselection like acceptingPrompts and records what the agents and stage agent questions preselect. */
class AgentPresetPrompts implements Prompts {
  /** The checked agents of every agents question in the order asked. */
  readonly checkedAgents: unknown[][] = [];
  /** The preselected agent of every stage agent question in the order asked. */
  readonly stageAgentDefaults: unknown[] = [];

  select<Value>(config: { message: string; choices: readonly SelectChoice<Value>[]; default?: Value }): Promise<Value> {
    if (config.choices.every((choice) => isAgent(choice.value))) {
      this.stageAgentDefaults.push(config.default);
    }
    return acceptingPrompts.select(config);
  }

  input(config: { message: string; default?: string }): Promise<string> {
    return acceptingPrompts.input(config);
  }

  checkbox<Value>(config: { message: string; choices: readonly CheckboxChoice<Value>[] }): Promise<Value[]> {
    if (config.choices.every((choice) => isAgent(choice.value))) {
      this.checkedAgents.push(config.choices.filter((choice) => choice.checked).map((choice) => choice.value));
    }
    return acceptingPrompts.checkbox(config);
  }
}

describe('run: agent selection', () => {
  it.each<[string, string | undefined]>([
    ['a first install', undefined],
    ['a broken previous agent', '{"agents":{"implement":"vim"}}'],
    ['a retired previous agent', '{"agents":{"implement":"retired-agent"}}'],
    ['the old agent key', '{"agent":"vibe"}'],
  ])('checks and preselects no agent for %s, so the setup asks', async (_name, previous) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }
    const prompts = new AgentPresetPrompts();

    const outcome = await harness.run([], { mode: MODE_INSTALL, prompts });

    expect(outcome.code).toBe(EXIT_OK);
    expect(prompts.checkedAgents).toEqual([[]]);
    expect(prompts.stageAgentDefaults).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(await harness.savedSettings()).not.toHaveProperty('agent');
  });

  it.each<[string, string | undefined, string[], string]>([
    ['flag claude', undefined, ['--agent', 'claude'], AGENT_CLAUDE],
    ['flag with equals', undefined, ['--agent=claude'], AGENT_CLAUDE],
    ['previous kept', `{"agents":${everyStageJson('vibe')}}`, [], AGENT_VIBE],
    [
      'flag overrides previous',
      `{"agents":${everyStageJson('claude')}}`,
      ['--agent', 'codex'],
      AGENT_CODEX,
    ],
  ])('saves the stage agents: %s', async (_name, previous, args, expected) => {
    if (previous !== undefined) {
      await harness.writeProjectFile(SETTINGS_PATH, previous);
    }

    const outcome = await harness.run(args, { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    const saved = await harness.savedSettings();
    expect(saved.agents).toEqual(everyStage(expected));
    expect(saved).not.toHaveProperty('agent');
  });

  it('preselects the linked agent over the saved stage agents', async () => {
    expect((await harness.run(['--agent', 'claude'])).code).toBe(EXIT_OK);
    await harness.writeProjectFile(
      SETTINGS_PATH,
      `{"agents":${everyStageJson('vibe')}}`,
    );

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.savedSettings()).toEqual({
      agents: everyStage(AGENT_CLAUDE),
      verificationOpensPullRequest: true,
      ...REVIEW_DEFAULTS,
    });
  });

  it('links every checked agent and saves the stage agents', async () => {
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
    await harness.expectLink(
      '.agents/skills/yaawn-a',
      '../../.yaawn/skills/yaawn-a',
    );
    await harness.expectLink(
      '.claude/rules/yaawn',
      '../../.yaawn/instructions',
    );
    await harness.expectRemoved(['.vibe']);
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_CLAUDE),
    );
  });

  it('keeps the links of every agent still linked on a re-run', async () => {
    const checkAll: Prompts = {
      ...acceptingPrompts,
      checkbox: async <Value>(config: {
        choices: readonly CheckboxChoice<Value>[];
      }) => config.choices.map((choice) => choice.value),
    };
    expect((await harness.run([], { prompts: checkAll })).code).toBe(EXIT_OK);

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectLink(
      '.claude/rules/yaawn',
      '../../.yaawn/instructions',
    );
    await harness.expectLink('.vibe/skills', '../.yaawn/skills');
    await harness.expectLink(
      '.agents/skills/yaawn-a',
      '../../.yaawn/skills/yaawn-a',
    );
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_CLAUDE),
    );
  });

  it.each([
    [['--agent', 'vim']],
    [['--agent=Claude']],
    [['--agent']],
    [['--agent', 'vibe,claude']],
    [['--agent', 'copilot']],
    [['--agent=copilot']],
    [['--agent', 'vim', '--agent', 'claude']],
  ])(
    'rejects the unknown agent in %j without echoing it or writing',
    async (args) => {
      const outcome = await harness.run(args);

      expect(outcome.code).toBe(EXIT_ERROR);
      expect(outcome.stderr).toContain(
        fill(harness.messages().invalidAgent, {
          agents: 'claude, vibe, codex, antigravity',
        }),
      );
      expect(outcome.stderr).not.toContain('vim');
      expect(outcome.stderr).not.toMatch(/copilot/i);
      await harness.expectProjectEmpty();
    },
  );
});

describe('run: install', () => {
  it('installs the payload to .yaawn and links only the chosen agent', async () => {
    const vibe = await harness.run(['--agent', 'vibe']);

    expect(vibe.code).toBe(EXIT_OK);
    expect(vibe.asked).toEqual([]);
    await harness.expectExists([...shippedEntries, ...seededEntries]);
    await harness.expectRemoved(['.agents', '.claude']);
    await harness.expectLink('.vibe/skills', '../.yaawn/skills');

    const claude = await harness.run(['--agent', 'claude'], {
      mode: MODE_INSTALL,
    });

    expect(claude.code).toBe(EXIT_OK);
    expect(claude.asked).toEqual(['mode']);
    await harness.expectLink(
      '.claude/rules/yaawn',
      '../../.yaawn/instructions',
    );
    await harness.expectLink(
      '.claude/skills/yaawn-a',
      '../../.yaawn/skills/yaawn-a',
    );
    await harness.expectRemoved(['.vibe']);
  });

  it("leaves the project's own files byte-identical", async () => {
    const own: Record<string, string> = {
      'AGENTS.md': '# Team rules\n',
      '.claude/CLAUDE.md': '@../AGENTS.md\n',
      '.vscode/settings.json': '{}\n',
      '.agents/skills/my-skill/SKILL.md': 'mine',
      '.agents/instructions/my.instructions.md': 'mine',
    };
    for (const [relative, content] of Object.entries(own)) {
      await harness.writeProjectFile(relative, content);
    }

    for (const [index, agent] of [
      AGENT_CLAUDE,
      AGENT_VIBE,
      AGENT_CODEX,
    ].entries()) {
      const outcome = await harness.run(
        ['--agent', agent],
        index === 0 ? {} : { mode: MODE_INSTALL },
      );

      expect(outcome.code).toBe(EXIT_OK);
      for (const [relative, content] of Object.entries(own)) {
        expect(await harness.readProjectFile(relative)).toBe(content);
      }
    }
    expect(await fs.readdir(harness.project('.agents'))).toEqual([
      'instructions',
      'skills',
    ]);
  });

  it('removes the links of the previously chosen agent', async () => {
    expect((await harness.run(['--agent', 'claude'])).code).toBe(EXIT_OK);

    const outcome = await harness.run(['--agent', 'vibe'], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved(['.claude']);
    await harness.expectLink('.vibe/skills', '../.yaawn/skills');
  });

  it('changes nothing on a second run with the same answers', async () => {
    expect((await harness.run(['--agent', 'claude'])).code).toBe(EXIT_OK);
    const before = await snapshot(harness.projectRoot);

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(await snapshot(harness.projectRoot)).toEqual(before);
  });

  it('finishes the install and then fails after reporting a failed link', async () => {
    await harness.writeProjectFile('.claude', 'not a folder');

    const outcome = await harness.run(['--agent', 'claude']);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toContain(
      'ln -s ../../.yaawn/instructions .claude/rules/yaawn',
    );
    expect(outcome.stdout + outcome.stderr).toContain(
      fill(harness.messages().linksFailed, { count: '' }).trim(),
    );
    expect((await harness.savedSettings()).agents).toEqual(
      everyStage(AGENT_CLAUDE),
    );
  });

  it('fails after reporting a taken link path with its ln -s command', async () => {
    await harness.writeProjectFile(
      '.claude/skills/yaawn-a',
      "the project's own file",
    );

    const outcome = await harness.run(['--agent', 'claude']);

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toContain(
      'ln -s ../../.yaawn/skills/yaawn-a .claude/skills/yaawn-a',
    );
    await harness.expectLink(
      '.claude/rules/yaawn',
      '../../.yaawn/instructions',
    );
    expect(await harness.readProjectFile('.claude/skills/yaawn-a')).toBe(
      "the project's own file",
    );
  });

  it('shows the shocked owl at the summary of a failed install', async () => {
    await harness.writeProjectFile('.claude', 'not a folder');

    const outcome = await harness.run(['--agent', 'claude']);

    expect(outcome.stdout).toContain(OWL_SHOCKED);
  });

  it('exits with an error naming the minimum and the current size in a terminal smaller than 80×24', async () => {
    const { code, stderr } = await harness.run([], { fullScreen: true, columns: 70, rows: 20 });

    expect({ code, stderr }).toEqual({
      code: EXIT_ERROR,
      stderr: expect.stringContaining(
        'The setup needs a terminal of at least 80×24 (columns × rows); this one is 70×20.',
      ) as string,
    });
  });

  it('leaves the terminal as it was in a terminal smaller than 80×24', async () => {
    const { stdout } = await harness.run([], { fullScreen: true, columns: 70, rows: 20 });

    expect(stdout).toBe('');
  });

  it('names the YAAWN_INLINE=1 opt-in in the error for a terminal smaller than 80×24', async () => {
    const { stderr } = await harness.run([], { fullScreen: true, columns: 70, rows: 20 });

    expect(stderr).toContain('run it with YAAWN_INLINE=1 to set it up inline');
  });

  it('completes inline in a terminal smaller than 80×24 when YAAWN_INLINE is 1', async () => {
    await harness.installWithOwnFiles();

    const { code } = await harness.run([], {
      ...BELOW_MINIMUM_FULL_SCREEN,
      ...INLINE_OPT_IN,
      ...UNINSTALL_WITHOUT_WIZARD_PROMPTS,
    });

    expect(code).toBe(EXIT_OK);
  });

  it('never enters the alternate screen when YAAWN_INLINE is 1', async () => {
    await harness.installWithOwnFiles();

    const { stdout } = await harness.run([], {
      ...BELOW_MINIMUM_FULL_SCREEN,
      ...INLINE_OPT_IN,
      ...UNINSTALL_WITHOUT_WIZARD_PROMPTS,
    });

    expect(stdout).not.toContain(ENTER_ALTERNATE_SCREEN);
  });

  it('stays full-screen and fails closed in a terminal smaller than 80×24 when YAAWN_INLINE is not exactly 1', async () => {
    const { code } = await harness.run([], {
      ...BELOW_MINIMUM_FULL_SCREEN,
      env: { YAAWN_INLINE: 'true' },
    });

    expect(code).toBe(EXIT_ERROR);
  });

  it("leaves the written files out of the output, as the project's diff shows them", async () => {
    const { stdout } = await harness.run(['--agent', 'vibe']);

    expect(stdout).not.toContain(
      fill(harness.messages().linkCreated, {
        path: '.vibe/skills',
        target: '../.yaawn/skills',
      }),
    );
    expect(stdout).not.toContain(fill(harness.messages().synced, { target: '.yaawn' }));
  });

  it('shows the owl with open eyes before the welcome', async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout.startsWith(OWL_EYES_OPEN)).toBe(true);
    expect(outcome.stdout).toContain(OWL_EYES_OPEN);
  });

  it('shows the welcome speech bubble next to the owl', async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain('Let me help you setup yaawn.');
  });

  it('shows the owl in love at the summary of a successful install', async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain(OWL_IN_LOVE);
  });

  it('shows the love speech bubble next to the in-love owl', async () => {
    const outcome = await harness.run([]);

    expect(outcome.stdout).toContain('Start your first story with /yaawn-refine');
  });

  it('links the Vibe skills folder without touching AGENTS.md', async () => {
    await harness.writeProjectFile('AGENTS.md', '# Team rules\n');

    const outcome = await harness.run(['--agent', 'vibe']);

    expect(outcome.code).toBe(EXIT_OK);
    expect(await harness.readProjectFile('AGENTS.md')).toBe('# Team rules\n');
    await harness.expectLink('.vibe/skills', '../.yaawn/skills');
    await harness.expectRemoved(['.agents', '.claude']);
  });

  it('writes no Vibe config file on a fresh Vibe install', async () => {
    const outcome = await harness.run(['--agent', 'vibe']);

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectRemoved(['.vibe/config.toml']);
  });

  it('keeps the Vibe skills link on a re-run', async () => {
    expect((await harness.run(['--agent', 'vibe'])).code).toBe(EXIT_OK);

    const outcome = await harness.run(['--agent', 'vibe'], {
      mode: MODE_INSTALL,
    });

    expect(outcome.code).toBe(EXIT_OK);
    await harness.expectLink('.vibe/skills', '../.yaawn/skills');
    await harness.expectRemoved(['.vibe/config.toml']);
  });

  it('removes the Vibe skills link and leaves a legacy config untouched when Vibe is deselected', async () => {
    const legacy = 'model = "x"\nskill_paths = [".yaawn/skills"]\n';
    expect((await harness.run(['--agent', 'vibe'])).code).toBe(EXIT_OK);
    await harness.writeProjectFile('.vibe/config.toml', legacy);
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
    await harness.expectRemoved(['.vibe/skills']);
    expect(await harness.readProjectFile('.vibe/config.toml')).toBe(legacy);
  });

  it("installs Codex next to the project's own AGENTS.md and names the line to add", async () => {
    await fs.writeFile(
      path.join(
        harness.packageRoot,
        'agents',
        'instructions',
        'yaawn-codex.instructions.md',
      ),
      'codex',
    );
    await harness.writeProjectFile('AGENTS.md', '# Team rules\n');

    const outcome = await harness.run(['--agent', 'codex']);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain(
      'Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.',
    );
    expect(outcome.stdout + outcome.stderr).not.toContain(
      fill(harness.messages().linksFailed, { count: '' }).trim(),
    );
    expect(await harness.readProjectFile('AGENTS.md')).toBe('# Team rules\n');
  });

  it('asks for the mode when yaawn is installed and installs again', async () => {
    await harness.installWithOwnFiles();

    const outcome = await harness.run([], { mode: MODE_INSTALL });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.asked).toEqual(['mode']);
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
        entries[relative] = 'dir';
        await walk(full);
      } else {
        entries[relative] = await fs.readFile(full, 'utf8');
      }
    }
  };
  await walk(root);
  return entries;
}
