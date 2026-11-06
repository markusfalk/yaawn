import { isAgent, type Agent } from "../config/index.js";

export const packageRootFlag = "--package-root";
export const agentFlag = "--agent";
export const metricsCommand = "metrics";

/** The parsed command-line arguments; unknown arguments are ignored, the removed --yes is recorded. */
export interface Options {
  readonly help: boolean;
  readonly version: boolean;
  readonly uninstall: boolean;
  /** True when the first argument besides --package-root is the metrics command. */
  readonly metrics: boolean;
  /** True when metrics is followed by any argument besides --package-root. */
  readonly metricsExtraArgs: boolean;
  /** The --package-root value, undefined when omitted and "" when given without a value. */
  readonly packageRoot: string | undefined;
  /** The --agent value, undefined when omitted or invalid. */
  readonly agent: Agent | undefined;
  /** True when any --agent was given without an allowed value. */
  readonly invalidAgent: boolean;
  /** The first removed flag given, such as --yes, undefined when none was. */
  readonly removedFlag: string | undefined;
}

type MutableOptions = { -readonly [K in keyof Options]: Options[K] };

export function parseArgs(args: readonly string[]): Options {
  const [command, ...extraArgs] = withoutPackageRoot(args);
  const metrics = command === metricsCommand;
  const options: MutableOptions = {
    help: false,
    version: false,
    uninstall: false,
    metrics,
    metricsExtraArgs: metrics && extraArgs.length > 0,
    packageRoot: undefined,
    agent: undefined,
    invalidAgent: false,
    removedFlag: undefined,
  };
  for (let index = 0; index < args.length; index++) {
    const consumesValue = applyArg(options, args[index] ?? "", args[index + 1]);
    if (consumesValue) {
      index++;
    }
  }
  return options;
}

/** The arguments without --package-root and its value. */
function withoutPackageRoot(args: readonly string[]): string[] {
  const remaining: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === packageRootFlag) {
      index++;
    } else if (!arg.startsWith(`${packageRootFlag}=`)) {
      remaining.push(arg);
    }
  }
  return remaining;
}

/** Applies one argument and reports whether it consumed the next one as its value. */
function applyArg(
  options: MutableOptions,
  arg: string,
  next: string | undefined,
): boolean {
  switch (arg) {
    case "-h":
    case "--help":
      options.help = true;
      return false;
    case "-v":
    case "--version":
      options.version = true;
      return false;
    case "--uninstall":
      options.uninstall = true;
      return false;
    case packageRootFlag:
      options.packageRoot = next ?? "";
      return next !== undefined;
    case agentFlag:
      setAgent(options, next ?? "");
      return next !== undefined;
    case "-y":
    case "--yes":
      options.removedFlag ??= arg;
      return false;
    default:
      applyInlineValue(options, arg);
      return false;
  }
}

function applyInlineValue(options: MutableOptions, arg: string): void {
  if (arg.startsWith(`${packageRootFlag}=`)) {
    options.packageRoot = arg.slice(packageRootFlag.length + 1);
  } else if (arg.startsWith(`${agentFlag}=`)) {
    setAgent(options, arg.slice(agentFlag.length + 1));
  }
}

function setAgent(options: MutableOptions, value: string): void {
  if (isAgent(value)) {
    options.agent = value;
    return;
  }
  options.agent = undefined;
  options.invalidAgent = true;
}
