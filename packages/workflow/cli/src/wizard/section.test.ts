import { describe, expect, it } from 'vitest';
import {
  AGENT_ANTIGRAVITY,
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  type AgentsSetting,
  type EffortDefaults,
  type EffortSetting,
  KIND_MULTISELECT,
  KIND_NUMBER,
  KIND_OPTIONS_MULTISELECT,
  KIND_ROLES_LIST,
  KIND_STAGE_CHOICES,
  KIND_TEXT_LIST,
  type ModelDefaults,
  type ModelsSetting,
  type Section as SectionSpec,
  type SectionKind,
} from '../config/index.js';
import { leftoverEffort } from './effort.test-harness.js';
import {
  ChecklistFormat,
  CommandFormat,
  ControlCharacterError,
  DuplicateItemError,
  EmptyItemError,
  InvalidNumberError,
  type ListFormat,
  type Option,
  Section,
  UnusableRoleNameError,
} from './index.js';

function spec(kind: SectionKind): SectionSpec {
  return {
    id: 'test',
    title: 'Test',
    description: '',
    kind,
    targetFile: '',
    placeholder: '',
    options: [],
    default: '',
  };
}

function textListSection(content: string, format: ListFormat, existing: readonly string[] = []): Section {
  return new Section(spec(KIND_TEXT_LIST), {
    existing,
    file: { fileName: 'file.md', path: 'file.md', content, format },
  });
}

function rolesSection(existing: readonly string[] = []): Section {
  return new Section(spec(KIND_ROLES_LIST), {
    existing,
    dir: { name: 'roles', path: '/project/.yaawn/roles', filePath: (fileName) => `/project/.yaawn/roles/${fileName}` },
  });
}

function option(value: string): Option {
  return { value, label: value, selected: false };
}

describe('Section.add', () => {
  it('accepts new items and rejects blank, duplicate and control-character items', () => {
    const section = textListSection('', new CommandFormat(), ['npm test']);

    section.add('npm run lint');

    expect(() => section.add('   ')).toThrow(EmptyItemError);
    expect(() => section.add('`NPM TEST`')).toThrow(DuplicateItemError);
    expect(() => section.add(' npm run Lint ')).toThrow(DuplicateItemError);
    expect(() => section.add('rm\u001b[2J')).toThrow(ControlCharacterError);
    expect(section.added).toEqual(['npm run lint']);
  });
});

describe('Section.setSelected', () => {
  it('selects exactly the given values of a multiselect', () => {
    const section = new Section(spec(KIND_MULTISELECT), { options: [option('css'), option('ts'), option('go')] });

    section.setSelected(['ts', 'go']);
    expect(section.selectedValues()).toEqual(['ts', 'go']);

    section.setSelected([]);
    expect(section.selectedValues()).toEqual([]);
  });
});

describe('Section options-multiselect', () => {
  function perspectivesSection(): Section {
    return new Section(spec(KIND_OPTIONS_MULTISELECT), {
      options: [
        { value: 'correctness', label: 'Correctness & robustness', hint: 'Also the plan check', selected: true },
        { value: 'security', label: 'Security & privacy', hint: '', selected: true },
      ],
      note: 'Read me first.',
    });
  }

  it("is chosen from options and keeps each option's hint and the note", () => {
    const section = perspectivesSection();

    expect(section.isOptionsMultiselect()).toBe(true);
    expect(section.hasOptions()).toBe(true);
    expect(section.isNumber()).toBe(false);
    expect(section.options.map((choice) => choice.hint)).toEqual(['Also the plan check', '']);
    expect(section.note).toBe('Read me first.');
  });

  it('switches every option off when none is selected', () => {
    const section = perspectivesSection();

    section.setSelected([]);

    expect(section.switches()).toEqual({ correctness: false, security: false });
  });

  it('switches on exactly the selected options', () => {
    const section = perspectivesSection();

    section.setSelected(['security']);

    expect(section.switches()).toEqual({ correctness: false, security: true });
  });
});

describe('Section number', () => {
  function cyclesSection(preset = 1): Section {
    return new Section(spec(KIND_NUMBER), { preset });
  }

  it('is typed, not chosen from options, and shows its preset as current', () => {
    const section = cyclesSection();

    expect(section.isNumber()).toBe(true);
    expect(section.hasOptions()).toBe(false);
    expect(section.currentNumber()).toBe(1);
    expect(section.note).toBe('');
  });

  it.each(['0', '-2', '1.5', 'three', '1e3', '0x3', '+3', '9007199254740993'])(
    'refuses %j as it is no whole number from 1',
    (typed) => {
      expect(cyclesSection().checkNumber(typed)).toEqual({ status: 'invalid' });
    },
  );

  it.each([
    ['3', 3],
    [' 12 ', 12],
    ['1', 1],
  ])('accepts %j as %d', (typed, expected) => {
    expect(cyclesSection().checkNumber(typed)).toEqual({ status: 'accepted', value: expected });
  });

  it('takes a typed whole number and keeps the current one on an empty answer', () => {
    const section = cyclesSection(2);

    section.setNumber('  ');
    expect(section.currentNumber()).toBe(2);
    section.setNumber('3');
    expect(section.currentNumber()).toBe(3);
  });

  it('refuses an invalid number without changing the current one', () => {
    const section = cyclesSection(2);

    expect(() => section.setNumber('0')).toThrow(InvalidNumberError);
    expect(section.currentNumber()).toBe(2);
  });
});

describe('Section.updatedContent', () => {
  it('appends the added items to the file content', () => {
    const section = textListSection('# DoD\n', new ChecklistFormat());

    section.add('Docs updated');

    expect(section.updatedContent()).toBe('# DoD\n- [ ] Docs updated\n');
  });
});

describe('Section.checkRoleName', () => {
  it.each([
    ['blank', '   ', { status: 'empty' }],
    ['escape sequence', 'Owner\u001b[2J', { status: 'control-character' }],
    ['line break', 'Product\nOwner', { status: 'control-character' }],
    ['no letter or digit', '???', { status: 'unusable' }],
    ['Windows device name', 'CON', { status: 'unusable' }],
    ['existing role file', 'Product Owner', { status: 'duplicate', fileName: 'product-owner.role.md' }],
    ['existing role file by slug', 'product_owner', { status: 'duplicate', fileName: 'product-owner.role.md' }],
    [
      'new role with a dash',
      '  Product Owner - Lead ',
      { status: 'accepted', name: 'Product Owner - Lead', fileName: 'product-owner-lead.role.md' },
    ],
  ])('checks a %s', (_name, name, expected) => {
    expect(rolesSection(['product-owner.role.md']).checkRoleName(name)).toEqual(expected);
  });

  it('rejects a name whose file was added in this session', () => {
    const section = rolesSection();

    section.addRole({ name: 'Developer', description: 'Writes code', goals: '' });

    expect(section.checkRoleName(' DEVELOPER ')).toEqual({ status: 'duplicate', fileName: 'developer.role.md' });
  });
});

describe('Section.checkRoleText', () => {
  it.each([
    ['empty', '', { status: 'accepted', text: '' }],
    ['dash', '  ship - fast ', { status: 'accepted', text: 'ship - fast' }],
    ['control character', 'ship\u0007fast', { status: 'control-character' }],
  ])('checks %s goals text', (_name, text, expected) => {
    expect(rolesSection().checkRoleText(text)).toEqual(expected);
  });
});

describe('Section.checkRoleDescription', () => {
  it.each([
    ['empty', '', { status: 'empty' }],
    ['blank', '   ', { status: 'empty' }],
    ['dash', '  ships - fast ', { status: 'accepted', text: 'ships - fast' }],
    ['control character', 'ships\u0007fast', { status: 'control-character' }],
  ])('checks a %s description', (_name, text, expected) => {
    expect(rolesSection().checkRoleDescription(text)).toEqual(expected);
  });
});

describe('Section.addRole', () => {
  it('keeps the trimmed role with dashes intact', () => {
    const section = rolesSection();

    section.addRole({ name: ' Product Owner - Lead ', description: ' Owns - the backlog ', goals: '' });

    expect(section.roles).toEqual([{ name: 'Product Owner - Lead', description: 'Owns - the backlog', goals: '' }]);
  });

  it('accepts empty goals', () => {
    const section = rolesSection();

    section.addRole({ name: 'Developer', description: 'Writes code', goals: '   ' });

    expect(section.roles).toEqual([{ name: 'Developer', description: 'Writes code', goals: '' }]);
  });

  it.each([
    ['an empty name', { name: ' ', description: 'Writes code', goals: '' }, EmptyItemError],
    ['an empty description', { name: 'Dev', description: '   ', goals: '' }, EmptyItemError],
    ['an unusable name', { name: '---', description: 'Writes code', goals: '' }, UnusableRoleNameError],
    ['a device name', { name: 'nul', description: 'Writes code', goals: '' }, UnusableRoleNameError],
    ['an existing role file', { name: 'Product Owner', description: 'Writes code', goals: '' }, DuplicateItemError],
    ['a control character in the name', { name: 'Dev\u0000', description: 'Writes code', goals: '' }, ControlCharacterError],
    ['a control character in the description', { name: 'Dev', description: 'a\u001bb', goals: '' }, ControlCharacterError],
    ['a control character in the goals', { name: 'Dev', description: 'Writes code', goals: 'a\u009bb' }, ControlCharacterError],
  ])('rejects %s', (_name, role, expected) => {
    const section = rolesSection(['product-owner.role.md']);

    expect(() => section.addRole(role)).toThrow(expected);
    expect(section.roles).toEqual([]);
  });

  it('names the clashing role file', () => {
    const section = rolesSection(['product-owner.role.md']);

    let error: unknown;
    try {
      section.addRole({ name: 'Product-Owner', description: 'Writes code', goals: '' });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(DuplicateItemError);
    expect((error as DuplicateItemError).item).toBe('product-owner.role.md');
  });

  it('rejects a second role with the same file name', () => {
    const section = rolesSection();
    section.addRole({ name: 'Développeur', description: 'Écrit du code', goals: '' });

    expect(() => section.addRole({ name: 'developpeur', description: '', goals: '' })).toThrow(DuplicateItemError);
    expect(section.roles).toHaveLength(1);
  });
});

const MODEL_DEFAULTS: ModelDefaults = {
  claude: { implement: 'opus', summarize: 'opus', review: 'sonnet', fix: 'opus', verify: 'opus' },
  vibe: { implement: 'v-model', summarize: 'v-model', review: 'v-model', fix: 'v-model', verify: 'v-model' },
  codex: { implement: 'c-implement', summarize: 'c-summarize', review: 'c-review', fix: 'c-fix', verify: 'c-verify' },
  antigravity: { implement: 'a-model', summarize: 'a-model', review: 'a-model', fix: 'a-model', verify: 'a-model' },
};

const STAGE_AGENT_OPTIONS = [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX, AGENT_ANTIGRAVITY].map(option);

const ALL_CODEX = {
  implement: AGENT_CODEX,
  summarize: AGENT_CODEX,
  review: AGENT_CODEX,
  fix: AGENT_CODEX,
  verify: AGENT_CODEX,
} as const;

function modelsSection(previous?: ModelsSetting): Section {
  return new Section(spec(KIND_STAGE_CHOICES), {
    options: STAGE_AGENT_OPTIONS,
    models: { defaults: MODEL_DEFAULTS, previous },
    previousAgents: ALL_CODEX,
  });
}

describe('Section stage agents', () => {
  it('is a stage-choices section', () => {
    expect(modelsSection().isStageChoices()).toBe(true);
  });

  it('preselects only a saved agent that is still an option', () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), {
      options: [option(AGENT_CLAUDE)],
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_CODEX },
    });

    expect(section.preselectedAgent('implement')).toBe(AGENT_CLAUDE);
    expect(section.preselectedAgent('review')).toBeUndefined();
    expect(section.preselectedAgent('fix')).toBeUndefined();
  });

  it('takes only an offered agent per stage and chooses the agent of every stage that has one', () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), {
      options: [option(AGENT_CLAUDE), option(AGENT_VIBE)],
      previousAgents: { fix: AGENT_VIBE },
    });

    section.setStageAgent('implement', AGENT_CLAUDE);
    section.setStageAgent('review', AGENT_CODEX);
    section.setStageAgent('summarize', 'nope');

    expect(section.chosenAgents()).toEqual({ implement: AGENT_CLAUDE, fix: AGENT_VIBE });
  });

  it('brings back an option an earlier narrowing dropped', () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), { options: STAGE_AGENT_OPTIONS });

    section.keepOptions([AGENT_CODEX]);
    section.keepOptions([AGENT_CODEX, AGENT_CLAUDE]);

    expect(section.options.map((offered) => offered.value)).toEqual([AGENT_CLAUDE, AGENT_CODEX]);
  });

  it('falls back to the saved agent once the agent chosen in this run is no longer an option', () => {
    const section = new Section(spec(KIND_STAGE_CHOICES), {
      options: STAGE_AGENT_OPTIONS,
      previousAgents: { implement: AGENT_CODEX },
    });
    section.setStageAgent('implement', AGENT_CLAUDE);

    section.keepOptions([AGENT_CODEX]);

    expect(section.stageAgent('implement')).toBe(AGENT_CODEX);
  });
});

describe('Section models', () => {
  it('asks the models with default models', () => {
    expect(modelsSection().asksModels()).toBe(true);
  });

  it('does not ask the models without default models', () => {
    expect(new Section(spec(KIND_STAGE_CHOICES), { options: STAGE_AGENT_OPTIONS }).asksModels()).toBe(false);
  });

  it("shows the stage agent's default model as current", () => {
    const section = modelsSection();

    expect(section.currentModel('review')).toBe('c-review');

    section.setStageAgent('review', AGENT_CLAUDE);

    expect(section.defaultModel('review')).toBe('sonnet');
    expect(section.currentModel('review')).toBe('sonnet');
  });

  it('shows a previously saved model as current', () => {
    const section = modelsSection({ review: 'saved-review' });

    expect(section.currentModel('review')).toBe('saved-review');
    expect(section.currentModel('fix')).toBe('c-fix');
  });

  describe('after switching away from the agent a model was saved for', () => {
    function switchedAwaySection(): Section {
      const section = new Section(spec(KIND_STAGE_CHOICES), {
        options: STAGE_AGENT_OPTIONS,
        models: { defaults: MODEL_DEFAULTS, previous: { implement: 'opus' } },
        previousAgents: { implement: AGENT_CLAUDE },
      });
      section.setStageAgent('implement', AGENT_CODEX);
      return section;
    }

    it("suggests the new agent's default model instead of the saved one", () => {
      expect(switchedAwaySection().currentModel('implement')).toBe('c-implement');
    });

    it('does not save the stale model', () => {
      expect(switchedAwaySection().chosenModels()).not.toHaveProperty('implement');
    });
  });

  it('keeps the current model on an empty answer and takes any other name unchecked', () => {
    const section = modelsSection({ review: 'saved-review' });

    section.setModel('review', '   ');
    section.setModel('fix', ' no-such-model ');

    expect(section.currentModel('review')).toBe('saved-review');
    expect(section.currentModel('fix')).toBe('no-such-model');
  });

  it("chooses only the models that differ from the stage agent's defaults", () => {
    const section = modelsSection({ review: 'saved-review', fix: 'c-fix' });

    section.setModel('implement', 'my-model');
    section.setModel('verify', 'c-verify');

    expect(section.chosenModels()).toEqual({ implement: 'my-model', review: 'saved-review' });
  });
});

const EFFORT_DEFAULTS: EffortDefaults = {
  claude: { implement: 'high', summarize: 'high', review: 'high', fix: 'high', verify: 'high' },
  vibe: { implement: 'high', summarize: 'medium', review: 'max', fix: 'high', verify: 'max' },
  codex: { implement: 'high', summarize: 'medium', review: 'medium', fix: 'high', verify: 'medium' },
  antigravity: { implement: 'high', summarize: 'medium', review: 'low', fix: 'high', verify: 'high' },
};

function effortSection(previous?: EffortSetting): Section {
  return new Section(spec(KIND_STAGE_CHOICES), {
    options: STAGE_AGENT_OPTIONS,
    models: { defaults: MODEL_DEFAULTS },
    effort: { defaults: EFFORT_DEFAULTS, previous },
    previousAgents: ALL_CODEX,
  });
}

describe('Section effort', () => {
  it('asks the effort of a stage whose agent takes one', () => {
    expect(effortSection().asksEffort('review')).toBe(true);
  });

  it('asks the effort of a stage run by antigravity', () => {
    const section = effortSection();
    section.setStageAgent('review', AGENT_ANTIGRAVITY);

    expect(section.asksEffort('review')).toBe(true);
  });

  it("shows antigravity's default effort for its stage", () => {
    const section = effortSection();
    section.setStageAgent('review', AGENT_ANTIGRAVITY);

    expect(section.currentEffort('review')).toBe('low');
  });

  it('asks the effort of a stage run by vibe', () => {
    const section = effortSection();
    section.setStageAgent('fix', AGENT_VIBE);

    expect(section.asksEffort('fix')).toBe(true);
  });

  it("shows vibe's default effort for its stage", () => {
    const section = effortSection();
    section.setStageAgent('review', AGENT_VIBE);

    expect(section.currentEffort('review')).toBe('max');
  });

  it("saves an effort typed for a vibe stage that differs from vibe's default as the stage's effort", () => {
    const section = effortSection();
    section.setStageAgent('review', AGENT_VIBE);

    section.setEffort('review', 'low');

    expect(section.chosenEffort()).toEqual({ review: { default: 'low' } });
  });

  it("saves nothing for a vibe stage that keeps vibe's default effort", () => {
    const section = effortSection();
    section.setStageAgent('review', AGENT_VIBE);

    section.setEffort('review', 'max');

    expect(section.chosenEffort()).toEqual({});
  });

  it("shows the stage agent's default effort", () => {
    const section = effortSection();

    expect(section.currentEffort('review')).toBe('medium');
    section.setStageAgent('review', AGENT_CLAUDE);
    expect(section.currentEffort('review')).toBe('high');
  });

  it("shows the stage's saved effort and ignores a leftover per-model effort", () => {
    const section = effortSection(
      leftoverEffort({
        review: { default: 'low', models: { 'c-review': 'xhigh', other: 'high' } },
      }),
    );

    expect(section.currentEffort('review')).toBe('low');
  });

  it("keeps the stage's saved effort after switching to a model with a leftover per-model effort", () => {
    const section = effortSection(
      leftoverEffort({
        review: { default: 'low', models: { 'c-review': 'xhigh', other: 'high' } },
      }),
    );
    section.setModel('review', 'other');

    expect(section.currentEffort('review')).toBe('low');
  });

  describe('after switching away from the agent a stage effort was saved for', () => {
    function switchedAwaySection(): Section {
      const section = new Section(spec(KIND_STAGE_CHOICES), {
        options: STAGE_AGENT_OPTIONS,
        models: { defaults: MODEL_DEFAULTS },
        effort: { defaults: EFFORT_DEFAULTS, previous: { review: { default: 'low' } } },
        previousAgents: { review: AGENT_CLAUDE },
      });
      section.setStageAgent('review', AGENT_CODEX);
      return section;
    }

    it("suggests the new agent's default effort instead of the saved stage effort", () => {
      expect(switchedAwaySection().currentEffort('review')).toBe('medium');
    });

    it('drops the stale stage effort', () => {
      expect(switchedAwaySection().chosenEffort()).toEqual({});
    });
  });

  it('keeps the current effort on an empty answer and takes any other level unchecked', () => {
    const section = effortSection({ review: { default: 'low' } });

    section.setEffort('review', '  ');
    section.setEffort('fix', ' no-such-level ');

    expect(section.currentEffort('review')).toBe('low');
    expect(section.currentEffort('fix')).toBe('no-such-level');
  });

  it('shows the default effort for a stage with only per-model efforts', () => {
    const section = effortSection(
      leftoverEffort({
        review: { models: { 'c-review': 'xhigh' } },
      }),
    );

    expect(section.currentEffort('review')).toBe('medium');
  });

  it('saves nothing for a stage with only per-model efforts', () => {
    const section = effortSection(
      leftoverEffort({
        review: { models: { 'c-review': 'xhigh' } },
      }),
    );

    expect(section.chosenEffort()).toEqual({});
  });

  it('chooses only the efforts that differ from the defaults and drops leftover per-model efforts', () => {
    const section = effortSection(
      leftoverEffort({
        review: { models: { 'c-review': 'low', other: 'high' } },
        fix: { default: 'low', models: { 'c-fix': 'xhigh' } },
      }),
    );

    section.setEffort('implement', 'high');
    section.setEffort('summarize', 'xhigh');
    section.setEffort('review', 'medium');
    section.setEffort('fix', 'high');

    expect(section.chosenEffort()).toEqual({
      summarize: { default: 'xhigh' },
    });
  });
});

describe('Section saved model and effort per stage agent', () => {
  function savedClaudeSection(previousAgents: AgentsSetting = { implement: AGENT_CLAUDE }): Section {
    return new Section(spec(KIND_STAGE_CHOICES), {
      options: STAGE_AGENT_OPTIONS,
      models: { defaults: MODEL_DEFAULTS, previous: { implement: 'my-model' } },
      effort: { defaults: EFFORT_DEFAULTS, previous: { implement: { default: 'low' } } },
      previousAgents,
    });
  }

  describe('while the agent stays unchanged', () => {
    function unchangedAgentSection(): Section {
      const section = savedClaudeSection();
      section.setStageAgent('implement', AGENT_CLAUDE);
      return section;
    }

    it('suggests the saved model', () => {
      expect(unchangedAgentSection().currentModel('implement')).toBe('my-model');
    });

    it('suggests the saved effort', () => {
      expect(unchangedAgentSection().currentEffort('implement')).toBe('low');
    });

    it('saves the saved model', () => {
      expect(unchangedAgentSection().chosenModels()).toEqual({ implement: 'my-model' });
    });

    it('saves the saved effort', () => {
      expect(unchangedAgentSection().chosenEffort()).toEqual({ implement: { default: 'low' } });
    });
  });

  describe('after switching the agent away', () => {
    function switchedAwaySection(): Section {
      const section = savedClaudeSection();
      section.setStageAgent('implement', AGENT_CODEX);
      return section;
    }

    it("suggests the new agent's default model", () => {
      expect(switchedAwaySection().currentModel('implement')).toBe('c-implement');
    });

    it("suggests the new agent's default effort", () => {
      expect(switchedAwaySection().currentEffort('implement')).toBe('high');
    });
  });

  describe('after switching the agent away and back', () => {
    function switchedBackSection(): Section {
      const section = savedClaudeSection();
      section.setStageAgent('implement', AGENT_CODEX);
      section.setStageAgent('implement', AGENT_CLAUDE);
      return section;
    }

    it('suggests the saved model again', () => {
      expect(switchedBackSection().currentModel('implement')).toBe('my-model');
    });

    it('suggests the saved effort again', () => {
      expect(switchedBackSection().currentEffort('implement')).toBe('low');
    });

    it('saves the saved model again', () => {
      expect(switchedBackSection().chosenModels()).toEqual({ implement: 'my-model' });
    });

    it('saves the saved effort again', () => {
      expect(switchedBackSection().chosenEffort()).toEqual({ implement: { default: 'low' } });
    });
  });

  describe('for a stage with no saved agent', () => {
    function noSavedAgentSection(): Section {
      const section = savedClaudeSection({});
      section.setStageAgent('implement', AGENT_CODEX);
      return section;
    }

    it("suggests the chosen agent's default model", () => {
      expect(noSavedAgentSection().currentModel('implement')).toBe('c-implement');
    });

    it("suggests the chosen agent's default effort", () => {
      expect(noSavedAgentSection().currentEffort('implement')).toBe('high');
    });

    it('saves no model', () => {
      expect(noSavedAgentSection().chosenModels()).toEqual({});
    });

    it('saves no effort', () => {
      expect(noSavedAgentSection().chosenEffort()).toEqual({});
    });
  });

  describe('with a model and effort typed after switching the agent', () => {
    function typedAfterSwitchSection(): Section {
      const section = savedClaudeSection();
      section.setStageAgent('implement', AGENT_CODEX);
      section.setModel('implement', 'opus');
      section.setEffort('implement', 'no-such-level');
      return section;
    }

    it('takes the typed model unchecked', () => {
      expect(typedAfterSwitchSection().currentModel('implement')).toBe('opus');
    });

    it('takes the typed effort unchecked', () => {
      expect(typedAfterSwitchSection().currentEffort('implement')).toBe('no-such-level');
    });

    it('saves the typed model', () => {
      expect(typedAfterSwitchSection().chosenModels()).toEqual({ implement: 'opus' });
    });

    it('saves the typed effort', () => {
      expect(typedAfterSwitchSection().chosenEffort()).toEqual({ implement: { default: 'no-such-level' } });
    });
  });
});
