// The launch arguments: issue numbers or --ready and --max-parallel. A
// legacy --debug is still accepted so old scripts keep working, but ignored:
// every done or failed result reports agent, time, and tokens.

export interface LaunchRequest {
  issues: number[];
  ready: boolean;
  maxParallel: number | null;
}

const numberPattern = /^\d+$/;

function positiveInteger(token: string | undefined, label: string): number {
  const value = Number(token);
  if (
    !numberPattern.test(token ?? '') ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new Error(
      `${label} must be a positive integer, got ${JSON.stringify(token ?? '')}`,
    );
  }
  return value;
}

const legacyDebugFlag = '--debug';

const isNotDebugFlag = (arg: string): boolean => arg !== legacyDebugFlag;

export function parseLaunchRequest(args: string[]): LaunchRequest {
  const issues = new Set<number>();
  let ready = false;
  let maxParallel: number | null = null;
  const knownArgs = dropDebugFlag(args);
  for (let index = 0; index < knownArgs.length; index++) {
    const arg = knownArgs[index];
    if (arg === '--ready') ready = true;
    else if (arg === '--max-parallel' && maxParallel === null) {
      index += 1;
      maxParallel = positiveInteger(knownArgs[index], '--max-parallel');
    } else if (arg.startsWith('-'))
      throw new Error(`unexpected flag ${JSON.stringify(arg)}`);
    else issues.add(positiveInteger(arg, 'issue'));
  }
  if (ready && issues.size > 0)
    throw new Error('--ready takes no issue numbers');
  if (!ready && issues.size === 0) throw new Error('no issue given');
  return { issues: [...issues], ready, maxParallel };
}

export function toIssueNumber(text: string): number | null {
  const value = Number(text.trim());
  return numberPattern.test(text.trim()) &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : null;
}

// A lane started by an older parent copy may still get --debug appended.
export function dropDebugFlag(args: string[]): string[] {
  return args.filter(isNotDebugFlag);
}
