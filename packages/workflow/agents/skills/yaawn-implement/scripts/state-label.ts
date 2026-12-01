import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  type PipelineStep,
  type StateMove,
  isPipelineStep,
  moveStateLabel,
  pipelineSteps,
} from '../../../lib/yaawn-labels.js';

// Moves an issue's state label for a step the model runs from a SKILL.md.
// Name the step that just finished to move the label forward, or `back <step>`
// when the issue waits for that step again. The arguments come from a model,
// so the issue must be digits only and the step one of a fixed list; gh runs
// through the args-array helpers of yaawn-labels.ts, never a shell string. A
// failed gh call only warns (exit 0): the step that called it already saved.
//
// Usage: state-label.ts <issue> <step>
//        state-label.ts <issue> back <step>

const stepChoices = pipelineSteps.join('|');
const usage = [
  `usage: state-label.ts <issue> <${stepChoices}>`,
  `       state-label.ts <issue> back <${stepChoices}>`,
].join('\n');

const issuePattern = /^[1-9]\d*$/;

export interface StateLabelCommand {
  issue: number;
  move: StateMove;
}

const parseIssueArgument = (value: string | undefined): number | null => {
  if (value === undefined || !issuePattern.test(value)) return null;
  const issue = Number(value);
  return Number.isSafeInteger(issue) ? issue : null;
};

const parseStep = (value: string | undefined): PipelineStep | null =>
  value !== undefined && isPipelineStep(value) ? value : null;

const parseMove = (args: readonly string[]): StateMove | null => {
  const [first, second, ...extra] = args;
  if (extra.length > 0) return null;
  if (first === 'back') {
    const back = parseStep(second);
    return back === null ? null : { back };
  }
  const finished = second === undefined ? parseStep(first) : null;
  return finished === null ? null : { finished };
};

// The validated command, or null when any argument is outside the allowlist.
export function parseStateLabelCommand(args: readonly string[]): StateLabelCommand | null {
  const [issueArgument, ...moveArguments] = args;
  const issue = parseIssueArgument(issueArgument);
  const move = parseMove(moveArguments);
  return issue === null || move === null ? null : { issue, move };
}

// Returns the exit code: 1 for invalid arguments, 0 otherwise — a gh failure
// is a warning that names the rerun command, never an error.
export async function runStateLabel(args: readonly string[]): Promise<number> {
  const command = parseStateLabelCommand(args);
  if (command === null) {
    console.error(usage);
    return 1;
  }
  await moveStateLabel(command.issue, command.move);
  return 0;
}

// Only the script entry point runs, so tests can import the functions.
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  void runStateLabel(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
