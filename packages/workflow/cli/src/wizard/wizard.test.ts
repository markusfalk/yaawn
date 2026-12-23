import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AGENT_ANTIGRAVITY,
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  type Agent,
  type AgentsSetting,
  CHOICE_NO,
  CHOICE_YES,
  type Config,
  fill,
  isAgent,
  KIND_SINGLE_SELECT,
  KIND_STAGE_CHOICES,
  KIND_TEXT_LIST,
  loadConfig,
  MODEL_STAGES,
  type EffortDefaults,
  type ModelDefaults,
  PathEscapeError,
  PULL_REQUEST_SECTION_ID,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVE_IDS,
  REVIEW_PERSPECTIVES_SECTION_ID,
} from '../config/index.js';
import {
  FileChangeConflictError,
  planFileChanges,
  writeFileChanges,
} from '../sync/index.js';
import { leftoverEffort } from './effort.test-harness.js';
import {
  type BuildInput,
  type BuildOutput,
  buildWizard,
  type CheckboxChoice,
  DuplicateItemError,
  type Option,
  type PromptContext,
  type Prompts,
  readRoleDirs,
  readSeededFiles,
  runWizard,
  Section,
  type SectionEffort,
  type SectionModels,
  type SelectChoice,
  Wizard,
} from './index.js';

const packageConfigRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** The default models the agent payload ships, read straight from the package. */
const bundledModelDefaults = JSON.parse(
  readFileSync(
    path.join(packageConfigRoot, 'agents', 'lib', 'yaawn-model-defaults.json'),
    'utf8',
  ),
) as ModelDefaults;

/** The default thinking efforts the agent payload ships, read straight from the package. */
const bundledEffortDefaults = JSON.parse(
  readFileSync(
    path.join(packageConfigRoot, 'agents', 'lib', 'yaawn-effort-defaults.json'),
    'utf8',
  ),
) as EffortDefaults;

function pullRequestSection(selected?: string): Section {
  const section = new Section(
    {
      id: PULL_REQUEST_SECTION_ID,
      title: 'Pull Request After Verification',
      description: '',
      kind: KIND_SINGLE_SELECT,
      targetFile: '',
      placeholder: '',
      options: [
        { value: CHOICE_YES, label: 'Yes' },
        { value: CHOICE_NO, label: 'No' },
      ],
      default: CHOICE_YES,
    },
    {
      options: [
        { value: CHOICE_YES, label: 'Yes', selected: false },
        { value: CHOICE_NO, label: 'No', selected: false },
      ],
    },
  );
  section.setSelected([selected]);
  return section;
}

function textListSection(id: string): Section {
  return new Section({
    id,
    title: id,
    description: '',
    kind: KIND_TEXT_LIST,
    targetFile: '',
    placeholder: '',
    options: [],
    default: '',
  });
}

function perspectivesSection(wizard: Wizard): Section {
  const section = wizard.sections.find((candidate) => candidate.isOptionsMultiselect());
  if (section === undefined) {
    throw new Error('no review perspectives section');
  }
  return section;
}

/** The wizard's section with the given id; fails the test when the wizard does not ask it. */
function sectionById(wizard: Wizard, id: string): Section {
  const section = wizard.sections.find((candidate) => candidate.id === id);
  if (section === undefined) {
    throw new Error(`the wizard has no ${id} section`);
  }
  return section;
}

function rolesSection(wizard: Wizard): Section {
  const section = wizard.sections.find((candidate) => candidate.isRolesList());
  if (section === undefined) {
    throw new Error('the wizard has no roles-list section');
  }
  return section;
}

describe('Wizard', () => {
  it('falls back to the given languages when empty', () => {
    expect(new Wizard([]).selectedLanguages(['ts'])).toEqual(['ts']);
  });

  it('returns no stage choices without a stage-choices section', () => {
    const result = new Wizard([textListSection('a')]).result({
      repoAgents: [AGENT_CLAUDE],
      verificationOpensPullRequest: true,
      languages: [],
    });

    expect(result.agents).toBeUndefined();
    expect(result.models).toBeUndefined();
    expect(result.effort).toBeUndefined();
    expect(result.reviewPerspectives).toBeUndefined();
    expect(result.reviewCycles).toBeUndefined();
  });

  it('falls back to the given repo agents without an agents section', () => {
    expect(
      new Wizard([textListSection('a')]).selectedRepoAgents([AGENT_VIBE]),
    ).toEqual([AGENT_VIBE]);
  });

  it('links a stage agent even when it is not among the repo agents', () => {
    const stages = new Section(
      {
        id: 'stage-choices',
        title: 'Overnight Stages',
        description: '',
        kind: KIND_STAGE_CHOICES,
        targetFile: '',
        placeholder: '',
        options: [
          { value: AGENT_CLAUDE, label: 'Claude Code' },
          { value: AGENT_CODEX, label: 'OpenAI Codex' },
        ],
        default: '',
      },
      {
        options: [
          { value: AGENT_CLAUDE, label: 'Claude Code', selected: false },
          { value: AGENT_CODEX, label: 'OpenAI Codex', selected: false },
        ],
        previousAgents: { implement: AGENT_CODEX, review: AGENT_CLAUDE },
      },
    );
    const result = new Wizard([stages]).result({
      repoAgents: [AGENT_CODEX],
      verificationOpensPullRequest: true,
      languages: [],
    });

    expect(result.repoAgents).toEqual([AGENT_CODEX, AGENT_CLAUDE]);
  });

  it.each([
    [true, true],
    [false, false],
  ])(
    'falls back to %s without a pull-request section',
    (fallback, expected) => {
      expect(
        new Wizard([textListSection('a')]).selectedVerificationOpensPullRequest(
          fallback,
        ),
      ).toBe(expected);
    },
  );

  it.each([
    [CHOICE_YES, false, true],
    [CHOICE_NO, true, false],
    [undefined, false, false],
  ])(
    'maps the pull-request choice %s to a boolean',
    (selected, fallback, expected) => {
      expect(
        new Wizard([
          pullRequestSection(selected),
        ]).selectedVerificationOpensPullRequest(fallback),
      ).toBe(expected);
    },
  );
});

describe('buildWizard', () => {
  let config: Config;
  let packageRoot: string;
  let projectRoot: string;

  beforeEach(async () => {
    config = loadConfig(packageConfigRoot);
    packageRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-wizard-package-')),
    );
    projectRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-wizard-project-')),
    );
  });

  afterEach(async () => {
    await fs.rm(packageRoot, { recursive: true, force: true });
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  async function writeFile(
    root: string,
    relative: string,
    content: string,
  ): Promise<void> {
    const filePath = path.join(root, ...relative.split('/'));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
  }

  function projectPath(relative: string): string {
    return path.join(projectRoot, ...relative.split('/'));
  }

  async function expectMissing(relative: string): Promise<void> {
    await expect(fs.lstat(projectPath(relative))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  }

  function build(
    languages: readonly Option[] = [],
    agents: Partial<BuildInput> = {},
  ): BuildOutput {
    const previousPullRequest =
      config.previousVerificationOpensPullRequest(projectRoot);
    return buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      roleDirs: readRoleDirs(config, projectRoot),
      languages,
      previousAgents: config.previousAgents(projectRoot),
      previousChoices: {
        [PULL_REQUEST_SECTION_ID]:
          previousPullRequest === undefined
            ? undefined
            : previousPullRequest
              ? CHOICE_YES
              : CHOICE_NO,
      },
      ...agents,
    });
  }

  it('builds every section from the project and package files', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-definition-of-done.md',
      '# DoD\n- [ ] Tests pass\n',
    );
    await writeFile(
      packageRoot,
      'yaawn/yaawn-verification-commands.md',
      '# Commands\n',
    );
    await writeFile(
      projectRoot,
      '.yaawn/roles/Account-Owner.role.md',
      '# Account Owner\n',
    );
    await writeFile(projectRoot, '.yaawn/roles/notes.md', 'not a role\n');

    const { wizard, skipped } = build([
      { value: 'ts', label: 'TypeScript', selected: true },
    ]);

    expect(skipped).toEqual([]);
    expect(wizard.length).toBe(10);
    expect(wizard.sections[0]?.isAgentsMultiselect()).toBe(true);
    expect(sectionById(wizard, 'stage-choices').isStageChoices()).toBe(true);
    expect(sectionById(wizard, 'stage-choices').chosenAgents()).toEqual({});
    expect(sectionById(wizard, REVIEW_PERSPECTIVES_SECTION_ID).isOptionsMultiselect()).toBe(true);
    expect(sectionById(wizard, REVIEW_CYCLES_SECTION_ID).isNumber()).toBe(true);
    expect(sectionById(wizard, 'definition-of-done').existing).toEqual(['Tests pass']);
    expect(sectionById(wizard, PULL_REQUEST_SECTION_ID).isSingleSelect()).toBe(true);
    expect(sectionById(wizard, PULL_REQUEST_SECTION_ID).selectedValue()).toBe(CHOICE_YES);
    expect(sectionById(wizard, 'user-roles').isRolesList()).toBe(true);
    expect(sectionById(wizard, 'user-roles').existing).toEqual(['account-owner.role.md']);
    expect(sectionById(wizard, 'user-roles').dir.name).toBe('roles');
    expect(sectionById(wizard, 'user-roles').dir.path).toBe(projectPath('.yaawn/roles'));
    expect(wizard.selectedLanguages([])).toEqual(['ts']);
  });

  it('skips sections with missing files and the language section without options', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-definition-of-done.md',
      '# DoD\n',
    );

    const { wizard, skipped } = build();

    expect(wizard.length).toBe(8);
    expect(skipped.map((section) => section.fileName)).toEqual([
      'yaawn-verification-commands.md',
    ]);
    expect(wizard.multiselect()).toBeUndefined();
    expect(rolesSection(wizard).existing).toEqual([]);
    await expectMissing('.yaawn/roles');
  });

  it('skips the roles section without a role directory', () => {
    const { wizard, skipped } = buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      languages: [],
    });

    expect(wizard.sections.some((section) => section.isRolesList())).toBe(
      false,
    );
    expect(skipped).toContainEqual({
      id: 'user-roles',
      fileName: 'roles',
      path: '',
    });
  });

  it('finds no roles when a file stands in place of the roles directory', async () => {
    await writeFile(projectRoot, '.yaawn/roles', 'not a directory');

    expect(rolesSection(build().wizard).existing).toEqual([]);
    expect(await fs.readFile(projectPath('.yaawn/roles'), 'utf8')).toBe(
      'not a directory',
    );
  });

  it('rejects a roles directory symlinked outside the project', async () => {
    const outside = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-wizard-outside-')),
    );
    try {
      await fs.mkdir(projectPath('.yaawn'), { recursive: true });
      await fs.symlink(outside, projectPath('.yaawn/roles'));

      expect(() => readRoleDirs(config, projectRoot)).toThrow(PathEscapeError);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects a role whose file already exists', async () => {
    await writeFile(projectRoot, '.yaawn/roles/product-owner.role.md', 'mine');
    const section = rolesSection(build().wizard);

    expect(section.checkRoleName('Product Owner')).toEqual({
      status: 'duplicate',
      fileName: 'product-owner.role.md',
    });
    expect(() =>
      section.addRole({
        name: 'Product Owner',
        description: 'Owns the backlog',
        goals: '',
      }),
    ).toThrow(DuplicateItemError);
  });

  it('writes one file per role into a new roles directory', async () => {
    const { wizard } = build();
    const section = rolesSection(wizard);
    section.addRole({
      name: 'Product Owner - Lead',
      description: 'Owns - the backlog',
      goals: 'ship - fast',
    });
    section.addRole({
      name: 'Developer',
      description: 'Writes code',
      goals: '',
    });
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(changes).toEqual([
      {
        fileName: 'roles/product-owner-lead.role.md',
        path: projectPath('.yaawn/roles/product-owner-lead.role.md'),
        content:
          '# Product Owner - Lead\n\nOwns - the backlog\n\n## Goals\n\nship - fast\n',
        added: 1,
        createOnly: true,
      },
      {
        fileName: 'roles/developer.role.md',
        path: projectPath('.yaawn/roles/developer.role.md'),
        content: '# Developer\n\nWrites code\n\n## Goals\n',
        added: 1,
        createOnly: true,
      },
    ]);
    expect((await fs.readdir(projectPath('.yaawn/roles'))).sort()).toEqual([
      'developer.role.md',
      'product-owner-lead.role.md',
    ]);
    expect(
      await fs.readFile(
        projectPath('.yaawn/roles/product-owner-lead.role.md'),
        'utf8',
      ),
    ).toBe(changes[0]?.content);
  });

  it('writes no role file and no roles directory without roles', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-definition-of-done.md',
      '# DoD\n',
    );
    const { wizard } = build();
    sectionById(wizard, 'definition-of-done').add('Docs updated');
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(changes.map((change) => change.fileName)).toEqual([
      'yaawn-definition-of-done.md',
    ]);
    await expectMissing('.yaawn/roles');
  });

  it('refuses to overwrite a role file created after the wizard was built', async () => {
    const { wizard } = build();
    rolesSection(wizard).addRole({
      name: 'Developer',
      description: 'Writes code',
      goals: '',
    });
    await writeFile(projectRoot, '.yaawn/roles/developer.role.md', 'mine');

    expect(() => planFileChanges(projectRoot, wizard.changes())).toThrow(
      FileChangeConflictError,
    );
    expect(
      await fs.readFile(projectPath('.yaawn/roles/developer.role.md'), 'utf8'),
    ).toBe('mine');
  });

  it('writes only the changes that add items', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-definition-of-done.md',
      '# DoD\n',
    );
    await writeFile(
      packageRoot,
      'yaawn/yaawn-verification-commands.md',
      '# Commands\n',
    );
    const { wizard } = build();
    sectionById(wizard, 'definition-of-done').add('Docs updated');
    const changes = wizard.changes();

    await writeFileChanges(projectRoot, planFileChanges(projectRoot, changes));

    expect(
      await fs.readFile(
        path.join(projectRoot, '.yaawn', 'yaawn-definition-of-done.md'),
        'utf8',
      ),
    ).toBe('# DoD\n- [ ] Docs updated\n');
    await expect(
      fs.stat(
        path.join(projectRoot, '.yaawn', 'yaawn-verification-commands.md'),
      ),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(changes[1]?.added).toBe(0);
  });

  function stageChoices(wizard: Wizard): Section {
    const section = wizard.stageChoicesSection();
    if (section === undefined) {
      throw new Error('the wizard has no stage-choices section');
    }
    return section;
  }

  it.each([
    ['previous claude', '{"agents":{"review":"claude"}}', AGENT_CLAUDE],
    ['previous vibe', '{"agents":{"review":"vibe"}}', AGENT_VIBE],
    ['previous codex', '{"agents":{"review":"codex"}}', AGENT_CODEX],
    ['retired agent', '{"agents":{"review":"retired-agent"}}', undefined],
    ['unknown agent', '{"agents":{"review":"vim"}}', undefined],
    ['old agent key', '{"agent":"claude"}', undefined],
    ['unparsable', '{agents', undefined],
  ])(
    'preselects the stage agent for a %s setting',
    async (_name, settings, expected) => {
      await writeFile(projectRoot, '.yaawn/yaawn-settings.json', settings);

      const section = stageChoices(build().wizard);

      expect(section.preselectedAgent('review')).toBe(expected);
      expect(section.preselectedAgent('implement')).toBeUndefined();
    },
  );

  it('preselects no saved stage agent that is not linked once narrowed', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-settings.json',
      '{"agents":{"implement":"vibe","review":"claude"}}',
    );
    const { wizard } = build([], { linkedAgents: [AGENT_CLAUDE] });
    const section = stageChoices(wizard);

    wizard.narrow(section);

    expect(section.preselectedAgent('implement')).toBeUndefined();
    expect(section.preselectedAgent('review')).toBe(AGENT_CLAUDE);
  });

  it('checks no agent when none is requested, linked or saved, so the setup asks', () => {
    const { wizard } = build();

    expect(wizard.repoAgentsSection()?.selectedValues()).toEqual([]);
  });

  it('checks the requested agent alone, else the linked ones, else the saved stage agents', async () => {
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE, AGENT_VIBE],
      }).wizard.selectedRepoAgents([]),
    ).toEqual([AGENT_CLAUDE, AGENT_VIBE]);
    expect(
      build([], {
        linkedAgents: [AGENT_CLAUDE, AGENT_VIBE],
        requestedAgent: AGENT_CODEX,
      }).wizard.selectedRepoAgents([]),
    ).toEqual([AGENT_CODEX]);

    await writeFile(
      projectRoot,
      '.yaawn/yaawn-settings.json',
      '{"agents":{"implement":"vibe","summarize":"vibe","review":"claude"}}',
    );

    expect(build().wizard.selectedRepoAgents([])).toEqual([
      AGENT_CLAUDE,
      AGENT_VIBE,
    ]);
  });

  it('offers only Claude Code, Mistral Vibe, OpenAI Codex and Google Antigravity (experimental) in the agents and the stage-choices section', () => {
    const expected = [
      { value: AGENT_CLAUDE, label: 'Claude Code' },
      { value: AGENT_VIBE, label: 'Mistral Vibe' },
      { value: AGENT_CODEX, label: 'OpenAI Codex' },
      { value: AGENT_ANTIGRAVITY, label: 'Google Antigravity (experimental)' },
    ];
    const valuesAndLabels = (section: Section | undefined) =>
      section?.options.map(({ value, label }) => ({ value, label }));

    const { wizard } = build();

    expect(wizard.sections[0]?.isAgentsMultiselect()).toBe(true);
    expect(valuesAndLabels(wizard.sections[0])).toEqual(expected);
    expect(valuesAndLabels(wizard.stageChoicesSection())).toEqual(expected);
  });

  it('narrows the stage-choices section to the checked agents', () => {
    const { wizard } = build([], {
      linkedAgents: [AGENT_CLAUDE, AGENT_CODEX],
    });
    const section = stageChoices(wizard);

    wizard.narrow(section);

    expect(section.options.map((option) => option.value)).toEqual([
      AGENT_CLAUDE,
      AGENT_CODEX,
    ]);
  });

  it.each([
    ['previous yes', '{"verificationOpensPullRequest":true}', CHOICE_YES, true],
    [
      'previous no',
      '{"agents":{"implement":"claude"},"verificationOpensPullRequest":false}',
      CHOICE_NO,
      false,
    ],
    ['missing key', '{"agents":{"implement":"claude"}}', CHOICE_YES, true],
    [
      'non-boolean value',
      '{"verificationOpensPullRequest":"no"}',
      CHOICE_YES,
      true,
    ],
    ['unparsable', '{verificationOpensPullRequest', CHOICE_YES, true],
  ])(
    'preselects the pull-request choice for a %s setting',
    async (_name, settings, expectedValue, expected) => {
      await writeFile(projectRoot, '.yaawn/yaawn-settings.json', settings);

      const { wizard } = build();

      expect(
        wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue(),
      ).toBe(expectedValue);
      expect(wizard.selectedVerificationOpensPullRequest(!expected)).toBe(
        expected,
      );
    },
  );

  it('keeps the stage agents and the pull-request choice apart', async () => {
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-settings.json',
      '{"agents":{"implement":"vibe"},"verificationOpensPullRequest":false}',
    );

    const { wizard } = build();
    stageChoices(wizard).setStageAgent('implement', AGENT_CLAUDE);

    expect(wizard.stageChoicesSection()?.id).not.toBe(PULL_REQUEST_SECTION_ID);
    expect(stageChoices(wizard).chosenAgents()).toEqual({
      implement: AGENT_CLAUDE,
    });
    expect(wizard.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue()).toBe(
      CHOICE_NO,
    );
  });

  it('builds the review perspectives and review cycles sections, all six on and 1 preset', () => {
    const { wizard } = build();

    const perspectives = sectionById(wizard, REVIEW_PERSPECTIVES_SECTION_ID);
    const cycles = sectionById(wizard, REVIEW_CYCLES_SECTION_ID);
    expect(perspectives.isOptionsMultiselect()).toBe(true);
    expect(perspectives.options.map((choice) => [choice.value, choice.label])).toEqual([
      ['correctness', 'Correctness & robustness'],
      ['security', 'Security & privacy'],
      ['api', 'API & contract design'],
      ['performance', 'Performance & scalability'],
      ['accessibility', 'Accessibility'],
      ['maintainability', 'Maintainability & clean code'],
    ]);
    expect(perspectives.selectedValues()).toEqual([...REVIEW_PERSPECTIVE_IDS]);
    expect(perspectives.note).toBe('');
    expect(cycles.isNumber()).toBe(true);
    expect(cycles.currentNumber()).toBe(1);
  });

  it('says that switching Correctness off also drops the plan check, and Maintainability the instruction files check', () => {
    const hints = new Map(
      perspectivesSection(build().wizard).options.map((choice) => [choice.value, choice.hint ?? '']),
    );

    expect(hints.get('correctness')).toMatch(/switching it off also switches off the check against the implementation plan and the acceptance criteria/i);
    expect(hints.get('maintainability')).toMatch(/switching it off also switches off the check against the project's instruction files/i);
    expect([...hints.values()].every((hint) => hint !== '')).toBe(true);
  });

  it('preselects the saved perspectives and review cycles', () => {
    const { wizard } = build([], {
      previousChoices: {
        [REVIEW_PERSPECTIVES_SECTION_ID]: ['security', 'api'],
        [REVIEW_CYCLES_SECTION_ID]: '3',
      },
    });

    expect(perspectivesSection(wizard).selectedValues()).toEqual(['security', 'api']);
    expect(sectionById(wizard, REVIEW_CYCLES_SECTION_ID).currentNumber()).toBe(3);
  });

  it('preselects no perspective when the saved choice switches all off', () => {
    const { wizard } = build([], {
      previousChoices: { [REVIEW_PERSPECTIVES_SECTION_ID]: [] },
    });

    expect(perspectivesSection(wizard).selectedValues()).toEqual([]);
  });

  it('keeps a note for the section it names', () => {
    const { wizard } = build([], {
      notes: { [REVIEW_PERSPECTIVES_SECTION_ID]: 'Six perspectives now.' },
    });

    expect(perspectivesSection(wizard).note).toBe('Six perspectives now.');
    expect(wizard.sections.filter((section) => section.note !== '')).toHaveLength(1);
  });

  it('builds the stage-choices section with the saved models as current', () => {
    const { wizard } = build([], {
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_CLAUDE },
      models: {
        defaults: bundledModelDefaults,
        previous: { review: 'saved-review' },
      },
    });

    const section = sectionById(wizard, 'stage-choices');
    expect(section.isStageChoices()).toBe(true);
    expect(section.currentModel('review')).toBe('saved-review');
    expect(section.currentModel('implement')).toBe(
      bundledModelDefaults.claude.implement,
    );
  });

  it('builds the stage-choices section with the saved efforts as current', () => {
    const { wizard } = build([], {
      previousAgents: { implement: AGENT_CLAUDE, review: AGENT_CLAUDE },
      models: { defaults: bundledModelDefaults },
      effort: {
        defaults: bundledEffortDefaults,
        previous: { review: { default: 'low' } },
      },
    });

    const section = stageChoices(wizard);
    expect(section.currentEffort('review')).toBe('low');
    expect(section.currentEffort('implement')).toBe(
      bundledEffortDefaults.claude.implement,
    );
  });

  it('keeps exactly one agent per stage, ignoring an agent that is not offered', () => {
    const section = stageChoices(build().wizard);

    section.setStageAgent('review', AGENT_CLAUDE);
    section.setStageAgent('review', 'vim');

    expect(section.chosenAgents()).toEqual({ review: AGENT_CLAUDE });
  });

  /** The steps of every group in asking order, by their wizard.json ids. */
  function groupedSteps(wizard: Wizard): { group: string; steps: string[] }[] {
    return wizard.groups.map((group) => ({
      group: group.title,
      steps: group.sections.map((section) => section.id),
    }));
  }

  /** Every group with every step, as wizard.json lists them. */
  const ALL_GROUPED_STEPS = [
    { group: 'Coding agents', steps: ['agents'] },
    {
      group: 'Team content',
      steps: [
        'definition-of-done',
        'verification-commands',
        'user-roles',
        'github-projects',
        'languages',
      ],
    },
    {
      group: 'Overnight run',
      steps: [
        'stage-choices',
        'review-perspectives',
        'review-cycles',
        'verification-opens-pull-request',
      ],
    },
  ];

  async function writeTeamLists(): Promise<void> {
    await writeFile(projectRoot, '.yaawn/yaawn-definition-of-done.md', '# DoD\n');
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-verification-commands.md',
      '# Commands\n',
    );
  }

  it('groups the steps into Coding agents, Team content and Overnight run, each in its asking order', async () => {
    await writeTeamLists();

    const { wizard } = build([{ value: 'ts', label: 'TypeScript', selected: true }]);

    expect(groupedSteps(wizard)).toEqual(ALL_GROUPED_STEPS);
  });

  it('says per group whether its answers are shared with the team or stay on this machine', async () => {
    await writeTeamLists();

    const { wizard } = build([{ value: 'ts', label: 'TypeScript', selected: true }]);

    expect(wizard.groups.map((group) => group.sharing)).toEqual([
      'Your choice of agents is shared with the team: the agent links created for the chosen agents are meant to be committed.',
      'The answers in this group are shared with the team and meant to be committed.',
      'The answers in this group stay on this machine and are git-ignored.',
    ]);
  });

  it("asks the groups' steps in the same order as the wizard's steps", async () => {
    await writeTeamLists();

    const { wizard } = build([{ value: 'ts', label: 'TypeScript', selected: true }]);

    expect(wizard.groups.flatMap((group) => group.sections)).toEqual(wizard.sections);
  });

  it('leaves the steps that do not apply to the project out of their group', () => {
    const { wizard } = build();

    expect(groupedSteps(wizard)).toEqual([
      { group: 'Coding agents', steps: ['agents'] },
      { group: 'Team content', steps: ['user-roles', 'github-projects'] },
      {
        group: 'Overnight run',
        steps: [
          'stage-choices',
          'review-perspectives',
          'review-cycles',
          'verification-opens-pull-request',
        ],
      },
    ]);
  });

  it('leaves the roles step out of Team content without a role directory', () => {
    const { wizard } = buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      languages: [],
    });

    expect(groupedSteps(wizard)[1]).toEqual({
      group: 'Team content',
      steps: ['github-projects'],
    });
  });

  it('groups the steps the same way for a project that is already set up', async () => {
    await writeTeamLists();
    await writeFile(
      projectRoot,
      '.yaawn/yaawn-settings.json',
      '{"agents":{"implement":"claude","review":"claude"}}',
    );
    await writeFile(
      projectRoot,
      '.yaawn/roles/account-owner.role.md',
      '# Account Owner\n',
    );

    const { wizard } = build([{ value: 'ts', label: 'TypeScript', selected: true }], {
      linkedAgents: [AGENT_CLAUDE],
      previousChoices: {
        [PULL_REQUEST_SECTION_ID]: CHOICE_NO,
        [REVIEW_PERSPECTIVES_SECTION_ID]: ['security'],
        [REVIEW_CYCLES_SECTION_ID]: '2',
      },
    });

    expect(groupedSteps(wizard)).toEqual(ALL_GROUPED_STEPS);
  });
});

interface AskedPrompt {
  /** The id of the section the prompt's context names. */
  readonly step: string | undefined;
  readonly message: string;
  readonly choices: readonly unknown[];
  /** The preselected choice or shown default; the checked choices of a checkbox. */
  readonly preset: unknown;
}

/** Records every prompt with the step its context names, its choices and its preset, and submits the preset like enter. */
class RecordingPrompts implements Prompts {
  readonly asked: AskedPrompt[] = [];
  readonly contexts: (PromptContext | undefined)[] = [];

  async select<Value>(
    config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
    },
    context?: PromptContext,
  ): Promise<Value> {
    this.record(context, {
      message: config.message,
      choices: config.choices.map((choice) => choice.value),
      preset: config.default,
    });
    const choice =
      config.choices.find((candidate) => candidate.value === config.default) ??
      config.choices[0];
    if (choice === undefined) {
      throw new Error('select without choices');
    }
    return choice.value;
  }

  async input(
    config: { message: string; default?: string },
    context?: PromptContext,
  ): Promise<string> {
    this.record(context, { message: config.message, choices: [], preset: config.default });
    return '';
  }

  async checkbox<Value>(
    config: { message: string; choices: readonly CheckboxChoice<Value>[] },
    context?: PromptContext,
  ): Promise<Value[]> {
    const checked = config.choices
      .filter((choice) => choice.checked)
      .map((choice) => choice.value);
    this.record(context, {
      message: config.message,
      choices: config.choices.map((choice) => choice.value),
      preset: checked,
    });
    return checked;
  }

  /** The first prompt asked for each step, in asking order. */
  firstPerStep(): AskedPrompt[] {
    return this.asked.filter(
      (prompt, index) =>
        this.asked.findIndex((other) => other.step === prompt.step) === index,
    );
  }

  private record(
    context: PromptContext | undefined,
    prompt: Omit<AskedPrompt, 'step'>,
  ): void {
    this.contexts.push(context);
    this.asked.push({ step: context?.step?.section.id, ...prompt });
  }
}

interface ScriptedAnswers {
  readonly agent?: string;
  readonly repoAgents?: readonly string[];
  readonly pullRequest?: string;
  readonly inputs?: readonly string[];
  readonly languages?: readonly string[];
  /** The answers of the agent selects in the order asked, one per overnight stage. */
  readonly stageAgents?: readonly string[];
  /** The perspectives checked in the review perspectives section; its preselection when omitted. */
  readonly perspectives?: readonly string[];
  /** The answers typed for the review cycles question, tried in order like inputs. */
  readonly reviewCycles?: readonly string[];
}

/** The title of the bundled review cycles question, which ScriptedPrompts answers from reviewCycles. */
const REVIEW_CYCLES_TITLE =
  loadConfig(packageConfigRoot).wizard.sections.find(
    (section) => section.id === REVIEW_CYCLES_SECTION_ID,
  )?.title ?? '';

function isPerspective(value: unknown): boolean {
  return (REVIEW_PERSPECTIVE_IDS as readonly unknown[]).includes(value);
}

/**
 * Answers like the linear prompts: an input answer that fails validation is
 * rejected and the next one is tried. An agent select takes the next
 * stageAgents answer, else agent; without an offered answer it submits its
 * preselection, else its first option, as enter does.
 */
class ScriptedPrompts implements Prompts {
  readonly rejections: string[] = [];
  readonly selects: string[][] = [];
  readonly inputPrompts: { message: string; default?: string | undefined }[] =
    [];
  /** Every agent select ("agent: <choices>") and input message in the order asked. */
  readonly asked: string[] = [];
  /** The preselection of every agent select in the order asked. */
  readonly agentDefaults: (string | undefined)[] = [];
  /** The review cycles questions with their shown number, kept apart from inputPrompts and asked. */
  readonly cyclesPrompts: { default?: string | undefined }[] = [];
  /** The review perspectives checkboxes in the order asked. */
  readonly perspectivesPrompts: { required?: boolean | undefined; choices: readonly CheckboxChoice<unknown>[] }[] = [];
  private readonly inputs: string[];
  private readonly stageAgents: string[];
  private readonly reviewCycles: string[];

  constructor(private readonly answers: ScriptedAnswers) {
    this.inputs = [...(answers.inputs ?? [])];
    this.stageAgents = [...(answers.stageAgents ?? [])];
    this.reviewCycles = [...(answers.reviewCycles ?? [])];
  }

  async select<Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }): Promise<Value> {
    const values = config.choices.map((choice) => String(choice.value));
    this.selects.push(values);
    if (values.every((value) => isAgent(value))) {
      this.asked.push(`agent: ${values.join(',')}`);
      this.agentDefaults.push(
        config.default === undefined ? undefined : String(config.default),
      );
      const wanted = this.stageAgents.shift() ?? this.answers.agent;
      const agent =
        config.choices.find((candidate) => String(candidate.value) === wanted) ??
        config.choices.find((candidate) => candidate.value === config.default) ??
        config.choices[0];
      if (agent === undefined) {
        throw new Error('agent select without choices');
      }
      return agent.value;
    }
    const choice = config.choices.find(
      (candidate) => String(candidate.value) === this.answers.pullRequest,
    );
    return choice?.value ?? (config.default as Value);
  }

  async input(config: {
    message: string;
    default?: string;
    validate?: (value: string) => boolean | string | Promise<boolean | string>;
  }): Promise<string> {
    const answers =
      config.message === REVIEW_CYCLES_TITLE ? this.reviewCycles : this.inputs;
    if (answers === this.reviewCycles) {
      this.cyclesPrompts.push({ default: config.default });
    } else {
      this.inputPrompts.push({ message: config.message, default: config.default });
      this.asked.push(config.message);
    }
    for (
      let answer = answers.shift();
      answer !== undefined;
      answer = answers.shift()
    ) {
      const verdict = (await config.validate?.(answer)) ?? true;
      if (verdict === true) {
        return answer;
      }
      this.rejections.push(String(verdict));
    }
    return '';
  }

  async checkbox<Value>(config: {
    choices: readonly CheckboxChoice<Value>[];
    required?: boolean;
  }): Promise<Value[]> {
    const perspectives = config.choices.every((choice) => isPerspective(choice.value));
    if (perspectives) {
      this.perspectivesPrompts.push({ required: config.required, choices: config.choices });
    }
    const answer = perspectives
      ? this.answers.perspectives
      : config.choices.every((choice) => isAgent(choice.value))
        ? this.answers.repoAgents
        : this.answers.languages;
    return config.choices
      .filter((choice) =>
        answer === undefined
          ? choice.checked
          : answer.includes(String(choice.value)),
      )
      .map((choice) => choice.value);
  }
}

function cancellingPrompts(): Prompts {
  const cancel = async (): Promise<never> => {
    throw Object.assign(new Error('cancelled'), { name: 'ExitPromptError' });
  };
  return { select: cancel, input: cancel, checkbox: cancel };
}

/** The same agent for every overnight stage, listed independently of MODEL_STAGES. */
function everyStage(agent: Agent): AgentsSetting {
  return {
    implement: agent,
    summarize: agent,
    review: agent,
    fix: agent,
    verify: agent,
  };
}

/** Ends the definition of done, verification commands, roles and projects lists, which are asked before the overnight stages. */
const EMPTY_TEAM_LISTS = ['', '', '', ''];

function discardingOutput(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

describe('runWizard', () => {
  const config = loadConfig(packageConfigRoot);
  const fallback = {
    repoAgents: [AGENT_CODEX],
    verificationOpensPullRequest: true,
    languages: [],
  } as const;
  let projectRoot: string;

  beforeEach(async () => {
    projectRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-wizard-run-')),
    );
  });

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  function wizardWithAllSections(
    models?: SectionModels,
    effort?: SectionEffort,
    previousAgents?: AgentsSetting,
  ): Wizard {
    const seed = { content: '# List\n', path: '' };
    return buildWizard(config, {
      models,
      effort,
      previousAgents,
      seededFiles: new Map([
        [
          'definitionOfDone',
          { fileName: 'yaawn-definition-of-done.md', ...seed },
        ],
        [
          'verificationCommands',
          { fileName: 'yaawn-verification-commands.md', ...seed },
        ],
      ]),
      roleDirs: readRoleDirs(config, projectRoot),
      languages: [
        { value: 'css', label: 'CSS', selected: true },
        { value: 'ts', label: 'TypeScript', selected: false },
      ],
    }).wizard;
  }

  it('asks one prompt per section and returns the choices', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE, AGENT_CODEX],
      agent: AGENT_CLAUDE,
      inputs: [
        'Docs updated',
        '',
        'npm test',
        '',
        'Product Owner - Lead',
        'Owns - the backlog',
        'ship - fast',
        '',
        'Roadmap',
        '',
      ],
      languages: ['ts'],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.agents).toEqual(everyStage(AGENT_CLAUDE));
    expect(result.repoAgents).toEqual([AGENT_CLAUDE, AGENT_CODEX]);
    expect(prompts.selects[0]).toEqual([AGENT_CLAUDE, AGENT_CODEX]);
    expect(result.verificationOpensPullRequest).toBe(true);
    expect(result.changes.map((change) => change.content)).toEqual([
      '# List\n- [ ] Docs updated\n',
      '# List\n- `npm test`\n',
      '# Product Owner - Lead\n\nOwns - the backlog\n\n## Goals\n\nship - fast\n',
    ]);
    expect(result.changes[2]).toMatchObject({
      fileName: 'roles/product-owner-lead.role.md',
      path: path.join(
        projectRoot,
        '.yaawn',
        'roles',
        'product-owner-lead.role.md',
      ),
      added: 1,
      createOnly: true,
    });
    expect(result.projectNames).toEqual(['Roadmap']);
    expect(result.languages).toEqual(['ts']);
  });

  it('returns false when the pull-request question is answered no', async () => {
    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: new ScriptedPrompts({
        repoAgents: [AGENT_VIBE],
        pullRequest: CHOICE_NO,
      }),
      context: { output: discardingOutput() },
    });

    expect(result.agents).toEqual(everyStage(AGENT_VIBE));
    expect(result.verificationOpensPullRequest).toBe(false);
  });

  it('asks every overnight stage its agent when only one agent is checked, offering only that agent', async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CLAUDE] });

    await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    const claudeSelect = `agent: ${AGENT_CLAUDE}`;
    expect(
      prompts.asked.filter((question) => question.startsWith('agent: ')),
    ).toEqual([
      claudeSelect,
      claudeSelect,
      claudeSelect,
      claudeSelect,
      claudeSelect,
    ]);
  });

  it('rejects a duplicate item with the duplicate message', async () => {
    const prompts = new ScriptedPrompts({ inputs: ['Docs', 'docs', ''] });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      fill(config.wizard.messages.duplicateItem, { item: 'docs' }),
    ]);
    expect(result.changes[0]?.added).toBe(1);
  });

  it('rejects duplicate and unusable role names with their messages', async () => {
    const prompts = new ScriptedPrompts({
      inputs: [
        '',
        '',
        'Developer',
        'Writes code',
        '',
        'developer',
        '???',
        'CON',
        '',
      ],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      fill(config.wizard.messages.duplicateRole, {
        file: 'roles/developer.role.md',
      }),
      config.wizard.messages.roleNameUnusable,
      config.wizard.messages.roleNameUnusable,
    ]);
    expect(
      result.changes
        .filter((change) => change.createOnly === true)
        .map((change) => change.content),
    ).toEqual(['# Developer\n\nWrites code\n\n## Goals\n']);
  });

  it('rejects an empty role description in the prompt and still accepts empty goals', async () => {
    const prompts = new ScriptedPrompts({
      inputs: ['', '', 'Developer', '', '   ', 'Writes code', '', ''],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.rejections).toEqual([
      config.wizard.messages.roleDescriptionEmpty,
      config.wizard.messages.roleDescriptionEmpty,
    ]);
    expect(
      result.changes
        .filter((change) => change.createOnly === true)
        .map((change) => change.content),
    ).toEqual(['# Developer\n\nWrites code\n\n## Goals\n']);
  });

  it('returns no role change when no role is entered', async () => {
    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: new ScriptedPrompts({}),
      context: { output: discardingOutput() },
    });

    expect(result.changes.map((change) => change.fileName)).toEqual([
      'yaawn-definition-of-done.md',
      'yaawn-verification-commands.md',
    ]);
  });

  /** The default shown by every model prompt, in the order asked. */
  function modelPromptDefaults(prompts: ScriptedPrompts): (string | undefined)[] {
    return prompts.inputPrompts
      .filter((prompt) => prompt.default !== undefined)
      .map((prompt) => prompt.default);
  }

  it('asks one model per stage showing the default of the stage agent chosen before', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE, AGENT_CODEX],
      agent: AGENT_CLAUDE,
    });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelPromptDefaults(prompts)).toEqual(
      MODEL_STAGES.map((stage) => bundledModelDefaults.claude[stage]),
    );
    expect(result.models).toEqual({});
  });

  it('shows the previously saved models as current and keeps them on enter', async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: 'saved-review' },
        },
        undefined,
        { review: AGENT_CODEX },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelPromptDefaults(prompts)).toEqual([
      bundledModelDefaults.codex.implement,
      bundledModelDefaults.codex.summarize,
      'saved-review',
      bundledModelDefaults.codex.fix,
      bundledModelDefaults.codex.verify,
    ]);
    expect(result.models).toEqual({ review: 'saved-review' });
  });

  it('returns any typed model name unchecked as the chosen models', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CODEX],
      inputs: [...EMPTY_TEAM_LISTS, 'no-such-model', '', '', '', '  '],
    });

    const result = await runWizard(
      wizardWithAllSections({
        defaults: bundledModelDefaults,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(prompts.rejections).toEqual([]);
    expect(result.models).toEqual({ implement: 'no-such-model' });
  });

  /**
   * Every model and effort prompt in the order asked. With the models and
   * effort sections following each other, that is per stage in MODEL_STAGES
   * order the model prompt, immediately followed by the stage's effort
   * prompt.
   */
  function modelEffortPrompts(
    prompts: ScriptedPrompts,
  ): { message: string; default?: string | undefined }[] {
    return prompts.inputPrompts.filter(
      (prompt) =>
        prompt.message.endsWith(' model') ||
        prompt.message.includes('thinking effort'),
    );
  }

  it("asks each stage's model immediately followed by its effort, in stage order", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: bundledModelDefaults.codex[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.codex[stage],
        },
      ]),
    );
    expect(result.models).toEqual({});
    expect(result.effort).toEqual({});
  });

  it("asks one effort per stage, also when the stage's model differs from the agent's default, and returns the typed efforts", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CODEX],
      inputs: [...EMPTY_TEAM_LISTS, '', 'high', '', '', '', ' xhigh ', '', '', '', 'turbo'],
    });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: 'saved-review' },
        },
        { defaults: bundledEffortDefaults },
        { review: AGENT_CODEX },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: stage === 'review'
              ? 'saved-review'
              : bundledModelDefaults.codex[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.codex[stage],
        },
      ]),
    );
    expect(prompts.rejections).toEqual([]);
    expect(result.effort).toEqual({
      review: { default: 'xhigh' },
      verify: { default: 'turbo' },
    });
  });

  it("shows the stage's saved effort as current and drops a leftover per-model effort on enter", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { review: 'saved-review' },
        },
        {
          defaults: bundledEffortDefaults,
          previous: leftoverEffort({
            review: {
              default: 'low',
              models: { 'saved-review': 'xhigh', other: 'max' },
            },
            fix: { default: 'low' },
          }),
        },
        { review: AGENT_CODEX, fix: AGENT_CODEX },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: stage === 'review'
              ? 'saved-review'
              : bundledModelDefaults.codex[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: stage === 'review' || stage === 'fix'
              ? 'low'
              : bundledEffortDefaults.codex[stage],
        },
      ]),
    );
    expect(result.effort).toEqual({
      review: { default: 'low' },
      fix: { default: 'low' },
    });
  });

  it('asks no second effort for a model typed for the same stage', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE],
      inputs: [...EMPTY_TEAM_LISTS, 'my-model', 'low'],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: bundledModelDefaults.claude[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.claude[stage],
        },
      ]),
    );
    expect(result.models).toEqual({ implement: 'my-model' });
    expect(result.effort).toEqual({ implement: { default: 'low' } });
  });

  it('asks only the efforts without default models', async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.effortPrompt, { stage }),
        default: bundledEffortDefaults.codex[stage],
      })),
    );
    expect(result.models).toBeUndefined();
    expect(result.effort).toEqual({});
  });

  it("asks the efforts with codex's default efforts when codex runs every stage", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_CODEX] });

    const result = await runWizard(
      wizardWithAllSections(undefined, {
        defaults: bundledEffortDefaults,
      }),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    const codexEfforts = {
      implement: 'high',
      summarize: 'medium',
      review: 'high',
      fix: 'high',
      verify: 'high',
    };
    expect(result.agents).toEqual(everyStage(AGENT_CODEX));
    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.map((stage) => ({
        message: fill(config.wizard.messages.effortPrompt, { stage }),
        default: codexEfforts[stage],
      })),
    );
    expect(result.effort).toEqual({});
  });

  it("asks each stage's model and effort with vibe's defaults when vibe runs every stage", async () => {
    const prompts = new ScriptedPrompts({ repoAgents: [AGENT_VIBE] });

    await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(modelEffortPrompts(prompts)).toEqual(
      MODEL_STAGES.flatMap((stage): { message: string; default: string }[] => [
        {
          message: fill(config.wizard.messages.modelPrompt, { stage }),
          default: bundledModelDefaults.vibe[stage],
        },
        {
          message: fill(config.wizard.messages.effortPrompt, { stage }),
          default: bundledEffortDefaults.vibe[stage],
        },
      ]),
    );
  });

  it("saves an effort typed for a vibe stage that differs from vibe's default as the stage's effort", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_VIBE],
      inputs: [...EMPTY_TEAM_LISTS, '', '', '', '', '', 'low', '', '', '', ''],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(result.effort).toEqual({ review: { default: 'low' } });
  });

  /** The agent selects and the model and effort prompts in the order asked. */
  function stageQuestions(prompts: ScriptedPrompts): string[] {
    return prompts.asked.filter(
      (question) =>
        question.startsWith('agent: ') ||
        question.endsWith(' model') ||
        question.includes('thinking effort'),
    );
  }

  it("asks per stage in order its agent, then that agent's model, then its effort, for a vibe stage too", async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_VIBE, AGENT_CODEX],
      stageAgents: [
        AGENT_CODEX,
        AGENT_VIBE,
        AGENT_CODEX,
        AGENT_VIBE,
        AGENT_CODEX,
      ],
    });

    const result = await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    const agentSelect = `agent: ${AGENT_VIBE},${AGENT_CODEX}`;
    expect(stageQuestions(prompts)).toEqual([
      agentSelect,
      'implement model',
      'implement thinking effort',
      agentSelect,
      'summarize model',
      'summarize thinking effort',
      agentSelect,
      'review model',
      'review thinking effort',
      agentSelect,
      'fix model',
      'fix thinking effort',
      agentSelect,
      'verify model',
      'verify thinking effort',
    ]);
    expect(
      modelEffortPrompts(prompts)
        .filter((prompt) => prompt.message.endsWith(' model'))
        .map((prompt) => prompt.default),
    ).toEqual([
      bundledModelDefaults.codex.implement,
      bundledModelDefaults.vibe.summarize,
      bundledModelDefaults.codex.review,
      bundledModelDefaults.vibe.fix,
      bundledModelDefaults.codex.verify,
    ]);
    expect(result.agents).toEqual({
      implement: AGENT_CODEX,
      summarize: AGENT_VIBE,
      review: AGENT_CODEX,
      fix: AGENT_VIBE,
      verify: AGENT_CODEX,
    });
  });

  it('offers each stage only the agents checked in the agents section', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE, AGENT_CODEX],
      stageAgents: [
        AGENT_CLAUDE,
        AGENT_CODEX,
        AGENT_CLAUDE,
        AGENT_CODEX,
        AGENT_CLAUDE,
      ],
    });

    await runWizard(
      wizardWithAllSections(
        { defaults: bundledModelDefaults },
        { defaults: bundledEffortDefaults },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(
      prompts.asked.filter((question) => question.startsWith('agent: ')),
    ).toEqual(
      MODEL_STAGES.map(() => `agent: ${AGENT_CLAUDE},${AGENT_CODEX}`),
    );
  });

  it('prefills each stage from the saved agents, models and efforts and preselects no agent that is not saved or not linked', async () => {
    const prompts = new ScriptedPrompts({
      repoAgents: [AGENT_CLAUDE, AGENT_CODEX],
      stageAgents: [
        AGENT_CLAUDE,
        AGENT_CODEX,
        AGENT_CODEX,
        AGENT_CODEX,
        AGENT_CODEX,
      ],
    });

    const result = await runWizard(
      wizardWithAllSections(
        {
          defaults: bundledModelDefaults,
          previous: { implement: 'saved-implement', review: 'saved-review' },
        },
        {
          defaults: bundledEffortDefaults,
          previous: { implement: { default: 'low' } },
        },
        { implement: AGENT_CLAUDE, review: AGENT_VIBE },
      ),
      {
        messages: config.wizard.messages,
        fallback,
        prompts,
        context: { output: discardingOutput() },
      },
    );

    expect(prompts.agentDefaults).toEqual([
      AGENT_CLAUDE,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(
      prompts.inputPrompts.find((prompt) => prompt.message === 'implement model')
        ?.default,
    ).toBe('saved-implement');
    expect(
      prompts.inputPrompts.find((prompt) => prompt.message === 'review model')
        ?.default,
    ).toBe(bundledModelDefaults.codex.review);
    expect(
      prompts.inputPrompts.find(
        (prompt) => prompt.message === 'implement thinking effort',
      )?.default,
    ).toBe('low');
    expect(result.agents?.implement).toBe(AGENT_CLAUDE);
  });

  it('asks the review perspectives with all six preselected and nothing required, then the review cycles with 1 preset', async () => {
    const prompts = new ScriptedPrompts({});

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.perspectivesPrompts).toHaveLength(1);
    expect(prompts.perspectivesPrompts[0]?.required).toBe(false);
    expect(
      prompts.perspectivesPrompts[0]?.choices.map((choice) => [choice.value, choice.checked]),
    ).toEqual(REVIEW_PERSPECTIVE_IDS.map((id) => [id, true]));
    expect(prompts.cyclesPrompts).toEqual([{ default: '1' }]);
    expect(result.reviewPerspectives).toEqual(
      Object.fromEntries(REVIEW_PERSPECTIVE_IDS.map((id) => [id, true])),
    );
    expect(result.reviewCycles).toBe(1);
  });

  it('returns every perspective switched off and the typed review cycles', async () => {
    const prompts = new ScriptedPrompts({
      perspectives: [],
      reviewCycles: ['0', 'three', '4'],
    });

    const result = await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(result.reviewPerspectives).toEqual(
      Object.fromEntries(REVIEW_PERSPECTIVE_IDS.map((id) => [id, false])),
    );
    expect(prompts.rejections).toEqual([
      config.wizard.messages.numberInvalid,
      config.wizard.messages.numberInvalid,
    ]);
    expect(result.reviewCycles).toBe(4);
  });

  it('passes a Ctrl+C cancellation on unchanged', async () => {
    const run = runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts: cancellingPrompts(),
      context: { output: discardingOutput() },
    });

    await expect(run).rejects.toMatchObject({ name: 'ExitPromptError' });
  });

  it("asks every step's question with its choices and presets in group order", async () => {
    const prompts = new RecordingPrompts();

    await runWizard(wizardWithAllSections(), {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.firstPerStep()).toEqual([
      {
        step: 'agents',
        message: 'Coding Agents',
        choices: [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX, AGENT_ANTIGRAVITY],
        preset: [],
      },
      { step: 'definition-of-done', message: 'Definition of Done', choices: [], preset: undefined },
      { step: 'verification-commands', message: 'Verification Commands', choices: [], preset: undefined },
      { step: 'user-roles', message: 'Role name', choices: [], preset: undefined },
      { step: 'github-projects', message: 'GitHub Projects', choices: [], preset: undefined },
      { step: 'languages', message: 'Languages', choices: ['css', 'ts'], preset: ['css'] },
      {
        step: 'stage-choices',
        message: 'implement agent',
        choices: [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX, AGENT_ANTIGRAVITY],
        preset: undefined,
      },
      {
        step: 'review-perspectives',
        message: 'Review Perspectives',
        choices: ['correctness', 'security', 'api', 'performance', 'accessibility', 'maintainability'],
        preset: ['correctness', 'security', 'api', 'performance', 'accessibility', 'maintainability'],
      },
      { step: 'review-cycles', message: 'Review Cycles', choices: [], preset: '1' },
      {
        step: 'verification-opens-pull-request',
        message: 'Pull Request After Verification',
        choices: [CHOICE_YES, CHOICE_NO],
        preset: CHOICE_YES,
      },
    ]);
  });

  it("hands every prompt the wizard's groups", async () => {
    const wizard = wizardWithAllSections();
    const prompts = new RecordingPrompts();

    await runWizard(wizard, {
      messages: config.wizard.messages,
      fallback,
      prompts,
      context: { output: discardingOutput() },
    });

    expect(prompts.contexts.every((context) => context?.step?.groups === wizard.groups)).toBe(true);
  });
});
