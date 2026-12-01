import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import {
  type Messages,
  CONFIG_DIR,
  EFFORT_DEFAULTS_FILE,
  INSTALL_TASKS_FILE,
  isAgent,
  loadConfig,
  MODEL_DEFAULTS_FILE,
  REVIEW_PERSPECTIVES_FILE,
  SETTINGS_FILE,
  WIZARD_FILE,
} from '../config/index.js';
import {
  type Mode,
  type Output,
  type OwlInput,
  Renderer,
} from '../display/index.js';
import type { CheckboxChoice, Prompts, SelectChoice } from '../wizard/index.js';
import { EXIT_OK, run } from './index.js';

// Shared by the run() tests: a temporary package and project, and a
// scripted terminal that answers the prompts.

const realPackageRoot = fileURLToPath(new URL('../../..', import.meta.url));

export const FIXTURE_VERSION = '9.8.7';

export const SETTINGS_PATH = '.yaawn/yaawn-settings.json';

/** The shipped entries uninstall removes. */
export const shippedEntries = [
  '.yaawn/skills/yaawn-a',
  '.yaawn/instructions/yaawn-x.ts.instructions.md',
  '.yaawn/instructions/yaawn-y.css.instructions.md',
  '.github/ISSUE_TEMPLATE/yaawn-bug.md',
];

/** The seed-only files: installed once, kept by uninstall. */
export const seededEntries = [
  '.yaawn/yaawn-definition-of-done.md',
  '.yaawn/yaawn-verification-commands.md',
];

export const ownFiles = [
  '.agents/skills/my-skill/SKILL.md',
  '.agents/instructions/my.instructions.md',
  '.github/ISSUE_TEMPLATE/bug.md',
  '.yaawn/plans/42/plan.md',
  'AGENTS.md',
  '.claude/CLAUDE.md',
];

export const CANCEL = 'cancel';

export const OWL_SHOCKED = ',___,\n(x,x)\n(   )\n-"-"-\n';

/** What the fake terminal answers; a question without an answer fails the run. */
interface Script {
  readonly prompts?: Prompts;
  readonly mode?: Mode | typeof CANCEL;
  readonly confirm?: boolean | typeof CANCEL;
  readonly terminal?: boolean;
  /** The width stdout reports; unknown when omitted. */
  readonly columns?: number;
  /** The height stdout reports; unknown when omitted. */
  readonly rows?: number;
  /** Runs the full-screen shell instead of answering with prompts; prompts is ignored with it. */
  readonly fullScreen?: boolean;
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
  text = '';
  readonly columns: number | undefined;
  readonly rows: number | undefined;
  readonly isTTY: boolean | undefined;
  private readonly colors: boolean;

  constructor(script: Script = {}) {
    super();
    this.columns = script.columns;
    this.rows = script.rows;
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
  return Object.assign(new Error('cancelled'), { name: 'ExitPromptError' });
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
    this.asked.push('mode');
    this.startOwl();
    return scripted(this.script.mode, 'mode');
  }

  override confirmUninstall(entries: readonly string[]): Promise<boolean> {
    this.asked.push(`confirm: ${entries.join(', ')}`);
    return scripted(this.script.confirm, 'confirm');
  }
}

export function firstChoice<Value>(choices: readonly SelectChoice<Value>[]): Value {
  const choice = choices[0];
  if (choice === undefined) {
    throw new Error('select without choices');
  }
  return choice.value;
}

/** Accepts every preselection, checks every language and submits every list empty. */
export const acceptingPrompts: Prompts = {
  select: async <Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }) => config.default ?? firstChoice(config.choices),
  input: async () => '',
  checkbox: async <Value>(config: {
    choices: readonly CheckboxChoice<Value>[];
  }) =>
    config.choices
      .filter((choice) => choice.checked || !isAgent(choice.value))
      .map((choice) => choice.value),
};

export const cancellingPrompts: Prompts = {
  select: () => Promise.reject(cancellation()),
  input: () => Promise.reject(cancellation()),
  checkbox: () => Promise.reject(cancellation()),
};

/** The parsed settings file; agents holds the agent per overnight stage. */
export interface SavedSettings {
  readonly agents?: Record<string, string>;
  readonly [key: string]: unknown;
}

export class Harness {
  constructor(
    readonly packageRoot: string,
    readonly projectRoot: string,
  ) {}

  async run(args: readonly string[], script: Script = {}): Promise<RunOutcome> {
    const stdout = new TextSink(script);
    const stderr = new TextSink();
    const asked: string[] = [];
    const code = await run(args, {
      stdin: Readable.from([]),
      stdout: stdout as unknown as Output,
      stderr,
      // ACCESSIBLE keeps the owl static, so the output is deterministic.
      env: { INIT_CWD: this.projectRoot, ACCESSIBLE: '1', ...script.env },
      cwd: () => path.join(this.projectRoot, 'unused'),
      isTTY: () => script.terminal ?? true,
      ...(script.fullScreen === true ? {} : { prompts: script.prompts ?? acceptingPrompts }),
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
      entryUrl: pathToFileURL(path.join(this.packageRoot, 'dist', 'cli', 'main.js')).href,
    });
    return { code, stdout: stdout.text, stderr: stderr.text, asked };
  }

  messages(): Messages {
    return loadConfig(this.packageRoot).wizard.messages;
  }

  project(relative: string): string {
    return path.join(this.projectRoot, ...relative.split('/'));
  }

  async writeProjectFile(relative: string, content: string): Promise<void> {
    await writeFile(this.project(relative), content);
  }

  async installWithOwnFiles(): Promise<void> {
    expect((await this.run([])).code).toBe(EXIT_OK);
    for (const relative of ownFiles) {
      await this.writeProjectFile(relative, 'mine');
    }
  }

  async savedSettings(): Promise<SavedSettings> {
    return JSON.parse(
      await fs.readFile(this.project(SETTINGS_PATH), 'utf8'),
    ) as SavedSettings;
  }

  async savedSettingsText(): Promise<string> {
    return fs.readFile(this.project(SETTINGS_PATH), 'utf8');
  }

  async expectExists(relatives: readonly string[]): Promise<void> {
    for (const relative of relatives) {
      await expect(fs.lstat(this.project(relative))).resolves.toBeDefined();
    }
  }

  async expectRemoved(relatives: readonly string[]): Promise<void> {
    for (const relative of relatives) {
      await expect(fs.lstat(this.project(relative))).rejects.toMatchObject({
        code: 'ENOENT',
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
    return fs.readFile(this.project(relative), 'utf8');
  }
}

export async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

export const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-cli-')),
  );
  tempDirs.push(dir);
  return dir;
}

export async function newHarness(): Promise<Harness> {
  const [packageRoot, projectRoot] = await Promise.all([
    makeTempDir(),
    makeTempDir(),
  ]);
  for (const name of [SETTINGS_FILE, WIZARD_FILE, INSTALL_TASKS_FILE]) {
    await writeFile(
      path.join(packageRoot, CONFIG_DIR, name),
      await fs.readFile(path.join(realPackageRoot, CONFIG_DIR, name), 'utf8'),
    );
  }
  for (const name of [MODEL_DEFAULTS_FILE, EFFORT_DEFAULTS_FILE, REVIEW_PERSPECTIVES_FILE]) {
    await writeFile(
      path.join(packageRoot, 'agents', 'lib', name),
      await fs.readFile(
        path.join(realPackageRoot, 'agents', 'lib', name),
        'utf8',
      ),
    );
  }
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: '@yaawn/workflow',
      version: FIXTURE_VERSION,
    }),
    'agents/skills/yaawn-a/SKILL.md': 'skill',
    'agents/instructions/yaawn-x.ts.instructions.md': 'ts',
    'agents/instructions/yaawn-y.css.instructions.md': 'css',
    'yaawn/yaawn-definition-of-done.md': '# Done\n',
    'yaawn/yaawn-verification-commands.md': '# Commands\n',
    'github/ISSUE_TEMPLATE/yaawn-bug.md': 'bug',
  };
  for (const [relative, content] of Object.entries(files)) {
    await writeFile(path.join(packageRoot, ...relative.split('/')), content);
  }
  return new Harness(packageRoot, projectRoot);
}
