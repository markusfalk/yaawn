import { Writable } from 'node:stream';

import {
  agents,
  type Config,
  fill,
  loadConfig,
  type Messages,
  readPackageVersion,
} from '../config/index.js';
import {
  MODE_UNINSTALL,
  type Output,
  type OwlInput,
  Renderer,
  Screen,
  TerminalTooSmallError,
} from '../display/index.js';
import { type MetricsConfig, runMetrics } from '../metrics/index.js';
import type { GhRunner } from '../metrics/outcomes.js';
import { clackPrompts, type Prompts, ScreenPrompts } from '../wizard/index.js';
import { type Options, parseArgs } from './args.js';
import {
  describeError,
  detailTemplates,
  type ErrorTemplates,
  isPromptCancellation,
  printError,
  runWithSafetyNet,
  templatesFrom,
} from './errors.js';
import {
  EXIT_ERROR,
  EXIT_INTERRUPTED,
  EXIT_OK,
  type ExitCode,
} from './exit-codes.js';
import { Installer } from './install.js';
import { resolvePackageRoot } from './package-root.js';
import { resolveProjectRoot } from './project-root.js';
import { ScreenUi } from './screen-ui.js';
import type { Session, Ui, WizardPrompts } from './session.js';
import { Uninstaller } from './uninstall.js';
import { helpText, versionText } from './version.js';

/** The process dependencies of run, replaceable in tests. */
export interface RunDeps {
  readonly stdin: NodeJS.ReadableStream;
  readonly stdout: Output;
  readonly stderr: NodeJS.WritableStream;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: () => string;
  /** Reports whether stdin and stdout are both terminals. */
  readonly isTTY: () => boolean;
  /**
   * Picks the shell. Given, the run stays inline: the wizard asks with these
   * prompts and createUi's renderer draws everything else. Omitted, the run
   * uses the full-screen shell and its own prompts, unless env opts into the
   * inline shell, which then asks with @clack/prompts.
   */
  readonly prompts?: Prompts;
  /** Runs gh for the metrics report; without it the report shows the logged outcomes only. */
  readonly gh?: GhRunner;
  /**
   * Creates the inline renderer; Renderer by default. The inline shell draws
   * everything with it; the full-screen shell uses it only for the uninstall
   * and the summary printed after the screen is left.
   */
  readonly createUi?: (
    messages: Messages,
    brandColor: string,
    output: Output,
    input: OwlInput,
    env: NodeJS.ProcessEnv,
  ) => Ui;
  /** The URL of the entry module; locates the package root. */
  readonly entryUrl?: string;
}

/**
 * Runs the installer with args (without the program name) and returns the
 * exit code: 0 on success, 1 on any failure, 130 when cancelled. The
 * config is loaded and validated, and a terminal required, before
 * anything is written; an escaped error becomes one sanitized stderr line.
 */
export function run(args: readonly string[], deps: RunDeps): Promise<ExitCode> {
  return runWithSafetyNet(deps.stderr, () => runChecked(parseArgs(args), deps));
}

async function runChecked(options: Options, deps: RunDeps): Promise<ExitCode> {
  const packageRoot = resolvePackageRoot(deps.entryUrl);
  const config = loadConfig(packageRoot);
  const messages = config.wizard.messages;
  const templates = templatesFrom(messages);
  const version = readVersion(packageRoot, templates, deps.stderr);
  if (version === undefined) {
    return EXIT_ERROR;
  }
  const early = await earlyExit(options, messages, version, deps, {
    settingsPathOf: (projectRoot) => config.agentSettingsPath(projectRoot),
    brandColor: config.settings.brandColor,
    reviewPerspectives: () => config.reviewPerspectives(packageRoot),
  });
  if (early !== undefined) {
    return early;
  }
  const createUi = deps.createUi ?? createRenderer;
  const inline = createUi(
    messages,
    config.settings.brandColor,
    deps.stdout,
    deps.stdin,
    deps.env,
  );
  const shell: Shell =
    deps.prompts === undefined && !isInlineRequested(deps.env)
      ? fullScreenShell(config, inline, deps)
      : inlineShell(inline, deps.prompts ?? clackPrompts, deps);
  const session: Session = {
    config,
    packageRoot,
    projectRoot: resolveProjectRoot(deps.env, deps.cwd()),
    version,
    ui: shell.ui,
    templates,
  };
  return new Dispatcher(session, shell.wizardPrompts, deps.stderr).dispatch(
    options,
  );
}

/** What the flows draw with and the wizard asks with. */
interface Shell {
  readonly ui: Ui;
  readonly wizardPrompts: WizardPrompts;
}

/** Opts into the inline shell, which works at any terminal size; only exactly "1" opts in. */
const INLINE_ENV = 'YAAWN_INLINE';

function isInlineRequested(env: NodeJS.ProcessEnv): boolean {
  return env[INLINE_ENV] === '1';
}

/** The inline shell: the renderer draws everything and the wizard asks below it, at any terminal size. */
function inlineShell(inline: Ui, prompts: Prompts, deps: RunDeps): Shell {
  return {
    ui: inline,
    wizardPrompts: {
      prompts,
      context: { input: deps.stdin, output: deps.stdout },
    },
  };
}

/**
 * The full-screen shell: the intro, the mode menu, the spinner, the summary
 * and every wizard step are drawn in the alternate screen; the uninstall runs
 * inline. The wizard's inline lines are discarded, as the shell draws every
 * step itself and nothing else may write into the alternate screen.
 * ScreenPrompts owns the breadcrumb's group titles: every configured group
 * until the wizard is built, then the wizard's asked groups.
 */
function fullScreenShell(config: Config, inline: Ui, deps: RunDeps): Shell {
  const { messages } = config.wizard;
  const groups = config.wizard.groups.map((group) => group.title);
  const screen = new Screen({
    messages,
    output: deps.stdout,
    input: deps.stdin,
    brandColor: config.settings.brandColor,
    env: deps.env,
  });
  const prompts = new ScreenPrompts(screen, messages, groups);
  return {
    ui: new ScreenUi({ screen, prompts, inline, messages }),
    wizardPrompts: {
      prompts,
      context: { input: deps.stdin, output: discardingOutput() },
    },
  };
}

function discardingOutput(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

function createRenderer(
  messages: Messages,
  brandColor: string,
  output: Output,
  input: OwlInput,
  env: NodeJS.ProcessEnv,
): Ui {
  return new Renderer(messages, brandColor, output, input, env);
}

function readVersion(
  packageRoot: string,
  templates: ErrorTemplates,
  stderr: NodeJS.WritableStream,
): string | undefined {
  try {
    return readPackageVersion(packageRoot);
  } catch (error) {
    printError(stderr, describeError(templates, error));
    return undefined;
  }
}

/** Handles the runs that end before any flow starts: extra metrics arguments, invalid --agent, help, version, metrics and the missing terminal. */
async function earlyExit(
  options: Options,
  messages: Messages,
  version: string,
  deps: RunDeps,
  metricsConfig: MetricsConfig,
): Promise<ExitCode | undefined> {
  if (options.metricsExtraArgs) {
    printError(deps.stderr, messages.metricsUsage);
    return EXIT_ERROR;
  }
  if (options.invalidAgent) {
    printError(
      deps.stderr,
      fill(messages.invalidAgent, { agents: agents().join(', ') }),
    );
    return EXIT_ERROR;
  }
  if (options.help) {
    deps.stdout.write(`${helpText(messages, version)}\n`);
    return EXIT_OK;
  }
  if (options.version) {
    deps.stdout.write(`${versionText(messages, version)}\n`);
    return EXIT_OK;
  }
  if (options.metrics) {
    return runMetrics(messages, deps, metricsConfig);
  }
  if (!deps.isTTY()) {
    printError(
      deps.stderr,
      options.uninstall ? messages.uninstallNoTerminal : messages.noTerminal,
    );
    return EXIT_ERROR;
  }
  return undefined;
}

/**
 * Runs the uninstall when asked for by --uninstall or, for a project that
 * has yaawn installed, by the mode menu; every other run installs.
 */
class Dispatcher {
  constructor(
    private readonly session: Session,
    private readonly wizardPrompts: WizardPrompts,
    private readonly stderr: NodeJS.WritableStream,
  ) {}

  async dispatch(options: Options): Promise<ExitCode> {
    const uninstaller = new Uninstaller(this.session);
    if (options.uninstall) {
      return this.guardUninstall(async () =>
        uninstaller.run(await uninstaller.plan()),
      );
    }
    const installed = await uninstaller.findInstalled();
    if (installed !== undefined) {
      const uninstalled = await this.guardUninstall(async () => {
        if ((await this.session.ui.chooseMode()) === MODE_UNINSTALL) {
          this.session.ui.unsure();
          try {
            return await uninstaller.run(installed);
          } finally {
            await this.session.ui.dispose();
          }
        }
        return undefined;
      });
      if (uninstalled !== undefined) {
        return uninstalled;
      }
    }
    return this.guardInstall(() =>
      new Installer(
        this.session,
        this.wizardPrompts,
        options.agent,
        installed !== undefined,
      ).run(),
    );
  }

  private guardInstall(action: () => Promise<ExitCode>): Promise<ExitCode> {
    const messages = this.session.config.wizard.messages;
    return this.guard(action, messages.installCancelled, (error) =>
      describeError(this.session.templates, error),
    );
  }

  private guardUninstall<T>(action: () => Promise<T>): Promise<T | ExitCode> {
    const messages = this.session.config.wizard.messages;
    return this.guard(action, messages.uninstallCancelled, (error) =>
      fill(messages.uninstallFailed, {
        error: describeError(detailTemplates(this.session.templates), error),
      }),
    );
  }

  /**
   * Ctrl+C at a prompt prints cancelledText and exits 130; a terminal below
   * the minimum size prints the size error as it is and exits 1; any other
   * error prints one described line and exits 1. The full-screen shell is
   * left before, so every line lands on the normal screen.
   */
  private async guard<T>(
    action: () => Promise<T>,
    cancelledText: string,
    describe: (error: unknown) => string,
  ): Promise<T | ExitCode> {
    try {
      return await action();
    } catch (error) {
      if (isPromptCancellation(error)) {
        printError(this.stderr, cancelledText);
        return EXIT_INTERRUPTED;
      }
      if (error instanceof TerminalTooSmallError) {
        printError(this.stderr, error.message);
        return EXIT_ERROR;
      }
      printError(this.stderr, describe(error));
      return EXIT_ERROR;
    }
  }
}
