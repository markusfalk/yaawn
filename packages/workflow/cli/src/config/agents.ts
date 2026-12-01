import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { LoadError, ValidationError } from './errors.js';
import { contain } from './paths.js';
import { JsonLocation, readArray, readJsonDocument } from './strict-json.js';

/** The folder of the agent payload's shared data files inside the package root. */
export const AGENT_LIB_DIR = 'agents/lib';

/**
 * Name of the agent registry the agent payload ships in its lib/ folder:
 * the one list of coding agents, read by the installer and the payload.
 */
export const AGENTS_FILE = 'yaawn-agents.json';

/** The agents whose links the installer lays out; the registry decides which are allowed. */
export const AGENT_CLAUDE = 'claude';
export const AGENT_VIBE = 'vibe';
export const AGENT_CODEX = 'codex';
export const AGENT_ANTIGRAVITY = 'antigravity';

/**
 * A coding agent of the registry. Only agents of the registry are accepted
 * for --agent, the wizard's agent sections and the project's settings
 * file; check a value with isAgent.
 */
export type Agent = string;

/**
 * An agent name ends up in link paths and settings, so it stays a short plain word.
 * The same rules as the payload's own reader (agents/lib/yaawn-agents.ts,
 * checkedAgentNames); a contract test in config.test.ts keeps them equal.
 */
const AGENT_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * Reads the agent registry: a non-empty list of unique names of 1 to 32
 * lower-case letters, digits or dashes, starting with a letter. Anything
 * else throws a ValidationError, so a broken registry fails closed.
 */
export function decodeAgentNames(document: unknown): readonly Agent[] {
  const at = new JsonLocation(AGENTS_FILE);
  const names = readArray(document, at, readAgentName);
  if (names.length === 0) {
    throw at.error('must list at least one agent');
  }
  const duplicate = names.findIndex(
    (name, position) => names.indexOf(name) !== position,
  );
  if (duplicate !== -1) {
    throw at.index(duplicate).error('is a duplicate agent');
  }
  return names;
}

function readAgentName(value: unknown, at: JsonLocation): Agent {
  if (typeof value !== 'string' || !AGENT_NAME_PATTERN.test(value)) {
    throw at.error(
      'must be 1 to 32 lower-case letters, digits or dashes, starting with a letter',
    );
  }
  return value;
}

/**
 * The package root, which holds agents/lib/, worked out from this module's
 * own location: it runs from dist/config/ once built and from
 * cli/src/config/ in the repository. This is the one place that knows both
 * layouts. The other agent-lib readers in config.ts use the root that
 * resolvePackageRoot (cli/package-root.ts) computes and run.ts passes
 * through the session; the registry cannot take that root, because agents()
 * and isAgent() are called from many places without a parameter.
 * resolvePackageRoot itself only knows the built layout, so it cannot be
 * reused here.
 */
function moduleRelativePackageRoot(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const parentDir = path.dirname(moduleDir);
  return path.basename(parentDir) === 'dist'
    ? path.dirname(parentDir)
    : path.resolve(parentDir, '..', '..');
}

/**
 * The registry is read once per process and cached here: it ships with the
 * package, so it cannot change while the CLI runs, and isAgent() is called
 * for every value checked.
 */
let registry: readonly Agent[] | undefined;

/** The agents of the registry, read and validated once on first use. */
function registeredAgents(): readonly Agent[] {
  registry ??= decodeAgentNames(
    readJsonDocument(
      contain(moduleRelativePackageRoot(), AGENT_LIB_DIR, AGENTS_FILE),
      AGENTS_FILE,
    ),
  );
  return registry;
}

/** yaawn's runtime directory inside the project; the settings file lives there. */
export const PROJECT_DIR = '.yaawn';

/** Caps how much of the settings file is read, so a huge file cannot exhaust memory. */
export const MAX_SETTINGS_SIZE = 64 * 1024;

const SETTINGS_DIR_MODE = 0o755;
const SETTINGS_FILE_MODE = 0o644;

/** Returns the allowed coding agents in registry order. */
export function agents(): Agent[] {
  return [...registeredAgents()];
}

export function isAgent(value: unknown): value is Agent {
  return typeof value === 'string' && registeredAgents().includes(value);
}

/** The keys of the settings file; any other key is dropped on the next write. */
export const SETTING_AGENTS = 'agents';
export const SETTING_VERIFICATION_OPENS_PULL_REQUEST =
  'verificationOpensPullRequest';
export const SETTING_CONTEXT_LIMIT_TOKENS = 'contextLimitTokens';
export const SETTING_VERIFY_COMMAND_TIMEOUT_MINUTES =
  'verifyCommandTimeoutMinutes';
export const SETTING_SESSION_TIMEOUT_MINUTES = 'sessionTimeoutMinutes';
export const SETTING_MODELS = 'models';
export const SETTING_EFFORT = 'effort';
export const SETTING_REVIEW_PERSPECTIVES = 'reviewPerspectives';
export const SETTING_REVIEW_CYCLES = 'reviewCycles';

/**
 * The review perspectives of the overnight review, in review order. They
 * are the ids of the agent payload's lib/yaawn-review-perspectives.json; a
 * contract test keeps the two the same.
 */
export const REVIEW_PERSPECTIVE_IDS = [
  'correctness',
  'security',
  'api',
  'performance',
  'accessibility',
  'maintainability',
] as const;

export type ReviewPerspectiveId = (typeof REVIEW_PERSPECTIVE_IDS)[number];

/** Whether each perspective reviews in the overnight run; a perspective is absent when no valid choice is saved. */
export type ReviewPerspectivesSetting = Partial<
  Record<ReviewPerspectiveId, boolean>
>;

/** The overnight stages whose agent model the settings file can override, in display order. */
export const MODEL_STAGES = [
  'implement',
  'summarize',
  'review',
  'fix',
  'verify',
] as const;

export type ModelStage = (typeof MODEL_STAGES)[number];

/** The agent chosen per stage; a stage is absent when no agent is saved for it. */
export type AgentsSetting = Partial<Record<ModelStage, Agent>>;

/** The model chosen per stage; a stage is absent when the agent's default model applies. */
export type ModelsSetting = Partial<Record<ModelStage, string>>;

/** The thinking effort of one stage: for the whole stage, and per model name within it. */
export interface StageEffort {
  readonly default?: string;
  readonly models?: Readonly<Record<string, string>>;
}

/** The thinking effort chosen per stage; a stage is absent when the defaults file applies. */
export type EffortSetting = Partial<Record<ModelStage, StageEffort>>;

/** The context limit the metrics report checks peaks against when the settings file sets none. */
export const DEFAULT_CONTEXT_LIMIT_TOKENS = 120_000;

/** The allow-listed choices the settings file holds; a key is absent when no valid choice is saved. */
export interface ProjectSettings {
  readonly agents?: AgentsSetting;
  readonly verificationOpensPullRequest?: boolean;
  readonly contextLimitTokens?: number;
  readonly verifyCommandTimeoutMinutes?: number;
  readonly sessionTimeoutMinutes?: number;
  readonly models?: ModelsSetting;
  readonly effort?: EffortSetting;
  readonly reviewPerspectives?: ReviewPerspectivesSetting;
  readonly reviewCycles?: number;
}

/**
 * Returns the agent saved per stage in the settings file at filePath, or
 * undefined when the file cannot be read safely or holds no valid stage
 * agent. Unknown stage keys and agents outside the allow-list are left out.
 */
export function readAgentsSetting(filePath: string): AgentsSetting | undefined {
  return readProjectSettings(filePath).agents;
}

/**
 * Returns whether the settings file at filePath enables pull requests
 * after verification, or undefined when the file cannot be read safely or
 * the value is not a plain boolean.
 */
export function readVerificationOpensPullRequestSetting(
  filePath: string,
): boolean | undefined {
  return readProjectSettings(filePath).verificationOpensPullRequest;
}

/**
 * Returns the models saved per stage in the settings file at filePath, or
 * undefined when the file cannot be read safely or holds no valid stage
 * model. Unknown stage keys, non-string and empty names are left out; a
 * model name itself is never checked, the agent CLI reports an unsupported
 * one at session start.
 */
export function readModelsSetting(filePath: string): ModelsSetting | undefined {
  return readProjectSettings(filePath).models;
}

/**
 * Returns the thinking effort saved per stage in the settings file at
 * filePath, or undefined when the file cannot be read safely or holds no
 * valid entry. Unknown stage and stage keys, non-string and empty values
 * are left out; an effort itself is never checked, the agent CLI reports
 * an unsupported one at session start.
 */
export function readEffortSetting(filePath: string): EffortSetting | undefined {
  return readProjectSettings(filePath).effort;
}

/**
 * Returns the context limit saved in the settings file at filePath, or
 * DEFAULT_CONTEXT_LIMIT_TOKENS when the file or the key is missing. Unlike
 * the other readers it fails closed, so a typo in the limit is never
 * silently replaced: it throws a LoadError naming the file when the file
 * is a symlink, not a regular file, oversized, unreadable or not a JSON
 * object, and a ValidationError naming the key when the value is not a
 * positive safe integer.
 */
export function readContextLimitSetting(filePath: string): number {
  const text = readStrictText(filePath);
  if (text === undefined) {
    return DEFAULT_CONTEXT_LIMIT_TOKENS;
  }
  const document = parseObject(text);
  if (document === undefined) {
    throw new LoadError(filePath, 'not a JSON object');
  }
  if (!Object.hasOwn(document, SETTING_CONTEXT_LIMIT_TOKENS)) {
    return DEFAULT_CONTEXT_LIMIT_TOKENS;
  }
  const limit = ownValue(document, SETTING_CONTEXT_LIMIT_TOKENS);
  if (!isPositiveWholeNumber(limit)) {
    throw new ValidationError(
      filePath,
      SETTING_CONTEXT_LIMIT_TOKENS,
      'must be a positive whole number of tokens',
    );
  }
  return limit;
}

/**
 * Returns whether each review perspective is switched on in the settings
 * file at filePath, or undefined when the file cannot be read safely or
 * holds no valid choice. Unknown ids and values that are not a plain
 * boolean are left out.
 */
export function readReviewPerspectivesSetting(
  filePath: string,
): ReviewPerspectivesSetting | undefined {
  return readProjectSettings(filePath).reviewPerspectives;
}

/**
 * Returns the number of review cycles saved in the settings file at
 * filePath, or undefined when the file cannot be read safely or the value
 * is not a safe whole number from 1.
 */
export function readReviewCyclesSetting(filePath: string): number | undefined {
  return readProjectSettings(filePath).reviewCycles;
}

/** Whether value is a whole number above zero that JSON round-trips exactly. */
function isPositiveWholeNumber(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/**
 * Returns the allow-listed choices of the settings file at filePath. A
 * missing, irregular, oversized or unparsable file yields no choices, and
 * each key with a value outside its allow-list is left out.
 */
export function readProjectSettings(filePath: string): ProjectSettings {
  const text = readBoundedText(filePath);
  return text === undefined ? {} : allowListed(parseObject(text));
}

function allowListed(document: object | undefined): ProjectSettings {
  if (document === undefined) {
    return {};
  }
  const verificationOpensPullRequest = ownValue(
    document,
    SETTING_VERIFICATION_OPENS_PULL_REQUEST,
  );
  const contextLimitTokens = ownValue(document, SETTING_CONTEXT_LIMIT_TOKENS);
  const verifyCommandTimeoutMinutes = ownValue(
    document,
    SETTING_VERIFY_COMMAND_TIMEOUT_MINUTES,
  );
  const sessionTimeoutMinutes = ownValue(
    document,
    SETTING_SESSION_TIMEOUT_MINUTES,
  );
  const stageAgents = allowListedAgents(ownValue(document, SETTING_AGENTS));
  const models = allowListedModels(ownValue(document, SETTING_MODELS));
  const effort = allowListedEffort(ownValue(document, SETTING_EFFORT));
  const reviewPerspectives = allowListedReviewPerspectives(
    ownValue(document, SETTING_REVIEW_PERSPECTIVES),
  );
  const reviewCycles = ownValue(document, SETTING_REVIEW_CYCLES);
  return {
    ...(stageAgents === undefined ? {} : { agents: stageAgents }),
    ...(typeof verificationOpensPullRequest === 'boolean'
      ? { verificationOpensPullRequest }
      : {}),
    ...(isPositiveWholeNumber(contextLimitTokens)
      ? { contextLimitTokens }
      : {}),
    ...(isPositiveWholeNumber(verifyCommandTimeoutMinutes)
      ? { verifyCommandTimeoutMinutes }
      : {}),
    ...(isPositiveWholeNumber(sessionTimeoutMinutes)
      ? { sessionTimeoutMinutes }
      : {}),
    ...(models === undefined ? {} : { models }),
    ...(effort === undefined ? {} : { effort }),
    ...(reviewPerspectives === undefined ? {} : { reviewPerspectives }),
    ...(isPositiveWholeNumber(reviewCycles) ? { reviewCycles } : {}),
  };
}

/** The known perspectives of value with a plain boolean, in review order, or undefined when none is left. */
function allowListedReviewPerspectives(
  value: unknown,
): ReviewPerspectivesSetting | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const switches = REVIEW_PERSPECTIVE_IDS.flatMap((id) => {
    const on = ownValue(value, id);
    return typeof on === 'boolean' ? [[id, on] as const] : [];
  });
  return switches.length === 0 ? undefined : Object.fromEntries(switches);
}

/** The known stages of value with an allow-listed agent, or undefined when none is left. */
function allowListedAgents(value: unknown): AgentsSetting | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const stageAgents: AgentsSetting = {};
  for (const stage of MODEL_STAGES) {
    const agent = ownValue(value, stage);
    if (isAgent(agent)) {
      stageAgents[stage] = agent;
    }
  }
  return Object.keys(stageAgents).length === 0 ? undefined : stageAgents;
}

/** The known stages of value with a non-empty string model, or undefined when none is left. */
function allowListedModels(value: unknown): ModelsSetting | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const models: ModelsSetting = {};
  for (const stage of MODEL_STAGES) {
    const model = ownValue(value, stage);
    if (typeof model === 'string' && model !== '') {
      models[stage] = model;
    }
  }
  return Object.keys(models).length === 0 ? undefined : models;
}

/** The known stages of value with a valid stage effort, or undefined when none is left. */
function allowListedEffort(value: unknown): EffortSetting | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const effort: EffortSetting = {};
  for (const stage of MODEL_STAGES) {
    const stageEffort = allowListedStageEffort(ownValue(value, stage));
    if (stageEffort !== undefined) {
      effort[stage] = stageEffort;
    }
  }
  return Object.keys(effort).length === 0 ? undefined : effort;
}

function allowListedStageEffort(value: unknown): StageEffort | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const stageDefault = ownValue(value, 'default');
  const models = allowListedModelEfforts(ownValue(value, 'models'));
  if (!isEffort(stageDefault) && models === undefined) {
    return undefined;
  }
  return {
    ...(isEffort(stageDefault) ? { default: stageDefault } : {}),
    ...(models === undefined ? {} : { models }),
  };
}

/**
 * The entries of value with a non-empty model name and effort, or
 * undefined when none is left. The record has no prototype, so a model
 * named __proto__ stays a plain entry.
 */
function allowListedModelEfforts(
  value: unknown,
): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const models: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const [model, effort] of Object.entries(value)) {
    if (model !== '' && isEffort(effort)) {
      models[model] = effort;
    }
  }
  return Object.keys(models).length === 0 ? undefined : models;
}

function isEffort(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownValue(document: object, key: string): unknown {
  return Object.hasOwn(document, key)
    ? (document as Record<string, unknown>)[key]
    : undefined;
}

function readBoundedText(filePath: string): string | undefined {
  try {
    if (!fs.statSync(filePath).isFile()) {
      return undefined;
    }
    const buffer = readAtMost(filePath, MAX_SETTINGS_SIZE + 1);
    return buffer.length > MAX_SETTINGS_SIZE
      ? undefined
      : buffer.toString('utf8');
  } catch {
    return undefined;
  }
}

function readAtMost(filePath: string, limit: number): Buffer {
  const descriptor = fs.openSync(filePath, 'r');
  try {
    return readDescriptorAtMost(descriptor, limit);
  } finally {
    fs.closeSync(descriptor);
  }
}

function readDescriptorAtMost(descriptor: number, limit: number): Buffer {
  const buffer = Buffer.alloc(limit);
  let total = 0;
  let bytesRead = -1;
  while (total < limit && bytesRead !== 0) {
    bytesRead = fs.readSync(descriptor, buffer, total, limit - total, null);
    total += bytesRead;
  }
  return buffer.subarray(0, total);
}

/**
 * Returns the text of the settings file at filePath, or undefined when it
 * does not exist. The file is opened without following a symlink and
 * checked on the open descriptor, so it cannot be swapped between check
 * and read; O_NONBLOCK keeps a FIFO from hanging the open.
 */
function readStrictText(filePath: string): string | undefined {
  let descriptor: number;
  try {
    descriptor = openWithoutFollowing(filePath);
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) {
      return undefined;
    }
    throw new LoadError(
      filePath,
      isErrorCode(error, 'ELOOP') || isErrorCode(error, 'EISDIR')
        ? NOT_A_REGULAR_FILE
        : error,
    );
  }
  try {
    if (!fs.fstatSync(descriptor).isFile()) {
      throw new LoadError(filePath, NOT_A_REGULAR_FILE);
    }
    const buffer = readDescriptorAtMost(descriptor, MAX_SETTINGS_SIZE + 1);
    if (buffer.length > MAX_SETTINGS_SIZE) {
      throw new LoadError(
        filePath,
        `larger than ${MAX_SETTINGS_SIZE} bytes`,
      );
    }
    return buffer.toString('utf8');
  } catch (error) {
    throw error instanceof LoadError ? error : new LoadError(filePath, error);
  } finally {
    fs.closeSync(descriptor);
  }
}

const NOT_A_REGULAR_FILE = 'not a regular file';

function openWithoutFollowing(filePath: string): number {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  if (O_NOFOLLOW === undefined) {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      throw Object.assign(new Error(NOT_A_REGULAR_FILE), { code: 'ELOOP' });
    }
    return fs.openSync(filePath, O_RDONLY);
  }
  return fs.openSync(filePath, O_RDONLY | O_NOFOLLOW | (O_NONBLOCK ?? 0));
}

function isErrorCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === code;
}

function parseObject(text: string): object | undefined {
  try {
    const document = JSON.parse(text) as unknown;
    return typeof document === 'object' &&
      document !== null &&
      !Array.isArray(document)
      ? document
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Saves whether verification opens a pull request in the settings file at
 * filePath, keeping its other allow-listed choices. The caller must have
 * contained filePath inside the project.
 */
export function writeVerificationOpensPullRequestSetting(
  filePath: string,
  enabled: boolean,
): void {
  if (typeof enabled !== 'boolean') {
    throw new TypeError(
      `${SETTING_VERIFICATION_OPENS_PULL_REQUEST} must be a boolean`,
    );
  }
  updateProjectSettings(filePath, { verificationOpensPullRequest: enabled });
}

/**
 * Saves the agent per stage in the settings file at filePath, replacing the
 * saved agents and keeping its other allow-listed choices. Unknown stage
 * keys and agents outside the allow-list are dropped. The caller must have
 * contained filePath inside the project.
 */
export function writeAgentsSetting(
  filePath: string,
  stageAgents: AgentsSetting,
): void {
  writeProjectSettings(filePath, {
    ...readProjectSettings(filePath),
    agents: allowListedAgents(stageAgents),
  });
}

/**
 * Saves the model per stage in the settings file at filePath, replacing the
 * saved models and keeping its other allow-listed choices. Unknown stage
 * keys and empty names are dropped; a stage value that is not a string
 * throws a TypeError before anything is written. The caller must have
 * contained filePath inside the project.
 */
export function writeModelsSetting(
  filePath: string,
  models: ModelsSetting,
): void {
  for (const stage of MODEL_STAGES) {
    const model = ownValue(models, stage);
    if (model !== undefined && typeof model !== 'string') {
      throw new TypeError(`${SETTING_MODELS}.${stage} must be a string`);
    }
  }
  writeProjectSettings(filePath, {
    ...readProjectSettings(filePath),
    models: allowListedModels(models),
  });
}

/**
 * Saves the thinking effort per stage in the settings file at filePath,
 * replacing the saved effort and keeping its other allow-listed choices.
 * Unknown stage and stage keys and empty values are dropped; a value of
 * the wrong type throws a TypeError before anything is written. An effort
 * itself is never checked. The caller must have contained filePath inside
 * the project.
 */
export function writeEffortSetting(
  filePath: string,
  effort: EffortSetting,
): void {
  assertEffortShape(effort);
  writeProjectSettings(filePath, {
    ...readProjectSettings(filePath),
    effort: allowListedEffort(effort),
  });
}

function assertEffortShape(effort: unknown): void {
  if (!isRecord(effort)) {
    throw new TypeError(`${SETTING_EFFORT} must be an object`);
  }
  for (const stage of MODEL_STAGES) {
    const stageEffort = ownValue(effort, stage);
    if (stageEffort !== undefined) {
      assertStageEffortShape(stageEffort, `${SETTING_EFFORT}.${stage}`);
    }
  }
}

function assertStageEffortShape(stageEffort: unknown, at: string): void {
  if (!isRecord(stageEffort)) {
    throw new TypeError(`${at} must be an object`);
  }
  const stageDefault = ownValue(stageEffort, 'default');
  if (stageDefault !== undefined && typeof stageDefault !== 'string') {
    throw new TypeError(`${at}.default must be a string`);
  }
  const models = ownValue(stageEffort, 'models');
  if (models === undefined) {
    return;
  }
  if (!isRecord(models)) {
    throw new TypeError(`${at}.models must be an object`);
  }
  for (const [model, modelEffort] of Object.entries(models)) {
    if (typeof modelEffort !== 'string') {
      throw new TypeError(`${at}.models.${model} must be a string`);
    }
  }
}

/**
 * Saves whether each review perspective is switched on in the settings
 * file at filePath, replacing the saved switches and keeping its other
 * allow-listed choices. Unknown ids are dropped; a value that is not an
 * object, or a switch that is not a boolean, throws a TypeError before
 * anything is written. The caller must have contained filePath inside the
 * project.
 */
export function writeReviewPerspectivesSetting(
  filePath: string,
  perspectives: ReviewPerspectivesSetting,
): void {
  if (!isRecord(perspectives)) {
    throw new TypeError(`${SETTING_REVIEW_PERSPECTIVES} must be an object`);
  }
  for (const id of REVIEW_PERSPECTIVE_IDS) {
    const on = ownValue(perspectives, id);
    if (on !== undefined && typeof on !== 'boolean') {
      throw new TypeError(
        `${SETTING_REVIEW_PERSPECTIVES}.${id} must be a boolean`,
      );
    }
  }
  writeProjectSettings(filePath, {
    ...readProjectSettings(filePath),
    reviewPerspectives: allowListedReviewPerspectives(perspectives),
  });
}

/**
 * Saves the number of review cycles in the settings file at filePath,
 * keeping its other allow-listed choices; a value that is not a safe whole
 * number from 1 throws a TypeError before anything is written. The caller
 * must have contained filePath inside the project.
 */
export function writeReviewCyclesSetting(
  filePath: string,
  cycles: number,
): void {
  if (!isPositiveWholeNumber(cycles)) {
    throw new TypeError(
      `${SETTING_REVIEW_CYCLES} must be a whole number from 1`,
    );
  }
  updateProjectSettings(filePath, { reviewCycles: cycles });
}

/**
 * Read-modify-write of the settings file at filePath, creating its
 * directory: the allow-listed choices already saved are merged with
 * update, and anything else in the file is dropped. The content goes to a
 * sibling temp file first and is renamed into place, so a crash never
 * leaves a half-written settings file.
 */
function updateProjectSettings(
  filePath: string,
  update: ProjectSettings,
): void {
  writeProjectSettings(filePath, {
    ...readProjectSettings(filePath),
    ...update,
  });
}

function writeProjectSettings(
  filePath: string,
  settings: ProjectSettings,
): void {
  createSettingsDir(filePath);
  writeFileAtomically(
    filePath,
    `${JSON.stringify(orderedSettings(settings))}\n`,
  );
}

/** The settings in a stable key order, so the file does not churn between writes. */
function orderedSettings(settings: ProjectSettings): ProjectSettings {
  return {
    ...(settings.agents === undefined ? {} : { agents: settings.agents }),
    ...(settings.verificationOpensPullRequest === undefined
      ? {}
      : {
          verificationOpensPullRequest: settings.verificationOpensPullRequest,
        }),
    ...(settings.contextLimitTokens === undefined
      ? {}
      : { contextLimitTokens: settings.contextLimitTokens }),
    ...(settings.verifyCommandTimeoutMinutes === undefined
      ? {}
      : {
          verifyCommandTimeoutMinutes: settings.verifyCommandTimeoutMinutes,
        }),
    ...(settings.sessionTimeoutMinutes === undefined
      ? {}
      : { sessionTimeoutMinutes: settings.sessionTimeoutMinutes }),
    ...(settings.models === undefined ? {} : { models: settings.models }),
    ...(settings.effort === undefined ? {} : { effort: settings.effort }),
    ...(settings.reviewPerspectives === undefined
      ? {}
      : { reviewPerspectives: settings.reviewPerspectives }),
    ...(settings.reviewCycles === undefined
      ? {}
      : { reviewCycles: settings.reviewCycles }),
  };
}

/** Creates the directory that holds the settings file at filePath. */
export function createSettingsDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), {
    recursive: true,
    mode: SETTINGS_DIR_MODE,
  });
}

function writeFileAtomically(filePath: string, content: string): void {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tempPath, content, {
      flag: 'wx',
      mode: SETTINGS_FILE_MODE,
    });
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}
