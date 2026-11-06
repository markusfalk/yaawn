import {
  agents,
  fill,
  loadConfig,
  type Messages,
  readPackageVersion,
} from "../config/index.js";
import {
  MODE_UNINSTALL,
  type Output,
  type OwlInput,
  Renderer,
} from "../display/index.js";
import { type MetricsConfig, runMetrics } from "../metrics/index.js";
import { clackPrompts, type Prompts } from "../wizard/index.js";
import { type Options, parseArgs } from "./args.js";
import {
  describeError,
  detailTemplates,
  type ErrorTemplates,
  fallbackMissingPackageRoot,
  isPromptCancellation,
  printError,
  runWithSafetyNet,
  templatesFrom,
} from "./errors.js";
import {
  EXIT_ERROR,
  EXIT_INTERRUPTED,
  EXIT_OK,
  type ExitCode,
} from "./exit-codes.js";
import { Installer } from "./install.js";
import { resolvePackageRoot } from "./package-root.js";
import { resolveProjectRoot } from "./project-root.js";
import type { Session, Ui, WizardPrompts } from "./session.js";
import { Uninstaller } from "./uninstall.js";
import { helpText, versionText } from "./version.js";

/** The process dependencies of run, replaceable in tests. */
export interface RunDeps {
  readonly stdin: NodeJS.ReadableStream;
  readonly stdout: Output;
  readonly stderr: NodeJS.WritableStream;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: () => string;
  /** Reports whether stdin and stdout are both terminals. */
  readonly isTTY: () => boolean;
  /** The wizard's prompt functions; @clack/prompts by default. */
  readonly prompts?: Prompts;
  /** Creates the renderer that prints, animates the owl and asks the mode and uninstall questions; Renderer by default. */
  readonly createUi?: (
    messages: Messages,
    brandColor: string,
    output: Output,
    input: OwlInput,
    env: NodeJS.ProcessEnv,
  ) => Ui;
  /** The URL of the entry module; locates the package root when --package-root is omitted. */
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
  const packageRoot = resolvePackageRoot(options.packageRoot, deps.entryUrl);
  if (packageRoot === undefined) {
    printError(deps.stderr, fallbackMissingPackageRoot);
    return EXIT_ERROR;
  }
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
  });
  if (early !== undefined) {
    return early;
  }
  const createUi = deps.createUi ?? createRenderer;
  const session: Session = {
    config,
    packageRoot,
    projectRoot: resolveProjectRoot(deps.env, deps.cwd()),
    version,
    ui: createUi(
      messages,
      config.settings.brandColor,
      deps.stdout,
      deps.stdin,
      deps.env,
    ),
    templates,
  };
  const wizardPrompts: WizardPrompts = {
    prompts: deps.prompts ?? clackPrompts,
    context: { input: deps.stdin, output: deps.stdout },
  };
  return new Dispatcher(session, wizardPrompts, deps.stderr).dispatch(options);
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

/** Handles the runs that end before any flow starts: extra metrics arguments, a removed flag, invalid --agent, help, version, metrics and the missing terminal. */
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
  if (options.removedFlag !== undefined) {
    printError(deps.stderr, removedFlagMessage(options.removedFlag));
    return EXIT_ERROR;
  }
  if (options.invalidAgent) {
    printError(
      deps.stderr,
      fill(messages.invalidAgent, { agents: agents().join(", ") }),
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

function removedFlagMessage(flag: string): string {
  return `workflow: unknown option ${flag} — the installer is interactive only and needs a terminal`;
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
            this.session.ui.dispose();
          }
        }
        return undefined;
      });
      if (uninstalled !== undefined) {
        return uninstalled;
      }
    }
    return this.guardInstall(() =>
      new Installer(this.session, this.wizardPrompts, options.agent).run(),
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

  /** Ctrl+C at a prompt prints cancelledText and exits 130; any other error prints one described line and exits 1. */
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
      printError(this.stderr, describe(error));
      return EXIT_ERROR;
    }
  }
}
