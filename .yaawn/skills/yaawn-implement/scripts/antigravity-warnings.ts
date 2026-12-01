import { execFile } from 'node:child_process';
import { agentBinary } from '../../../lib/yaawn-agents.js';
import {
  type SessionKind,
  agyValue,
  configuredEffort,
  sessionModel,
  slugEffort,
} from './agent.js';
import { firstVersion, isVersionBelow } from './versions.js';

// Advisories for a launch with Antigravity stages: they warn but never block.
// Google offers no headless quota query, so the quota warning prints on every
// such launch; the version is only recommended, as yaawn's Antigravity
// support is experimental. A model slug that names its own effort overrides a
// differing saved effort, so that warns too.

const versionProbeTimeoutMs = 10_000;

// The latest agy release when yaawn's Antigravity support was written.
const recommendedVersion = [1, 5, 19] as const;
const recommended = `agy ${recommendedVersion.join('.')}+`;

// agy documents no --version flag, so its help is the fallback. No npm
// fallback: agy's package name is undocumented too.
const versionProbes = [['--version'], ['--help']] as const;

const quotaWarning =
  'antigravity quota: Google AI plans cap usage in rolling 5-hour and weekly windows that parallel lanes share — a lane that hits a cap waits until it resets; check /usage in agy before a long run';

// Spawned without a shell, so the output is the only thing agy controls.
// stdin is closed at once, so an agy that takes an undocumented flag for an
// interactive start reads end-of-input instead of waiting; SIGKILL at the
// timeout, so an agy ignoring SIGTERM never hangs the launch.
function probeOutput(args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const probe = execFile(
      agentBinary('antigravity'),
      [...args],
      { encoding: 'utf-8', timeout: versionProbeTimeoutMs, killSignal: 'SIGKILL' },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    probe.stdin?.end();
  });
}

async function probedVersion(args: readonly string[]): Promise<number[] | null> {
  try {
    return firstVersion(await probeOutput(args));
  } catch {
    return null;
  }
}

async function installedVersion(): Promise<number[] | null> {
  for (const args of versionProbes) {
    const version = await probedVersion(args);
    if (version?.every(Number.isSafeInteger)) return version;
  }
  return null;
}

async function versionWarning(): Promise<string | null> {
  const found = await installedVersion();
  if (found === null)
    return `antigravity: could not read the agy version — yaawn's experimental Antigravity support is tested with ${recommended}`;
  return isVersionBelow(found, recommendedVersion)
    ? `antigravity: ${recommended} recommended for yaawn's experimental Antigravity support (found ${found.join('.')})`
    : null;
}

export async function antigravityWarnings(): Promise<string[]> {
  const version = await versionWarning();
  return version === null ? [quotaWarning] : [quotaWarning, version];
}

function slugEffortOverride(
  model: string,
  kind: SessionKind,
  effort: string,
): string | null {
  const named = slugEffort(model);
  if (named === undefined || named === effort) return null;
  return `antigravity ${kind} stage: model ${model} names its own effort ${named}, which wins over the effort ${effort} set for it — pick a slug ending in -${effort} to run at ${effort}`;
}

// Only an effort saved in the settings can be overridden: the defaults file's
// effort equals its default slug's. Never throws, as it only advises: an
// unusable setting fails the session at its start. Both values pass agyValue
// first, so only plain words reach the terminal.
function antigravityEffortWarning(kind: SessionKind): string | null {
  try {
    const model = agyValue('model', sessionModel('antigravity', kind));
    const effort = configuredEffort(model, kind);
    return effort === undefined
      ? null
      : slugEffortOverride(model, kind, agyValue('effort', effort));
  } catch {
    return null;
  }
}

// One warning per given stage whose saved effort its model slug overrides.
export function antigravityEffortWarnings(stages: readonly SessionKind[]): string[] {
  return stages
    .map(antigravityEffortWarning)
    .filter((warning): warning is string => warning !== null);
}
