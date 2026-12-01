import { isAgent, type Agent } from '../config/index.js';

export const agentFlag = '--agent';
export const metricsCommand = 'metrics';

/** The parsed command-line arguments; unknown arguments are ignored. */
export interface Options {
  readonly help: boolean;
  readonly version: boolean;
  readonly uninstall: boolean;
  /** True when the first argument is the metrics command. */
  readonly metrics: boolean;
  /** True when metrics is followed by any argument. */
  readonly metricsExtraArgs: boolean;
  /** The --agent value, undefined when omitted or invalid. */
  readonly agent: Agent | undefined;
  /** True when any --agent was given without an allowed value. */
  readonly invalidAgent: boolean;
}

type MutableOptions = { -readonly [K in keyof Options]: Options[K] };

export function parseArgs(args: readonly string[]): Options {
  const [command, ...extraArgs] = args;
  const metrics = command === metricsCommand;
  const options: MutableOptions = {
    help: false,
    version: false,
    uninstall: false,
    metrics,
    metricsExtraArgs: metrics && extraArgs.length > 0,
    agent: undefined,
    invalidAgent: false,
  };
  for (let index = 0; index < args.length; index++) {
    const consumesValue = applyArg(options, args[index] ?? '', args[index + 1]);
    if (consumesValue) {
      index++;
    }
  }
  return options;
}

/** Applies one argument and reports whether it consumed the next one as its value. */
function applyArg(
  options: MutableOptions,
  arg: string,
  next: string | undefined,
): boolean {
  switch (arg) {
    case '-h':
    case '--help':
      options.help = true;
      return false;
    case '-v':
    case '--version':
      options.version = true;
      return false;
    case '--uninstall':
      options.uninstall = true;
      return false;
    case agentFlag:
      setAgent(options, next ?? '');
      return next !== undefined;
    default:
      applyInlineValue(options, arg);
      return false;
  }
}

function applyInlineValue(options: MutableOptions, arg: string): void {
  if (arg.startsWith(`${agentFlag}=`)) {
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
