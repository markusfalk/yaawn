import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentNames, checkedAgentNames } from '../../../agents/lib/yaawn-agents.js';
import * as payloadContextLimit from '../../../agents/lib/yaawn-context-limit.js';
import { peakLevel } from '../metrics/report.js';
import {
  AGENT_ANTIGRAVITY,
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  agents,
  AGENTS_FILE,
  CHOICE_NO,
  CHOICE_YES,
  CONFIG_DIR,
  decodeAgentNames,
  DEFAULT_CONTEXT_LIMIT_TOKENS,
  DOCUMENT_FIELD,
  EFFORT_DEFAULTS_FILE,
  INSTALL_TASKS_FILE,
  isAgent,
  isSeedOnly,
  KIND_AGENTS_MULTISELECT,
  KIND_NUMBER,
  KIND_OPTIONS_MULTISELECT,
  KIND_ROLES_LIST,
  KIND_SINGLE_SELECT,
  KIND_STAGE_CHOICES,
  loadConfig,
  LoadError,
  MAX_SETTINGS_SIZE,
  MODEL_DEFAULTS_FILE,
  MODEL_STAGES,
  OutputDir,
  PathEscapeError,
  PROJECT_DIR,
  PULL_REQUEST_SECTION_ID,
  readAgentsSetting,
  readContextLimitSetting,
  readEffortSetting,
  readModelsSetting,
  readProjectSettings,
  readVerificationOpensPullRequestSetting,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVE_IDS,
  REVIEW_PERSPECTIVES_SECTION_ID,
  SETTING_CONTEXT_LIMIT_TOKENS,
  SETTING_REVIEW_CYCLES,
  SETTING_REVIEW_PERSPECTIVES,
  SETTING_SESSION_TIMEOUT_MINUTES,
  SETTING_VERIFY_COMMAND_TIMEOUT_MINUTES,
  SETTINGS_FILE,
  UnknownAgentError,
  ValidationError,
  WIZARD_FILE,
  writeAgentsSetting,
  writeEffortSetting,
  writeModelsSetting,
  writeReviewCyclesSetting,
  writeReviewPerspectivesSetting,
  writeVerificationOpensPullRequestSetting,
  type AgentsSetting,
} from './index.js';

const packageRoot = fileURLToPath(new URL('../../..', import.meta.url));

type Json = Record<string, unknown>;

interface Fixture {
  readonly settings: Json;
  readonly wizard: Json;
  readonly tasks: Json;
}

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-config-')),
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

async function readBundledJson(file: string): Promise<Json> {
  return JSON.parse(
    await fs.readFile(path.join(packageRoot, CONFIG_DIR, file), 'utf8'),
  ) as Json;
}

async function loadFixture(): Promise<Fixture> {
  const [settings, wizard, tasks] = await Promise.all([
    readBundledJson(SETTINGS_FILE),
    readBundledJson(WIZARD_FILE),
    readBundledJson(INSTALL_TASKS_FILE),
  ]);
  return { settings, wizard, tasks };
}

async function writeFixture(fixture: Fixture): Promise<string> {
  const root = await makeTempDir();
  const dir = path.join(root, CONFIG_DIR);
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(
      path.join(dir, SETTINGS_FILE),
      JSON.stringify(fixture.settings),
    ),
    fs.writeFile(path.join(dir, WIZARD_FILE), JSON.stringify(fixture.wizard)),
    fs.writeFile(
      path.join(dir, INSTALL_TASKS_FILE),
      JSON.stringify(fixture.tasks),
    ),
  ]);
  return root;
}

function section(fixture: Fixture, index: number): Json {
  return (fixture.wizard['sections'] as Json[])[index] as Json;
}

function group(fixture: Fixture, index: number): Json {
  return (fixture.wizard['groups'] as Json[])[index] as Json;
}

/** Removes the section at index from the sections and from the group that lists it. */
function removeSection(fixture: Fixture, index: number): void {
  const [removed] = (fixture.wizard['sections'] as Json[]).splice(index, 1);
  for (const candidate of fixture.wizard['groups'] as Json[]) {
    candidate['sections'] = (candidate['sections'] as string[]).filter(
      (id) => id !== removed?.['id'],
    );
  }
}

function stageAgentOption(fixture: Fixture, index: number): Json {
  return (section(fixture, STAGE_CHOICES_INDEX)['options'] as Json[])[
    index
  ] as Json;
}

function repoAgentOption(fixture: Fixture, index: number): Json {
  return (section(fixture, REPO_AGENTS_INDEX)['options'] as Json[])[
    index
  ] as Json;
}

/** Index of the agents-multiselect section in the bundled wizard.json. */
const REPO_AGENTS_INDEX = 0;
/** Index of the stage-choices section in the bundled wizard.json. */
const STAGE_CHOICES_INDEX = 6;
/** Index of the review perspectives section in the bundled wizard.json. */
const REVIEW_PERSPECTIVES_INDEX = 7;
/** Index of the review cycles section in the bundled wizard.json. */
const REVIEW_CYCLES_INDEX = 8;
/** Index of the first text-list section in the bundled wizard.json. */
const TEXT_LIST_INDEX = 1;
/** Index of the pull-request section in the bundled wizard.json. */
const PULL_REQUEST_INDEX = 9;
/** Index of the roles-list section in the bundled wizard.json. */
const ROLES_INDEX = 3;
/** Index of the Coding agents group in the bundled wizard.json. */
const CODING_AGENTS_GROUP = 0;
/** Index of the Team content group in the bundled wizard.json. */
const TEAM_CONTENT_GROUP = 1;
/** Index of the Overnight run group in the bundled wizard.json. */
const OVERNIGHT_GROUP = 2;
/** Number of steps the Team content group lists in the bundled wizard.json. */
const TEAM_CONTENT_STEPS = 5;
/** Number of steps the Overnight run group lists in the bundled wizard.json. */
const OVERNIGHT_STEPS = 4;

function perspectiveOption(fixture: Fixture, index: number): Json {
  return (section(fixture, REVIEW_PERSPECTIVES_INDEX)['options'] as Json[])[
    index
  ] as Json;
}

function pullRequestOption(fixture: Fixture, index: number): Json {
  return (section(fixture, PULL_REQUEST_INDEX)['options'] as Json[])[
    index
  ] as Json;
}

function syncTarget(fixture: Fixture, index: number): Json {
  return (fixture.tasks['syncTargets'] as Json[])[index] as Json;
}

function messages(fixture: Fixture): Json {
  return fixture.wizard['messages'] as Json;
}

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectValidationError(
  error: unknown,
  file: string,
  field: string,
): void {
  expect(error).toBeInstanceOf(ValidationError);
  const validation = error as ValidationError;
  expect(validation.file).toBe(file);
  if (field !== '') {
    expect(validation.field).toBe(field);
  }
}

describe('loadConfig', () => {
  it('loads the bundled package config', () => {
    const config = loadConfig(packageRoot);

    expect(config.wizard.sections.length).toBeGreaterThan(0);
    expect(config.tasks.syncTargets.length).toBeGreaterThan(0);
    expect(config.settings.languageRegExp).toBeInstanceOf(RegExp);
    const repoAgents = config.wizard.sections[REPO_AGENTS_INDEX];
    expect(repoAgents?.kind).toBe(KIND_AGENTS_MULTISELECT);
    expect(repoAgents?.options.map((option) => option.value)).toEqual(agents());
    const stageChoices = config.wizard.sections[STAGE_CHOICES_INDEX];
    expect(stageChoices?.kind).toBe(KIND_STAGE_CHOICES);
    expect(stageChoices?.default).toBe('');
    expect(stageChoices?.options.map((option) => option.value)).toEqual(
      agents(),
    );
    expect(config.settings.settingsFileName).toBe('yaawn-settings.json');
    const pullRequest = config.wizard.sections[PULL_REQUEST_INDEX];
    expect(pullRequest?.id).toBe(PULL_REQUEST_SECTION_ID);
    expect(pullRequest?.kind).toBe(KIND_SINGLE_SELECT);
    expect(pullRequest?.options.map((option) => option.value)).toEqual([
      CHOICE_YES,
      CHOICE_NO,
    ]);
    expect(pullRequest?.default).toBe(CHOICE_YES);
    expect(config.verificationOpensPullRequestDefault()).toBe(true);
  });

  it('loads one stage-choices section and no overnight agent, models or effort section, keeping the agents section', () => {
    const sections = loadConfig(packageRoot).wizard.sections;

    expect(
      sections.filter((candidate) => candidate.kind === KIND_STAGE_CHOICES),
    ).toHaveLength(1);
    expect(sections.map((candidate) => candidate.id)).not.toContain('agent');
    expect(
      sections.filter(
        (candidate) =>
          (candidate.kind as string) === 'models-list' ||
          (candidate.kind as string) === 'effort-list',
      ),
    ).toEqual([]);
    const repoAgents = sections[REPO_AGENTS_INDEX];
    expect(repoAgents?.id).toBe('agents');
    expect(repoAgents?.kind).toBe(KIND_AGENTS_MULTISELECT);
    expect(repoAgents?.options.map((option) => option.value)).toEqual(agents());
    expect(repoAgents?.default).toBe('');
  });

  it('loads the bundled stage-choices section first in the overnight run group', () => {
    const stageChoices =
      loadConfig(packageRoot).wizard.sections[STAGE_CHOICES_INDEX];

    expect(stageChoices?.id).toBe('stage-choices');
    expect(stageChoices?.targetFile).toBe('');
  });

  it('loads the review perspectives and review cycles sections right after the stage-choices section', () => {
    const sections = loadConfig(packageRoot).wizard.sections;

    const perspectives = sections[REVIEW_PERSPECTIVES_INDEX];
    const cycles = sections[REVIEW_CYCLES_INDEX];
    expect(perspectives?.id).toBe(REVIEW_PERSPECTIVES_SECTION_ID);
    expect(perspectives?.kind).toBe(KIND_OPTIONS_MULTISELECT);
    expect(perspectives?.options.map((option) => option.value)).toEqual([
      ...REVIEW_PERSPECTIVE_IDS,
    ]);
    expect(perspectives?.default).toBe('');
    expect(cycles?.id).toBe(REVIEW_CYCLES_SECTION_ID);
    expect(cycles?.kind).toBe(KIND_NUMBER);
    expect(cycles?.default).toBe('1');
    expect(cycles?.options).toEqual([]);
  });

  it('describes one effort question per stage, with no extra one per model', () => {
    const config = loadConfig(packageRoot);

    expect(
      config.wizard.sections[STAGE_CHOICES_INDEX]?.description,
    ).not.toContain('effort for that model');
    expect(config.wizard.messages.help).not.toContain(
      'for the model of a stage',
    );
    expect(
      (config.wizard.messages as Record<string, unknown>)['modelEffortPrompt'],
    ).toBeUndefined();
  });

  it('defaults the pull-request choice to the section default', async () => {
    const fixture = await loadFixture();
    section(fixture, PULL_REQUEST_INDEX)['default'] = CHOICE_NO;

    expect(
      loadConfig(
        await writeFixture(fixture),
      ).verificationOpensPullRequestDefault(),
    ).toBe(false);
  });

  it('defaults the pull-request choice to yes without the section', async () => {
    const fixture = await loadFixture();
    removeSection(fixture, PULL_REQUEST_INDEX);

    expect(
      loadConfig(
        await writeFixture(fixture),
      ).verificationOpensPullRequestDefault(),
    ).toBe(true);
  });

  it('loads a valid fixture and resolves its output files', async () => {
    const config = loadConfig(await writeFixture(await loadFixture()));

    expect(config.outputFile('definitionOfDone')?.displayPath()).toBe(
      '.yaawn/yaawn-definition-of-done.md',
    );
  });

  it('resolves nested seedOnly entries by their target-relative path', () => {
    const config = loadConfig(packageRoot);
    const yaawn = config.tasks.syncTargets.find((target) => target.source === 'yaawn');

    expect(yaawn?.seedOnly).toContain('metrics/README.md');
    expect(yaawn !== undefined && isSeedOnly(yaawn, 'metrics/README.md')).toBe(true);
    expect(yaawn !== undefined && isSeedOnly(yaawn, 'README.md')).toBe(false);
    expect(yaawn !== undefined && isSeedOnly(yaawn, 'yaawn-definition-of-done.md')).toBe(true);
    expect(yaawn !== undefined && isSeedOnly(yaawn, 'metrics/runs/yaawn-106.jsonl')).toBe(false);
  });

  it('resolves the user roles directory of the bundled config', () => {
    const config = loadConfig(packageRoot);
    const roles = config.wizard.sections[ROLES_INDEX];

    expect(roles?.kind).toBe(KIND_ROLES_LIST);
    expect(roles?.targetFile).toBe('userRoles');
    expect(config.settings.outputDirNames).toEqual({ userRoles: 'roles' });
    expect(config.outputDir('userRoles')?.displayPath()).toBe('.yaawn/roles');
    expect(config.outputFile('userRoles')).toBeUndefined();
  });

  it.each(['definitionOfDone', 'constructor', 'toString', ''])(
    'finds no output directory for %j',
    (key) => {
      expect(loadConfig(packageRoot).outputDir(key)).toBeUndefined();
    },
  );

  it('protects the output files and directories from removal', () => {
    expect(loadConfig(packageRoot).userOwnedFiles()).toEqual([
      'yaawn-definition-of-done.md',
      'yaawn-verification-commands.md',
      'roles',
    ]);
  });

  it('fills the outro with the output file and directory names', () => {
    expect(loadConfig(packageRoot).outroValues()).toEqual({
      definitionOfDone: 'yaawn-definition-of-done.md',
      verificationCommands: 'yaawn-verification-commands.md',
      userRoles: 'roles',
    });
  });

  it('defaults outputDirNames to none', async () => {
    const fixture = await loadFixture();
    delete fixture.settings['outputDirNames'];
    removeSection(fixture, ROLES_INDEX);

    const config = loadConfig(await writeFixture(fixture));

    expect(config.settings.outputDirNames).toEqual({});
    expect(config.outputDir('userRoles')).toBeUndefined();
  });

  it.each<[string, (fixture: Fixture) => void, string, string]>([
    [
      'unknown settings key',
      (f) => (f.settings['extra'] = true),
      SETTINGS_FILE,
      'extra',
    ],
    [
      'unknown section key',
      (f) => (section(f, 0)['extra'] = 'x'),
      WIZARD_FILE,
      'sections[0].extra',
    ],
    [
      'missing brandColor',
      (f) => delete f.settings['brandColor'],
      SETTINGS_FILE,
      'brandColor',
    ],
    [
      'bad brandColor',
      (f) => (f.settings['brandColor'] = 'blue'),
      SETTINGS_FILE,
      'brandColor',
    ],
    [
      'missing outputFileNames',
      (f) => delete f.settings['outputFileNames'],
      SETTINGS_FILE,
      'outputFileNames',
    ],
    [
      'pattern without group',
      (f) => (f.settings['languagePattern'] = '^yaawn-'),
      SETTINGS_FILE,
      'languagePattern',
    ],
    [
      'pattern with two groups',
      (f) => (f.settings['languagePattern'] = '(a)(b)'),
      SETTINGS_FILE,
      'languagePattern',
    ],
    [
      'wrong type',
      (f) => (f.settings['filePrefix'] = 3),
      SETTINGS_FILE,
      'filePrefix',
    ],
    [
      'implication key not a tag',
      (f) => (f.settings['languageImplications'] = { 'T S': ['js'] }),
      SETTINGS_FILE,
      'languageImplications.T S',
    ],
    [
      'implication empty key',
      (f) => (f.settings['languageImplications'] = { '': ['js'] }),
      SETTINGS_FILE,
      'languageImplications.',
    ],
    [
      'implication empty list',
      (f) => (f.settings['languageImplications'] = { ts: [] }),
      SETTINGS_FILE,
      'languageImplications.ts',
    ],
    [
      'implication empty tag',
      (f) => (f.settings['languageImplications'] = { ts: [''] }),
      SETTINGS_FILE,
      'languageImplications.ts',
    ],
    [
      'implication bad tag',
      (f) => (f.settings['languageImplications'] = { ts: ['../js'] }),
      SETTINGS_FILE,
      'languageImplications.ts',
    ],
    [
      'implication not strings',
      (f) => (f.settings['languageImplications'] = { ts: [1] }),
      SETTINGS_FILE,
      '',
    ],
    [
      'missing sections',
      (f) => delete f.wizard['sections'],
      WIZARD_FILE,
      'sections',
    ],
    [
      'missing groups',
      (f) => delete f.wizard['groups'],
      WIZARD_FILE,
      'groups',
    ],
    [
      'unknown group key',
      (f) => (group(f, CODING_AGENTS_GROUP)['extra'] = true),
      WIZARD_FILE,
      `groups[${CODING_AGENTS_GROUP}].extra`,
    ],
    [
      'no groups',
      (f) => (f.wizard['groups'] = []),
      WIZARD_FILE,
      'groups',
    ],
    [
      'duplicate group id',
      (f) =>
        (group(f, TEAM_CONTENT_GROUP)['id'] = group(
          f,
          CODING_AGENTS_GROUP,
        )['id']),
      WIZARD_FILE,
      `groups[${TEAM_CONTENT_GROUP}].id`,
    ],
    [
      'empty group title',
      (f) => (group(f, TEAM_CONTENT_GROUP)['title'] = ''),
      WIZARD_FILE,
      `groups[${TEAM_CONTENT_GROUP}].title`,
    ],
    [
      'empty group sharing text',
      (f) => (group(f, OVERNIGHT_GROUP)['sharing'] = ''),
      WIZARD_FILE,
      `groups[${OVERNIGHT_GROUP}].sharing`,
    ],
    [
      'empty group',
      (f) => {
        group(f, CODING_AGENTS_GROUP)['sections'] = [
          ...(group(f, CODING_AGENTS_GROUP)['sections'] as string[]),
          ...(group(f, OVERNIGHT_GROUP)['sections'] as string[]),
        ];
        group(f, OVERNIGHT_GROUP)['sections'] = [];
      },
      WIZARD_FILE,
      `groups[${OVERNIGHT_GROUP}].sections`,
    ],
    [
      'unknown section id in a group',
      (f) =>
        (group(f, TEAM_CONTENT_GROUP)['sections'] as string[]).push(
          'no-such-step',
        ),
      WIZARD_FILE,
      `groups[${TEAM_CONTENT_GROUP}].sections[${TEAM_CONTENT_STEPS}]`,
    ],
    [
      'section id in two groups',
      (f) =>
        (group(f, OVERNIGHT_GROUP)['sections'] as string[]).push('agents'),
      WIZARD_FILE,
      `groups[${OVERNIGHT_GROUP}].sections[${OVERNIGHT_STEPS}]`,
    ],
    [
      'section id twice in one group',
      (f) =>
        (group(f, TEAM_CONTENT_GROUP)['sections'] as string[]).push(
          'languages',
        ),
      WIZARD_FILE,
      `groups[${TEAM_CONTENT_GROUP}].sections[${TEAM_CONTENT_STEPS}]`,
    ],
    [
      'section id missing from all groups',
      (f) =>
        (group(f, OVERNIGHT_GROUP)['sections'] = (
          group(f, OVERNIGHT_GROUP)['sections'] as string[]
        ).filter((id) => id !== 'review-cycles')),
      WIZARD_FILE,
      `sections[${REVIEW_CYCLES_INDEX}].id`,
    ],
    [
      'section listed out of group order',
      (f) => {
        group(f, OVERNIGHT_GROUP)['sections'] = (
          group(f, OVERNIGHT_GROUP)['sections'] as string[]
        ).filter((id) => id !== 'review-cycles');
        (group(f, TEAM_CONTENT_GROUP)['sections'] as string[]).push(
          'review-cycles',
        );
      },
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].id`,
    ],
    [
      'bad kind',
      (f) => (section(f, 0)['kind'] = 'dropdown'),
      WIZARD_FILE,
      'sections[0].kind',
    ],
    [
      'missing title',
      (f) => delete section(f, 0)['title'],
      WIZARD_FILE,
      'sections[0].title',
    ],
    [
      'duplicate id',
      (f) => (section(f, 1)['id'] = section(f, 0)['id']),
      WIZARD_FILE,
      'sections[1].id',
    ],
    [
      'unknown targetFile',
      (f) => (section(f, TEXT_LIST_INDEX)['targetFile'] = 'nope'),
      WIZARD_FILE,
      `sections[${TEXT_LIST_INDEX}].targetFile`,
    ],
    [
      'missing settingsFileName',
      (f) => delete f.settings['settingsFileName'],
      SETTINGS_FILE,
      'settingsFileName',
    ],
    [
      'settingsFileName path',
      (f) => (f.settings['settingsFileName'] = '../x.json'),
      SETTINGS_FILE,
      'settingsFileName',
    ],
    [
      'unknown stage agent option',
      (f) => (stageAgentOption(f, 0)['value'] = 'rm -rf'),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[0].value`,
    ],
    [
      'unknown stage agent option key',
      (f) => (stageAgentOption(f, 0)['extra'] = 'x'),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[0].extra`,
    ],
    [
      'duplicate stage agent option',
      (f) => (stageAgentOption(f, 1)['value'] = AGENT_CLAUDE),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[1].value`,
    ],
    [
      'empty stage agent label',
      (f) => (stageAgentOption(f, 1)['label'] = ''),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[1].label`,
    ],
    [
      'no stage agent options',
      (f) => (section(f, STAGE_CHOICES_INDEX)['options'] = []),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options`,
    ],
    [
      'default on stage-choices',
      (f) => (section(f, STAGE_CHOICES_INDEX)['default'] = AGENT_CLAUDE),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].default`,
    ],
    [
      'stage-choices with targetFile',
      (f) =>
        (section(f, STAGE_CHOICES_INDEX)['targetFile'] = 'definitionOfDone'),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].targetFile`,
    ],
    [
      'second stage-choices section',
      (f) =>
        (f.wizard['sections'] as Json[]).push({
          ...section(f, STAGE_CHOICES_INDEX),
          id: 'more-stage-choices',
        }),
      WIZARD_FILE,
      'sections',
    ],
    ...['agent', 'models-list', 'effort-list'].map(
      (kind): [string, (fixture: Fixture) => void, string, string] => [
        `removed ${kind} kind`,
        (f) => (section(f, STAGE_CHOICES_INDEX)['kind'] = kind),
        WIZARD_FILE,
        `sections[${STAGE_CHOICES_INDEX}].kind`,
      ],
    ),
    [
      'default not an option',
      (f) => (section(f, PULL_REQUEST_INDEX)['default'] = 'vim'),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].default`,
    ],
    [
      'single-select with targetFile',
      (f) => (section(f, PULL_REQUEST_INDEX)['targetFile'] = 'definitionOfDone'),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].targetFile`,
    ],
    [
      'unknown repo agent option',
      (f) => (repoAgentOption(f, 2)['value'] = 'vim'),
      WIZARD_FILE,
      `sections[${REPO_AGENTS_INDEX}].options[2].value`,
    ],
    [
      'duplicate repo agent option',
      (f) => (repoAgentOption(f, 1)['value'] = AGENT_CLAUDE),
      WIZARD_FILE,
      `sections[${REPO_AGENTS_INDEX}].options[1].value`,
    ],
    [
      'default on agents-multiselect',
      (f) => (section(f, REPO_AGENTS_INDEX)['default'] = AGENT_CLAUDE),
      WIZARD_FILE,
      `sections[${REPO_AGENTS_INDEX}].default`,
    ],
    [
      'agents-multiselect with targetFile',
      (f) => (section(f, REPO_AGENTS_INDEX)['targetFile'] = 'definitionOfDone'),
      WIZARD_FILE,
      `sections[${REPO_AGENTS_INDEX}].targetFile`,
    ],
    [
      'second agents-multiselect section',
      (f) =>
        (f.wizard['sections'] as Json[]).push({
          ...section(f, REPO_AGENTS_INDEX),
          id: 'more-agents',
        }),
      WIZARD_FILE,
      'sections',
    ],
    [
      'options on text list',
      (f) =>
        (section(f, TEXT_LIST_INDEX)['options'] = section(f, STAGE_CHOICES_INDEX)[
          'options'
        ]),
      WIZARD_FILE,
      `sections[${TEXT_LIST_INDEX}].options`,
    ],
    [
      'pull-request option not yes or no',
      (f) => (pullRequestOption(f, 0)['value'] = 'maybe'),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[0].value`,
    ],
    [
      'agent option in the pull-request section',
      (f) => (pullRequestOption(f, 1)['value'] = AGENT_CLAUDE),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[1].value`,
    ],
    [
      'duplicate pull-request option',
      (f) => (pullRequestOption(f, 1)['value'] = CHOICE_YES),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].options[1].value`,
    ],
    [
      'pull-request default not an option',
      (f) => (section(f, PULL_REQUEST_INDEX)['default'] = 'true'),
      WIZARD_FILE,
      `sections[${PULL_REQUEST_INDEX}].default`,
    ],
    [
      'yes or no in the stage-choices section',
      (f) => (stageAgentOption(f, 0)['value'] = CHOICE_YES),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[0].value`,
    ],
    [
      'empty option of another single-select',
      (f) =>
        Object.assign(section(f, TEXT_LIST_INDEX), {
          id: 'other-choice',
          kind: KIND_SINGLE_SELECT,
          targetFile: '',
          options: [{ value: '', label: 'Empty' }],
          default: '',
        }),
      WIZARD_FILE,
      `sections[${TEXT_LIST_INDEX}].options[0].value`,
    ],
    [
      'missing invalidAgent message',
      (f) => delete messages(f)['invalidAgent'],
      WIZARD_FILE,
      'messages.invalidAgent',
    ],
    [
      'missing message',
      (f) => delete messages(f)['help'],
      WIZARD_FILE,
      'messages.help',
    ],
    [
      'empty uninstall message',
      (f) => (messages(f)['uninstallNpmHint'] = ''),
      WIZARD_FILE,
      'messages.uninstallNpmHint',
    ],
    [
      'empty syncTargets',
      (f) => (f.tasks['syncTargets'] = []),
      INSTALL_TASKS_FILE,
      'syncTargets',
    ],
    [
      'missing source',
      (f) => delete syncTarget(f, 0)['source'],
      INSTALL_TASKS_FILE,
      'syncTargets[0].source',
    ],
    [
      'escaping target',
      (f) => (syncTarget(f, 0)['target'] = '../outside'),
      INSTALL_TASKS_FILE,
      'syncTargets[0].target',
    ],
    [
      'absolute source',
      (f) => (syncTarget(f, 0)['source'] = '/etc'),
      INSTALL_TASKS_FILE,
      'syncTargets[0].source',
    ],
    [
      'removeFirst without prefix',
      (f) => (syncTarget(f, 0)['removeFirst'] = ['skills/*']),
      INSTALL_TASKS_FILE,
      'syncTargets[0].removeFirst[0]',
    ],
    [
      'removeFirst escaping',
      (f) => (syncTarget(f, 0)['removeFirst'] = ['../yaawn-*']),
      INSTALL_TASKS_FILE,
      'syncTargets[0].removeFirst[0]',
    ],
    [
      'removeFirst absolute',
      (f) => (syncTarget(f, 0)['removeFirst'] = ['/skills/yaawn-*']),
      INSTALL_TASKS_FILE,
      'syncTargets[0].removeFirst[0]',
    ],
    [
      'seedOnly not strings',
      (f) => (syncTarget(f, 1)['seedOnly'] = [1]),
      INSTALL_TASKS_FILE,
      '',
    ],
    [
      'seedOnly escaping',
      (f) => (syncTarget(f, 0)['seedOnly'] = ['../a.md']),
      INSTALL_TASKS_FILE,
      'syncTargets[0].seedOnly[0]',
    ],
    [
      'seedOnly absolute',
      (f) => (syncTarget(f, 0)['seedOnly'] = ['/a.md']),
      INSTALL_TASKS_FILE,
      'syncTargets[0].seedOnly[0]',
    ],
    [
      'rename escaping',
      (f) => (syncTarget(f, 1)['renames'] = { gitignore: '../.gitignore' }),
      INSTALL_TASKS_FILE,
      'syncTargets[1].renames.gitignore',
    ],
    [
      'rename empty',
      (f) => (syncTarget(f, 1)['renames'] = { gitignore: '' }),
      INSTALL_TASKS_FILE,
      'syncTargets[1].renames.gitignore',
    ],
    [
      'rename source path',
      (f) => (syncTarget(f, 1)['renames'] = { 'a/gitignore': '.gitignore' }),
      INSTALL_TASKS_FILE,
      'syncTargets[1].renames.a/gitignore',
    ],
    [
      'languageInstructions escaping',
      (f) => (syncTarget(f, 0)['languageInstructions'] = '../x'),
      INSTALL_TASKS_FILE,
      'syncTargets[0].languageInstructions',
    ],
    [
      'outputDirNames not an object',
      (f) => (f.settings['outputDirNames'] = ['roles']),
      SETTINGS_FILE,
      'outputDirNames',
    ],
    [
      'outputDirNames not strings',
      (f) => (f.settings['outputDirNames'] = { userRoles: 1 }),
      SETTINGS_FILE,
      '',
    ],
    ...['', '.', '..', '../roles', 'a/b', 'a\\b', '/roles', 'ro*les'].map(
      (name): [string, (fixture: Fixture) => void, string, string] => [
        `outputDirNames path ${JSON.stringify(name)}`,
        (f) => (f.settings['outputDirNames'] = { userRoles: name }),
        SETTINGS_FILE,
        'outputDirNames.userRoles',
      ],
    ),
    [
      'outputDirNames reusing an outputFileNames key',
      (f) =>
        (f.settings['outputDirNames'] = {
          userRoles: 'roles',
          definitionOfDone: 'dod',
        }),
      SETTINGS_FILE,
      'outputDirNames.definitionOfDone',
    ],
    [
      'outputDirNames reusing an outputFileNames name',
      (f) =>
        (f.settings['outputDirNames'] = {
          userRoles: 'yaawn-definition-of-done.md',
        }),
      SETTINGS_FILE,
      'outputDirNames.userRoles',
    ],
    [
      'roles-list targetFile naming an output file',
      (f) => (section(f, ROLES_INDEX)['targetFile'] = 'definitionOfDone'),
      WIZARD_FILE,
      `sections[${ROLES_INDEX}].targetFile`,
    ],
    [
      'roles-list without targetFile',
      (f) => (section(f, ROLES_INDEX)['targetFile'] = ''),
      WIZARD_FILE,
      `sections[${ROLES_INDEX}].targetFile`,
    ],
    [
      'text-list targetFile naming an output directory',
      (f) => (section(f, TEXT_LIST_INDEX)['targetFile'] = 'userRoles'),
      WIZARD_FILE,
      `sections[${TEXT_LIST_INDEX}].targetFile`,
    ],
    [
      'options on a roles-list',
      (f) =>
        (section(f, ROLES_INDEX)['options'] = section(f, STAGE_CHOICES_INDEX)[
          'options'
        ]),
      WIZARD_FILE,
      `sections[${ROLES_INDEX}].options`,
    ],
    [
      'second roles-list section',
      (f) =>
        (f.wizard['sections'] as Json[]).push({
          ...section(f, ROLES_INDEX),
          id: 'more-roles',
        }),
      WIZARD_FILE,
      'sections',
    ],
    [
      'review perspective option that is no perspective',
      (f) => (perspectiveOption(f, 0)['value'] = 'rm -rf'),
      WIZARD_FILE,
      `sections[${REVIEW_PERSPECTIVES_INDEX}].options[0].value`,
    ],
    [
      'duplicate review perspective option',
      (f) => (perspectiveOption(f, 1)['value'] = 'correctness'),
      WIZARD_FILE,
      `sections[${REVIEW_PERSPECTIVES_INDEX}].options[1].value`,
    ],
    [
      'empty review perspective label',
      (f) => (perspectiveOption(f, 1)['label'] = ''),
      WIZARD_FILE,
      `sections[${REVIEW_PERSPECTIVES_INDEX}].options[1].label`,
    ],
    [
      'no review perspective options',
      (f) => (section(f, REVIEW_PERSPECTIVES_INDEX)['options'] = []),
      WIZARD_FILE,
      `sections[${REVIEW_PERSPECTIVES_INDEX}].options`,
    ],
    [
      'default on options-multiselect',
      (f) => (section(f, REVIEW_PERSPECTIVES_INDEX)['default'] = 'correctness'),
      WIZARD_FILE,
      `sections[${REVIEW_PERSPECTIVES_INDEX}].default`,
    ],
    [
      'hint on an option of another kind',
      (f) => (stageAgentOption(f, 0)['hint'] = 'x'),
      WIZARD_FILE,
      `sections[${STAGE_CHOICES_INDEX}].options[0].hint`,
    ],
    [
      'options on a number section',
      (f) =>
        (section(f, REVIEW_CYCLES_INDEX)['options'] = section(f, STAGE_CHOICES_INDEX)[
          'options'
        ]),
      WIZARD_FILE,
      `sections[${REVIEW_CYCLES_INDEX}].options`,
    ],
    [
      'number section with targetFile',
      (f) => (section(f, REVIEW_CYCLES_INDEX)['targetFile'] = 'definitionOfDone'),
      WIZARD_FILE,
      `sections[${REVIEW_CYCLES_INDEX}].targetFile`,
    ],
    ...['', '0', '-2', '1.5', 'three'].map(
      (preset): [string, (fixture: Fixture) => void, string, string] => [
        `number default ${JSON.stringify(preset)}`,
        (f) => (section(f, REVIEW_CYCLES_INDEX)['default'] = preset),
        WIZARD_FILE,
        `sections[${REVIEW_CYCLES_INDEX}].default`,
      ],
    ),
    [
      'missing numberInvalid message',
      (f) => delete messages(f)['numberInvalid'],
      WIZARD_FILE,
      'messages.numberInvalid',
    ],
    [
      'missing reviewCyclesNote message',
      (f) => delete messages(f)['reviewCyclesNote'],
      WIZARD_FILE,
      'messages.reviewCyclesNote',
    ],
    [
      'output file not seeded',
      (f) => (syncTarget(f, 1)['seedOnly'] = []),
      SETTINGS_FILE,
      'outputFileNames.definitionOfDone',
    ],
  ])('rejects an invalid config: %s', async (_name, mutate, file, field) => {
    const fixture = await loadFixture();
    mutate(fixture);
    const root = await writeFixture(fixture);

    expectValidationError(
      captureError(() => loadConfig(root)),
      file,
      field,
    );
  });

  it('rejects trailing data after the JSON document', async () => {
    const root = await writeFixture(await loadFixture());
    await fs.appendFile(path.join(root, CONFIG_DIR, SETTINGS_FILE), '{}');

    expectValidationError(
      captureError(() => loadConfig(root)),
      SETTINGS_FILE,
      DOCUMENT_FIELD,
    );
  });

  it('reports a missing file as a load error naming the file', async () => {
    const root = await writeFixture(await loadFixture());
    await fs.rm(path.join(root, CONFIG_DIR, WIZARD_FILE));

    const error = captureError(() => loadConfig(root));

    expect(error).toBeInstanceOf(LoadError);
    expect((error as LoadError).file).toBe(WIZARD_FILE);
  });
});

describe('agents', () => {
  it('lists claude, vibe, codex and antigravity in registry order', () => {
    expect(agents()).toEqual([
      AGENT_CLAUDE,
      AGENT_VIBE,
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);
  });

  it("keeps the cli allow-list identical to the payload's, both read from the one registry file", async () => {
    const registry: unknown = JSON.parse(
      await fs.readFile(path.join(packageRoot, 'agents', 'lib', AGENTS_FILE), 'utf8'),
    );

    expect(agents()).toEqual(registry);
    expect([...agentNames]).toEqual(registry);
  });

  it('no longer accepts copilot', () => {
    expect(agents()).not.toContain('copilot');
    expect(isAgent('copilot')).toBe(false);
  });
});

// Registry documents both the CLI and the payload accept.
const validRegistries: [string, unknown][] = [
  ['a valid list', ['claude', 'vibe', 'codex']],
  ['a 32-character name', ['a'.repeat(32)]],
  ['a name with digits and dashes', ['agent-2']],
];

// Registry documents both the CLI and the payload reject.
const invalidRegistries: [string, unknown][] = [
  ['an empty list', []],
  ['a non-array', { agents: ['claude'] }],
  ['a name that is no string', ['claude', 7]],
  ['an empty name', ['']],
  ['an upper-case name', ['Claude']],
  ['a name with a slash', ['claude/vibe']],
  ['a name with a path separator', ['../claude']],
  ['a dot-dot name', ['..']],
  ['a 33-character name', ['a'.repeat(33)]],
  ['a name starting with a digit', ['2agent']],
  ['a duplicate name', ['claude', 'claude']],
  ['a prototype key', ['__proto__']],
];

describe('decodeAgentNames', () => {
  it('returns the agent names of a valid registry in their order', () => {
    expect(decodeAgentNames(['codex', 'claude'])).toEqual(['codex', 'claude']);
  });

  it.each(invalidRegistries)('fails closed on %s', (_name, document) => {
    expect(() => decodeAgentNames(document)).toThrow(ValidationError);
  });
});

describe('registry format contract', () => {
  // The names <decode> reads from <document> as a plain list, or "throws".
  function outcome(
    decode: (document: unknown) => readonly string[],
    document: unknown,
  ): string[] | 'throws' {
    try {
      return [...decode(document)];
    } catch {
      return 'throws';
    }
  }

  it.each([...validRegistries, ...invalidRegistries])(
    'cli and payload agree on %s',
    (_name, document) => {
      expect(outcome(decodeAgentNames, document)).toEqual(
        outcome(checkedAgentNames, document),
      );
    },
  );
});

describe('Config agents setting', () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  function settingsPath(): string {
    return path.join(project, PROJECT_DIR, 'yaawn-settings.json');
  }

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(settingsPath(), 'utf8');
  }

  it('round-trips the saved agent per stage', async () => {
    const config = loadConfig(packageRoot);

    expect(config.previousAgents(project)).toBeUndefined();

    config.saveAgents(project, { implement: AGENT_CLAUDE, review: AGENT_VIBE });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"implement":"claude","review":"vibe"}}\n',
    );
    expect(config.previousAgents(project)).toEqual({
      implement: AGENT_CLAUDE,
      review: AGENT_VIBE,
    });
  });

  it('rejects an unknown stage agent without writing', async () => {
    const config = loadConfig(packageRoot);

    expect(() =>
      config.saveAgents(project, {
        implement: AGENT_CLAUDE,
        fix: 'vim',
      } as unknown as AgentsSetting),
    ).toThrow(UnknownAgentError);
    await expect(
      fs.stat(path.join(project, PROJECT_DIR)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('drops the old agent key when the stage agents are saved', async () => {
    const config = loadConfig(packageRoot);
    await fs.mkdir(path.join(project, PROJECT_DIR), { recursive: true });
    await fs.writeFile(
      settingsPath(),
      '{"agent":"claude","verificationOpensPullRequest":false}',
    );

    config.saveAgents(project, { verify: AGENT_CODEX });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"verify":"codex"},"verificationOpensPullRequest":false}\n',
    );
  });
});

describe('previousAgents', () => {
  it.each([
    ['unparsable', '{agents: {"implement":"claude"}'],
    ['unknown agent', '{"agents":{"implement":"vim"}}'],
    ['wrong type', '{"agents":"claude"}'],
    ['old agent key only', '{"agent":"claude"}'],
    ['empty object', '{}'],
    [
      'oversized',
      `{"agents":{"implement":"claude"},"pad":"${'x'.repeat(MAX_SETTINGS_SIZE)}"}`,
    ],
  ])('fails safe on a %s file', async (_name, content) => {
    const project = await makeTempDir();
    await fs.mkdir(path.join(project, PROJECT_DIR), { recursive: true });
    await fs.writeFile(
      path.join(project, PROJECT_DIR, 'yaawn-settings.json'),
      content,
    );

    expect(loadConfig(packageRoot).previousAgents(project)).toBeUndefined();
  });
});

describe('Config pull request setting', () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  function settingsPath(): string {
    return path.join(project, PROJECT_DIR, 'yaawn-settings.json');
  }

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(settingsPath(), 'utf8');
  }

  it.each([true, false])(
    'round-trips %s as the saved choice',
    async (enabled) => {
      const config = loadConfig(packageRoot);

      expect(
        config.previousVerificationOpensPullRequest(project),
      ).toBeUndefined();

      config.saveVerificationOpensPullRequest(project, enabled);

      expect(await readSettingsFile()).toBe(
        `{"verificationOpensPullRequest":${enabled}}\n`,
      );
      expect(config.previousVerificationOpensPullRequest(project)).toBe(
        enabled,
      );
    },
  );

  it('keeps the saved stage agents when the pull-request choice is written', async () => {
    const config = loadConfig(packageRoot);
    config.saveAgents(project, { implement: AGENT_CLAUDE });

    config.saveVerificationOpensPullRequest(project, false);

    expect(await readSettingsFile()).toBe(
      '{"agents":{"implement":"claude"},"verificationOpensPullRequest":false}\n',
    );
    expect(config.previousAgents(project)).toEqual({ implement: AGENT_CLAUDE });
    expect(config.previousVerificationOpensPullRequest(project)).toBe(false);
  });

  it('keeps the pull-request choice when the stage agents are written', async () => {
    const config = loadConfig(packageRoot);
    config.saveVerificationOpensPullRequest(project, false);

    config.saveAgents(project, { implement: AGENT_VIBE });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"implement":"vibe"},"verificationOpensPullRequest":false}\n',
    );
    expect(config.previousVerificationOpensPullRequest(project)).toBe(false);
  });

  it('drops unknown keys and invalid values on the next write', async () => {
    const config = loadConfig(packageRoot);
    await fs.mkdir(path.join(project, PROJECT_DIR), { recursive: true });
    await fs.writeFile(
      settingsPath(),
      '{"agent":"vim","verificationOpensPullRequest":"yes","extra":1}',
    );

    config.saveVerificationOpensPullRequest(project, true);

    expect(await readSettingsFile()).toBe(
      '{"verificationOpensPullRequest":true}\n',
    );
  });

  it('leaves no temp file behind', async () => {
    const config = loadConfig(packageRoot);

    config.saveAgents(project, { implement: AGENT_CLAUDE });
    config.saveVerificationOpensPullRequest(project, true);

    expect(await fs.readdir(path.join(project, PROJECT_DIR))).toEqual([
      'yaawn-settings.json',
    ]);
  });

  it('rejects a non-boolean choice without writing', async () => {
    const filePath = settingsPath();

    expect(() =>
      writeVerificationOpensPullRequestSetting(
        filePath,
        'true' as unknown as boolean,
      ),
    ).toThrow(TypeError);
    await expect(
      fs.stat(path.join(project, PROJECT_DIR)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes both keys in a stable order', async () => {
    const filePath = settingsPath();

    writeVerificationOpensPullRequestSetting(filePath, true);
    writeAgentsSetting(filePath, { implement: AGENT_CLAUDE });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"implement":"claude"},"verificationOpensPullRequest":true}\n',
    );
  });
});

describe('models setting', () => {
  let filePath: string;

  beforeEach(async () => {
    filePath = path.join(
      await makeTempDir(),
      PROJECT_DIR,
      'yaawn-settings.json',
    );
  });

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(filePath, 'utf8');
  }

  it('round-trips a model for every stage', async () => {
    const models = {
      implement: 'model-a',
      summarize: 'model-b',
      review: 'model-c',
      fix: 'model-d',
      verify: 'model-e',
    };

    writeModelsSetting(filePath, models);

    expect(readModelsSetting(filePath)).toEqual(models);
    expect(await readSettingsFile()).toBe(
      '{"models":{"implement":"model-a","summarize":"model-b","review":"model-c","fix":"model-d","verify":"model-e"}}\n',
    );
  });

  it('keeps the other choices when the models are written', async () => {
    writeAgentsSetting(filePath, { review: AGENT_VIBE });

    writeModelsSetting(filePath, { review: 'my-review-model' });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"review":"vibe"},"models":{"review":"my-review-model"}}\n',
    );
  });

  it('keeps the models when another choice is written', async () => {
    writeModelsSetting(filePath, { fix: 'my-fix-model' });

    writeVerificationOpensPullRequestSetting(filePath, true);

    expect(readModelsSetting(filePath)).toEqual({ fix: 'my-fix-model' });
  });

  it('drops unknown stage keys and empty names on write', async () => {
    writeModelsSetting(filePath, {
      review: 'my-review-model',
      plan: 'x',
      fix: '',
    } as Record<string, string>);

    expect(await readSettingsFile()).toBe(
      '{"models":{"review":"my-review-model"}}\n',
    );
  });

  it('saves any model name without checking it', () => {
    writeModelsSetting(filePath, { implement: 'no-such-model' });

    expect(readModelsSetting(filePath)).toEqual({ implement: 'no-such-model' });
  });

  it('rejects a non-string model without writing', async () => {
    expect(() =>
      writeModelsSetting(filePath, { review: 1 } as unknown as Record<
        string,
        string
      >),
    ).toThrow(TypeError);
    await expect(fs.stat(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each([
    ['missing key', '{"agent":"claude"}'],
    ['unparsable', '{models: {"review":"x"}'],
    ['array value', '{"models":["x"]}'],
    ['string value', '{"models":"x"}'],
    [
      'only unknown or invalid stages',
      '{"models":{"plan":"x","fix":1,"review":""}}',
    ],
    ['inherited key', '{"__proto__":{"models":{"review":"x"}}}'],
  ])('reads no models from a %s file', async (_name, content) => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);

    expect(readModelsSetting(filePath)).toBeUndefined();
  });

  it('keeps the valid stages of a hand-edited record', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(
      filePath,
      '{"models":{"review":"my-review-model","fix":1,"plan":"x","__proto__":{"verify":"y"}}}',
    );

    expect(readModelsSetting(filePath)).toEqual({ review: 'my-review-model' });
  });
});

describe('agents setting', () => {
  let filePath: string;

  beforeEach(async () => {
    filePath = path.join(
      await makeTempDir(),
      PROJECT_DIR,
      'yaawn-settings.json',
    );
  });

  it('saves an allow-listed agent per stage beside the models, dropping unknown stages and agents', async () => {
    writeModelsSetting(filePath, { review: 'my-review-model' });

    writeAgentsSetting(filePath, {
      implement: AGENT_CLAUDE,
      review: AGENT_CODEX,
      fix: '/bin/sh',
      plan: AGENT_VIBE,
    } as unknown as AgentsSetting);

    expect(readAgentsSetting(filePath)).toEqual({
      implement: AGENT_CLAUDE,
      review: AGENT_CODEX,
    });
    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '{"agents":{"implement":"claude","review":"codex"},"models":{"review":"my-review-model"}}\n',
    );
  });
});

describe('effort setting', () => {
  let filePath: string;

  beforeEach(async () => {
    filePath = path.join(
      await makeTempDir(),
      PROJECT_DIR,
      'yaawn-settings.json',
    );
  });

  async function readSettingsFile(): Promise<string> {
    return fs.readFile(filePath, 'utf8');
  }

  async function writeSettingsFile(content: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
  }

  it('round-trips a stage effort and a per-model effort', async () => {
    const effort = {
      implement: { default: 'low' },
      review: { default: 'high', models: { 'gpt-5.3-codex': 'xhigh' } },
    };

    writeEffortSetting(filePath, effort);

    expect(readEffortSetting(filePath)).toEqual(effort);
    expect(await readSettingsFile()).toBe(
      '{"effort":{"implement":{"default":"low"},"review":{"default":"high","models":{"gpt-5.3-codex":"xhigh"}}}}\n',
    );
  });

  it('saves an unsupported effort without checking it', () => {
    writeEffortSetting(filePath, { fix: { default: 'no-such-effort' } });

    expect(readEffortSetting(filePath)).toEqual({
      fix: { default: 'no-such-effort' },
    });
  });

  it('keeps the other choices when the effort is written, and the effort when another choice is', async () => {
    writeModelsSetting(filePath, { review: 'my-review-model' });

    writeEffortSetting(filePath, {
      review: { models: { 'my-review-model': 'low' } },
    });
    writeAgentsSetting(filePath, { review: AGENT_CLAUDE });

    expect(await readSettingsFile()).toBe(
      '{"agents":{"review":"claude"},"models":{"review":"my-review-model"},"effort":{"review":{"models":{"my-review-model":"low"}}}}\n',
    );
  });

  it('replaces the saved effort and removes the key when nothing is left', async () => {
    writeEffortSetting(filePath, { verify: { default: 'high' } });
    writeEffortSetting(filePath, { summarize: { default: '' } });

    expect(readEffortSetting(filePath)).toBeUndefined();
    expect(await readSettingsFile()).toBe('{}\n');
  });

  it('drops unknown stages, unknown keys and empty values on write', async () => {
    writeEffortSetting(filePath, {
      plan: { default: 'high' },
      review: {
        default: '',
        models: { '': 'low', 'my-model': '', other: 'medium' },
        extra: 'x',
      },
      fix: { models: {} },
    } as never);

    expect(await readSettingsFile()).toBe(
      '{"effort":{"review":{"models":{"other":"medium"}}}}\n',
    );
  });

  it.each([
    ['a non-object stage', { review: 'high' }],
    ['a non-string default', { review: { default: 1 } }],
    ['a non-object models record', { review: { models: ['high'] } }],
    ['a non-string model effort', { review: { models: { 'my-model': 1 } } }],
  ])('rejects %s without writing', async (_name, effort) => {
    expect(() => writeEffortSetting(filePath, effort as never)).toThrow(
      TypeError,
    );
    await expect(fs.stat(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each([
    ['missing key', '{"agent":"claude"}'],
    ['unparsable', '{effort: {"review":{"default":"x"}}'],
    ['array value', '{"effort":[{"default":"x"}]}'],
    ['string value', '{"effort":"high"}'],
    [
      'only unknown or invalid stages',
      '{"effort":{"plan":{"default":"x"},"fix":"high","review":{"default":1,"models":{"m":2}},"verify":{"default":""}}}',
    ],
    ['inherited key', '{"__proto__":{"effort":{"review":{"default":"x"}}}}'],
  ])('reads no effort from a %s file', async (_name, content) => {
    await writeSettingsFile(content);

    expect(readEffortSetting(filePath)).toBeUndefined();
  });

  it('keeps the valid entries of a hand-edited record', async () => {
    await writeSettingsFile(
      '{"effort":{"review":{"default":"high","models":{"a":"low","b":1,"c":""},"extra":"x"},"fix":{"default":2,"models":"x"},"plan":{"default":"x"}}}',
    );

    expect(readEffortSetting(filePath)).toEqual({
      review: { default: 'high', models: { a: 'low' } },
    });
  });

  it('keeps a model named __proto__ as a plain entry', async () => {
    await writeSettingsFile(
      '{"effort":{"review":{"models":{"__proto__":"low"}}}}',
    );

    const effort = readEffortSetting(filePath);

    expect(Object.keys(effort?.review?.models ?? {})).toEqual(['__proto__']);
    expect(effort?.review?.models?.['__proto__']).toBe('low');
  });
});

describe('readVerificationOpensPullRequestSetting', () => {
  it.each([
    ['missing key', '{"agent":"claude"}'],
    ['unparsable', '{verificationOpensPullRequest: true'],
    ['string value', '{"verificationOpensPullRequest":"true"}'],
    ['number value', '{"verificationOpensPullRequest":1}'],
    ['null value', '{"verificationOpensPullRequest":null}'],
    ['array document', '[true]'],
    ['inherited key', '{"__proto__":{"verificationOpensPullRequest":true}}'],
    [
      'oversized',
      `{"verificationOpensPullRequest":true,"pad":"${'x'.repeat(MAX_SETTINGS_SIZE)}"}`,
    ],
  ])('fails safe on a %s file', async (_name, content) => {
    const filePath = path.join(await makeTempDir(), 'yaawn-settings.json');
    await fs.writeFile(filePath, content);

    expect(readVerificationOpensPullRequestSetting(filePath)).toBeUndefined();
  });

  it('fails safe on a missing file', async () => {
    expect(
      readVerificationOpensPullRequestSetting(
        path.join(await makeTempDir(), 'missing.json'),
      ),
    ).toBeUndefined();
  });

  it('fails safe on a directory', async () => {
    expect(
      readVerificationOpensPullRequestSetting(await makeTempDir()),
    ).toBeUndefined();
  });

  it.each([true, false])('reads a plain %s', async (enabled) => {
    const filePath = path.join(await makeTempDir(), 'yaawn-settings.json');
    await fs.writeFile(
      filePath,
      JSON.stringify({
        agent: 'claude',
        agents: { review: 'claude' },
        verificationOpensPullRequest: enabled,
      }),
    );

    expect(readProjectSettings(filePath)).toEqual({
      agents: { review: AGENT_CLAUDE },
      verificationOpensPullRequest: enabled,
    });
  });
});

describe('readContextLimitSetting', () => {
  async function settingsFileWith(content: string): Promise<string> {
    const filePath = path.join(await makeTempDir(), 'yaawn-settings.json');
    await fs.writeFile(filePath, content);
    return filePath;
  }

  it('defaults to 120,000 tokens without a settings file', async () => {
    const filePath = path.join(await makeTempDir(), 'yaawn-settings.json');

    expect(readContextLimitSetting(filePath)).toBe(120_000);
    expect(DEFAULT_CONTEXT_LIMIT_TOKENS).toBe(120_000);
  });

  it('defaults to 120,000 tokens without the key', async () => {
    const filePath = await settingsFileWith('{"agent":"claude"}');

    expect(readContextLimitSetting(filePath)).toBe(120_000);
  });

  it('reads a positive whole number of tokens', async () => {
    const filePath = await settingsFileWith('{"contextLimitTokens":200000}');

    expect(readContextLimitSetting(filePath)).toBe(200_000);
  });

  it.each([
    ['a string', '"200000"'],
    ['zero', '0'],
    ['a negative number', '-1'],
    ['a decimal', '1.5'],
    ['a boolean', 'true'],
    ['null', 'null'],
    ['an unsafe integer', '9007199254740993'],
  ])('rejects %s as the limit, naming the key', async (_name, value) => {
    const filePath = await settingsFileWith(`{"contextLimitTokens":${value}}`);

    expect(() => readContextLimitSetting(filePath)).toThrow(ValidationError);
    expect(() => readContextLimitSetting(filePath)).toThrow(
      SETTING_CONTEXT_LIMIT_TOKENS,
    );
  });

  it.each([
    ['invalid JSON', '{contextLimitTokens: 200000'],
    ['an array', '[200000]'],
    [
      'an oversized file',
      `{"contextLimitTokens":200000,"pad":"${'x'.repeat(MAX_SETTINGS_SIZE)}"}`,
    ],
  ])('rejects %s, naming the file', async (_name, content) => {
    const filePath = await settingsFileWith(content);

    expect(() => readContextLimitSetting(filePath)).toThrow(LoadError);
    expect(() => readContextLimitSetting(filePath)).toThrow(filePath);
  });

  it('rejects a settings path that is not a regular file, naming it', async () => {
    const filePath = await makeTempDir();

    expect(() => readContextLimitSetting(filePath)).toThrow(LoadError);
    expect(() => readContextLimitSetting(filePath)).toThrow(filePath);
  });

  it('keeps the limit when the stage agents are saved again on a re-install', async () => {
    const filePath = await settingsFileWith(
      '{"agents":{"implement":"vibe"},"verificationOpensPullRequest":true,"contextLimitTokens":200000}',
    );

    writeAgentsSetting(filePath, { implement: AGENT_CLAUDE });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '{"agents":{"implement":"claude"},"verificationOpensPullRequest":true,"contextLimitTokens":200000}\n',
    );
    expect(readContextLimitSetting(filePath)).toBe(200_000);
  });

  it('drops an invalid limit on the next write', async () => {
    const filePath = await settingsFileWith('{"contextLimitTokens":0}');

    writeAgentsSetting(filePath, { implement: AGENT_CLAUDE });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '{"agents":{"implement":"claude"}}\n',
    );
  });
});

// The payload keeps its own copy of the limit rule, as it cannot import CLI code.
describe('context limit contract', () => {
  it("keeps the payload's default limit equal to the cli's", () => {
    expect(payloadContextLimit.DEFAULT_CONTEXT_LIMIT_TOKENS).toBe(
      DEFAULT_CONTEXT_LIMIT_TOKENS,
    );
  });

  it("keeps the payload's setting key equal to the cli's", () => {
    expect(payloadContextLimit.SETTING_CONTEXT_LIMIT_TOKENS).toBe(
      SETTING_CONTEXT_LIMIT_TOKENS,
    );
  });

  it("marks the cli's near boundary at the payload's near percent", () => {
    const boundary = (DEFAULT_CONTEXT_LIMIT_TOKENS * payloadContextLimit.NEAR_LIMIT_PERCENT) / 100;

    expect([
      peakLevel(boundary - 1, DEFAULT_CONTEXT_LIMIT_TOKENS),
      peakLevel(boundary, DEFAULT_CONTEXT_LIMIT_TOKENS),
    ]).toEqual(['ok', 'near']);
  });

  it.each([
    [107_999, 120_000],
    [108_000, 120_000],
    [120_000, 120_000],
    [120_001, 120_000],
    [179_999, 200_000],
    [180_000, 200_000],
    [200_000, 200_000],
    [200_001, 200_000],
  ])('cli and payload agree on the level of a %i-token peak under a %i limit', (tokens, limit) => {
    expect(payloadContextLimit.peakLevel(tokens, limit)).toBe(peakLevel(tokens, limit));
  });
});

describe('overnight timeout settings', () => {
  async function settingsFileWith(content: string): Promise<string> {
    const filePath = path.join(await makeTempDir(), 'yaawn-settings.json');
    await fs.writeFile(filePath, content);
    return filePath;
  }

  it('reads positive whole numbers of minutes for both timeouts', async () => {
    const filePath = await settingsFileWith(
      '{"verifyCommandTimeoutMinutes":90,"sessionTimeoutMinutes":180}',
    );

    expect(readProjectSettings(filePath)).toEqual({
      verifyCommandTimeoutMinutes: 90,
      sessionTimeoutMinutes: 180,
    });
  });

  it.each([
    ['a string', '"60"'],
    ['zero', '0'],
    ['a negative number', '-1'],
    ['a decimal', '1.5'],
    ['a boolean', 'true'],
    ['null', 'null'],
    ['an unsafe integer', '9007199254740993'],
  ])('leaves out %s as a timeout', async (_name, value) => {
    const filePath = await settingsFileWith(
      `{"verifyCommandTimeoutMinutes":${value},"sessionTimeoutMinutes":${value}}`,
    );

    expect(readProjectSettings(filePath)).toEqual({});
  });

  it('keeps both timeouts when the stage agents are saved again on a re-install', async () => {
    const filePath = await settingsFileWith(
      '{"agents":{"implement":"vibe"},"contextLimitTokens":200000,"verifyCommandTimeoutMinutes":90,"sessionTimeoutMinutes":180}',
    );

    writeAgentsSetting(filePath, { implement: AGENT_CLAUDE });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '{"agents":{"implement":"claude"},"contextLimitTokens":200000,"verifyCommandTimeoutMinutes":90,"sessionTimeoutMinutes":180}\n',
    );
  });

  it('drops invalid timeouts on the next write', async () => {
    const filePath = await settingsFileWith(
      '{"verifyCommandTimeoutMinutes":0,"sessionTimeoutMinutes":"120"}',
    );

    writeAgentsSetting(filePath, { implement: AGENT_CLAUDE });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      '{"agents":{"implement":"claude"}}\n',
    );
  });

  it('names the verify command timeout key', () => {
    expect(SETTING_VERIFY_COMMAND_TIMEOUT_MINUTES).toBe(
      'verifyCommandTimeoutMinutes',
    );
  });

  it('names the session timeout key', () => {
    expect(SETTING_SESSION_TIMEOUT_MINUTES).toBe('sessionTimeoutMinutes');
  });
});

describe('OutputDir', () => {
  const dir = new OutputDir('userRoles', 'roles');
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  it('places the directory and its files in the project directory', () => {
    expect(dir.displayPath()).toBe('.yaawn/roles');
    expect(dir.destinationPath(project)).toBe(
      path.join(project, PROJECT_DIR, 'roles'),
    );
    expect(dir.filePath(project, 'product-owner.role.md')).toBe(
      path.join(project, PROJECT_DIR, 'roles', 'product-owner.role.md'),
    );
  });

  it.each([
    '',
    '.',
    '..',
    '../x.role.md',
    'a/b.role.md',
    'a\\b.role.md',
    '*.role.md',
    '/etc/passwd',
    'x\u0000.role.md',
  ])('rejects the file name %j', (fileName) => {
    expect(() => dir.filePath(project, fileName)).toThrow(PathEscapeError);
  });

  it('rejects a directory symlinked outside the project', async () => {
    const outside = await makeTempDir();
    await fs.mkdir(path.join(project, PROJECT_DIR));
    await fs.symlink(outside, path.join(project, PROJECT_DIR, 'roles'));

    expect(() => dir.destinationPath(project)).toThrow(PathEscapeError);
    expect(() => dir.filePath(project, 'developer.role.md')).toThrow(
      PathEscapeError,
    );
  });

  it('rejects a role file symlinked outside the project', async () => {
    const outside = await makeTempDir();
    await fs.mkdir(path.join(project, PROJECT_DIR, 'roles'), {
      recursive: true,
    });
    await fs.writeFile(path.join(outside, 'target.md'), 'outside');
    await fs.symlink(
      path.join(outside, 'target.md'),
      path.join(project, PROJECT_DIR, 'roles', 'developer.role.md'),
    );

    expect(() => dir.filePath(project, 'developer.role.md')).toThrow(
      PathEscapeError,
    );
  });
});

describe('Config models', () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  it('round-trips the saved models, replacing the earlier ones', async () => {
    const config = loadConfig(packageRoot);

    expect(config.previousModels(project)).toBeUndefined();

    config.saveModels(project, { review: 'no-such-model', fix: 'my-fix' });
    config.saveModels(project, { review: 'no-such-model' });

    expect(
      await fs.readFile(
        path.join(project, PROJECT_DIR, 'yaawn-settings.json'),
        'utf8',
      ),
    ).toBe('{"models":{"review":"no-such-model"}}\n');
    expect(config.previousModels(project)).toEqual({ review: 'no-such-model' });
  });

  it('reads the default models of every agent and stage from the package', () => {
    const defaults = loadConfig(packageRoot).modelDefaults(packageRoot);

    for (const agent of agents()) {
      for (const stage of MODEL_STAGES) {
        expect(defaults[agent][stage]).not.toBe('');
      }
    }
    expect(defaults.claude).toEqual({
      implement: 'opus',
      summarize: 'haiku',
      review: 'sonnet',
      fix: 'opus',
      verify: 'opus',
    });
    expect(defaults.codex).toEqual({
      implement: 'gpt-6.1-sol',
      summarize: 'gpt-6-luna',
      review: 'gpt-6.1-terra',
      fix: 'gpt-6.1-sol',
      verify: 'gpt-6.1-sol',
    });
    expect(defaults.codex.review).not.toBe(defaults.codex.implement);
  });

  async function packageWithDefaults(content: string): Promise<string> {
    const root = await makeTempDir();
    await fs.mkdir(path.join(root, 'agents', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'agents', 'lib', MODEL_DEFAULTS_FILE),
      content,
    );
    return root;
  }

  it('fails closed on missing default models', async () => {
    const config = loadConfig(packageRoot);
    const root = await makeTempDir();

    expect(() => config.modelDefaults(root)).toThrow(LoadError);
  });

  it.each([
    ['unparsable', '{claude:'],
    ['missing agent', '{"claude":{},"vibe":{}}'],
    [
      'unknown agent',
      JSON.stringify({
        'retired-agent': { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        claude: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        vibe: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        codex: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
      }),
    ],
    [
      'missing stage',
      JSON.stringify({
        claude: { implement: 'a', summarize: 'a', review: 'a', fix: 'a' },
        vibe: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        codex: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
      }),
    ],
    [
      'empty model',
      JSON.stringify({
        claude: { implement: '', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        vibe: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
        codex: { implement: 'a', summarize: 'a', review: 'a', fix: 'a', verify: 'a' },
      }),
    ],
  ])('fails closed on %s default models', async (_name, content) => {
    const config = loadConfig(packageRoot);
    const root = await packageWithDefaults(content);

    expect(() => config.modelDefaults(root)).toThrow(ValidationError);
  });
});

describe('Config effort', () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  it('round-trips the saved effort, replacing the earlier one', async () => {
    const config = loadConfig(packageRoot);

    expect(config.previousEffort(project)).toBeUndefined();

    config.saveEffort(project, {
      review: { default: 'high' },
      fix: { default: 'low' },
    });
    config.saveEffort(project, {
      review: { models: { 'my-model': 'xhigh' } },
    });

    expect(
      await fs.readFile(
        path.join(project, PROJECT_DIR, 'yaawn-settings.json'),
        'utf8',
      ),
    ).toBe('{"effort":{"review":{"models":{"my-model":"xhigh"}}}}\n');
    expect(config.previousEffort(project)).toEqual({
      review: { models: { 'my-model': 'xhigh' } },
    });
  });

  it("reads claude's default effort per stage from the package", () => {
    const defaults = loadConfig(packageRoot).effortDefaults(packageRoot);

    expect(defaults.claude).toEqual({
      implement: 'high',
      summarize: 'high',
      review: 'high',
      fix: 'high',
      verify: 'high',
    });
  });

  it("reads codex's default effort per stage from the package", () => {
    const defaults = loadConfig(packageRoot).effortDefaults(packageRoot);

    expect(defaults.codex).toEqual({
      implement: 'high',
      summarize: 'medium',
      review: 'high',
      fix: 'high',
      verify: 'high',
    });
  });

  it("reads antigravity's default model and effort per stage from the package, each effort the one its model slug names", () => {
    const config = loadConfig(packageRoot);
    const models = config.modelDefaults(packageRoot);
    const efforts = config.effortDefaults(packageRoot);

    expect(models.antigravity).toEqual({
      implement: 'gemini-4-neon-high',
      summarize: 'gemini-3.8-flash-medium',
      review: 'gemini-4-neon-high',
      fix: 'gemini-4-neon-high',
      verify: 'gemini-4-neon-high',
    });
    for (const stage of MODEL_STAGES) {
      expect(models.antigravity[stage].endsWith(`-${efforts.antigravity[stage]}`)).toBe(true);
    }
  });

  async function packageWithEffortDefaults(content: string): Promise<string> {
    const root = await makeTempDir();
    await fs.mkdir(path.join(root, 'agents', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'agents', 'lib', EFFORT_DEFAULTS_FILE),
      content,
    );
    return root;
  }

  const allStages = (effort: string): Json =>
    Object.fromEntries(MODEL_STAGES.map((stage) => [stage, effort]));

  it('fails closed on missing default efforts', async () => {
    const config = loadConfig(packageRoot);
    const root = await makeTempDir();

    expect(() => config.effortDefaults(root)).toThrow(LoadError);
  });

  it.each([
    ['unparsable', '{claude:'],
    ['missing agent', JSON.stringify({ claude: allStages('high') })],
    [
      'unsupported agent',
      JSON.stringify({
        claude: allStages('high'),
        codex: allStages('high'),
        antigravity: allStages('high'),
        vibe: allStages('high'),
      }),
    ],
    [
      'unknown agent',
      JSON.stringify({
        'retired-agent': allStages('medium'),
        claude: allStages('high'),
        codex: allStages('high'),
        antigravity: allStages('high'),
      }),
    ],
    [
      'missing stage',
      JSON.stringify({
        claude: { implement: 'a', summarize: 'a', review: 'a', fix: 'a' },
        codex: allStages('high'),
        antigravity: allStages('high'),
      }),
    ],
    [
      'empty effort',
      JSON.stringify({
        claude: { ...allStages('high'), review: '' },
        codex: allStages('high'),
        antigravity: allStages('high'),
      }),
    ],
  ])('fails closed on %s default efforts', async (_name, content) => {
    const config = loadConfig(packageRoot);
    const root = await packageWithEffortDefaults(content);

    expect(() => config.effortDefaults(root)).toThrow(ValidationError);
  });
});

describe('review settings', () => {
  let project: string;

  beforeEach(async () => {
    project = await makeTempDir();
  });

  const settingsPath = (): string =>
    path.join(project, PROJECT_DIR, 'yaawn-settings.json');

  async function writeSettingsFile(content: string): Promise<void> {
    await fs.mkdir(path.dirname(settingsPath()), { recursive: true });
    await fs.writeFile(settingsPath(), content);
  }

  const allOn = Object.fromEntries(
    REVIEW_PERSPECTIVE_IDS.map((id) => [id, true]),
  );

  it('names the two review keys', () => {
    expect(SETTING_REVIEW_PERSPECTIVES).toBe('reviewPerspectives');
    expect(SETTING_REVIEW_CYCLES).toBe('reviewCycles');
  });

  it("knows the same perspective ids in the same order as the payload's list", () => {
    const config = loadConfig(packageRoot);

    expect([...REVIEW_PERSPECTIVE_IDS]).toEqual(
      config.reviewPerspectives(packageRoot).map(({ id }) => id),
    );
  });

  it('round-trips the perspectives and the cycle number', async () => {
    const config = loadConfig(packageRoot);

    expect(config.previousReviewPerspectives(project)).toBeUndefined();
    expect(config.previousReviewCycles(project)).toBeUndefined();

    config.saveReviewPerspectives(project, {
      ...allOn,
      api: false,
      accessibility: false,
    });
    config.saveReviewCycles(project, 3);

    expect(config.previousReviewPerspectives(project)).toEqual({
      ...allOn,
      api: false,
      accessibility: false,
    });
    expect(config.previousReviewCycles(project)).toBe(3);
    expect(await fs.readFile(settingsPath(), 'utf8')).toBe(
      '{"reviewPerspectives":{"correctness":true,"security":true,"api":false,"performance":true,"accessibility":false,"maintainability":true},"reviewCycles":3}\n',
    );
  });

  it('saves every perspective switched off', () => {
    const config = loadConfig(packageRoot);
    const allOff = Object.fromEntries(
      REVIEW_PERSPECTIVE_IDS.map((id) => [id, false]),
    );

    config.saveReviewPerspectives(project, allOff);

    expect(config.previousReviewPerspectives(project)).toEqual(allOff);
  });

  it('leaves out an unknown id and a value that is not a boolean on read', async () => {
    await writeSettingsFile(
      '{"reviewPerspectives":{"security":false,"style":false,"api":"no","__proto__":false}}',
    );

    expect(readProjectSettings(settingsPath())).toEqual({
      reviewPerspectives: { security: false },
    });
  });

  it.each([
    ['an array', '[]'],
    ['a string', '"all"'],
    ['null', 'null'],
    ['an object without a known id', '{"style":true}'],
  ])('leaves out %s as the perspectives', async (_name, value) => {
    await writeSettingsFile(`{"reviewPerspectives":${value}}`);

    expect(readProjectSettings(settingsPath())).toEqual({});
  });

  it.each([
    ['zero', '0'],
    ['a negative number', '-2'],
    ['a decimal', '1.5'],
    ['a string', '"3"'],
    ['a boolean', 'true'],
    ['null', 'null'],
    ['an unsafe integer', '9007199254740993'],
  ])('leaves out %s as the cycle number', async (_name, value) => {
    await writeSettingsFile(`{"reviewCycles":${value}}`);

    expect(readProjectSettings(settingsPath())).toEqual({});
  });

  it('keeps the other keys and their order when the review settings are written', async () => {
    await writeSettingsFile(
      '{"agents":{"implement":"claude"},"sessionTimeoutMinutes":180,"effort":{"fix":{"default":"low"}},"reviewPerspectives":{"api":false},"reviewCycles":2}',
    );

    writeReviewPerspectivesSetting(settingsPath(), { performance: false });
    writeReviewCyclesSetting(settingsPath(), 4);

    expect(await fs.readFile(settingsPath(), 'utf8')).toBe(
      '{"agents":{"implement":"claude"},"sessionTimeoutMinutes":180,"effort":{"fix":{"default":"low"}},"reviewPerspectives":{"performance":false},"reviewCycles":4}\n',
    );
  });

  it('keeps the review settings when another key is written', async () => {
    await writeSettingsFile(
      '{"agents":{"implement":"vibe"},"reviewPerspectives":{"api":false},"reviewCycles":2}',
    );

    writeAgentsSetting(settingsPath(), { implement: AGENT_CLAUDE });

    expect(await fs.readFile(settingsPath(), 'utf8')).toBe(
      '{"agents":{"implement":"claude"},"reviewPerspectives":{"api":false},"reviewCycles":2}\n',
    );
  });

  it('drops an unknown id on write', async () => {
    writeReviewPerspectivesSetting(settingsPath(), {
      security: false,
      style: true,
    } as never);

    expect(await fs.readFile(settingsPath(), 'utf8')).toBe(
      '{"reviewPerspectives":{"security":false}}\n',
    );
  });

  it.each([
    ['an array', []],
    ['null', null],
    ['a value that is not a boolean', { security: 'off' }],
  ])('throws a TypeError on %s as the perspectives before writing', async (_name, value) => {
    expect(() =>
      writeReviewPerspectivesSetting(settingsPath(), value as never),
    ).toThrow(TypeError);
    await expect(fs.access(settingsPath())).rejects.toThrow();
  });

  it.each([
    ['zero', 0],
    ['a decimal', 1.5],
    ['a string', '3'],
    ['an unsafe integer', Number.MAX_SAFE_INTEGER + 2],
  ])('throws a TypeError on %s as the cycle number before writing', async (_name, value) => {
    expect(() =>
      writeReviewCyclesSetting(settingsPath(), value as never),
    ).toThrow(TypeError);
    await expect(fs.access(settingsPath())).rejects.toThrow();
  });
});
