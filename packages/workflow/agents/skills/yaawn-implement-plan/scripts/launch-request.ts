// The launch arguments: issue numbers or --ready, --max-parallel and --debug.

export interface LaunchRequest {
  issues: number[];
  ready: boolean;
  maxParallel: number | null;
  // Token usage is always recorded, but only a --debug run reports it in
  // the results.
  debug: boolean;
}

const numberPattern = /^\d+$/;

function positiveInteger(token: string | undefined, label: string): number {
  const value = Number(token);
  if (
    !numberPattern.test(token ?? "") ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new Error(
      `${label} must be a positive integer, got ${JSON.stringify(token ?? "")}`,
    );
  }
  return value;
}

export const debugFlag = "--debug";

export interface DebugArguments {
  debug: boolean;
  rest: string[];
}

// --debug is a boolean flag: it takes no value and may appear only once.
export function splitDebugFlag(args: string[]): DebugArguments {
  const index = args.indexOf(debugFlag);
  if (index === -1) return { debug: false, rest: args };
  const rest = [...args.slice(0, index), ...args.slice(index + 1)];
  if (rest.includes(debugFlag))
    throw new Error(`${debugFlag} given more than once`);
  return { debug: true, rest };
}

export function parseLaunchRequest(args: string[]): LaunchRequest {
  const issues = new Set<number>();
  let ready = false;
  let maxParallel: number | null = null;
  let debug = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--ready") ready = true;
    else if (arg === debugFlag) debug = true;
    else if (arg === "--max-parallel" && maxParallel === null) {
      index += 1;
      maxParallel = positiveInteger(args[index], "--max-parallel");
    } else if (arg.startsWith("-"))
      throw new Error(`unexpected flag ${JSON.stringify(arg)}`);
    else issues.add(positiveInteger(arg, "issue"));
  }
  if (ready && issues.size > 0)
    throw new Error("--ready takes no issue numbers");
  if (!ready && issues.size === 0) throw new Error("no issue given");
  return { issues: [...issues], ready, maxParallel, debug };
}

export function toIssueNumber(text: string): number | null {
  const value = Number(text.trim());
  return numberPattern.test(text.trim()) &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : null;
}
