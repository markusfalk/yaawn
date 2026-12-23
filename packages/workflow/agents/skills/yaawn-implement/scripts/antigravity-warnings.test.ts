import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  antigravityEffortWarnings,
  antigravityWarnings,
} from './antigravity-warnings.js';

// What `agy <args>` prints, keyed by the joined arguments; a missing entry
// makes the call fail like an unknown flag. Each probe's options and whether
// its stdin was closed are recorded. The settings file's text, or null for a
// missing file.
const { agyOutputs, probeOptions, closedStdins, settings } = vi.hoisted(() => ({
  agyOutputs: new Map<string, string>(),
  probeOptions: [] as unknown[],
  closedStdins: [] as boolean[],
  settings: { text: null as string | null },
}));

const mainCopyPath = '/project/main';

// git as a lane worktree sees it: the settings file is read from the main
// copy on the default branch, not from the lane.
const gitAnswers = vi.hoisted(
  () =>
    new Map<string, string>([
      [
        'worktree list --porcelain',
        [
          'worktree /project/.git\nbare\n',
          'worktree /project/yaawn-142-lane\nHEAD 1111111111111111111111111111111111111111\nbranch refs/heads/yaawn-142-lane\n',
          'worktree /project/main\nHEAD 2222222222222222222222222222222222222222\nbranch refs/heads/main\n',
        ].join('\n'),
      ],
      ['rev-parse --path-format=absolute --git-common-dir', '/project/.git\n'],
      ['--git-dir /project/.git symbolic-ref --quiet --short HEAD', 'main\n'],
    ]),
);

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  const { join } = await import('node:path');
  const { settingsPath } = await import('../../../lib/yaawn-paths.js');
  return {
    ...fs,
    readFileSync: ((path: unknown, ...rest: unknown[]) => {
      if (path !== join(mainCopyPath, settingsPath))
        return (fs.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
      if (settings.text === null)
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return settings.text;
    }) as typeof fs.readFileSync,
  };
});

type ExecFileCallback = (error: Error | null, stdout?: string, stderr?: string) => void;

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const execFile = (
    command: string,
    args: readonly string[],
    options: unknown,
    callback: ExecFileCallback,
  ) => {
    probeOptions.push(options);
    const probeIndex = closedStdins.push(false) - 1;
    const stdout = command === 'agy' ? agyOutputs.get(args.join(' ')) : undefined;
    queueMicrotask(() =>
      stdout === undefined
        ? callback(new Error(`unexpected command: ${command} ${args.join(' ')}`))
        : callback(null, stdout, ''),
    );
    return { stdin: { end: () => (closedStdins[probeIndex] = true) } };
  };
  function execFileSync(file: unknown, ...rest: unknown[]): unknown {
    const [args] = rest;
    const answer = file === 'git' && Array.isArray(args) ? gitAnswers.get(args.join(' ')) : undefined;
    return answer ?? (actual.execFileSync as (...all: unknown[]) => unknown)(file, ...rest);
  }
  return {
    ...actual,
    execFile,
    execFileSync: execFileSync as typeof actual.execFileSync,
  };
});

const quotaWarning =
  'antigravity quota: Google AI plans cap usage in rolling 5-hour and weekly windows that parallel lanes share — a lane that hits a cap waits until it resets; check /usage in agy before a long run';
const unreadableVersion =
  "antigravity: could not read the agy version — yaawn's experimental Antigravity support is tested with agy 1.5.19+";

afterEach(() => {
  agyOutputs.clear();
  probeOptions.length = 0;
  closedStdins.length = 0;
});

describe('antigravityWarnings', () => {
  it('warns about the shared Google AI plan quota on every launch', async () => {
    agyOutputs.set('--version', 'agy 1.5.19\n');

    expect(await antigravityWarnings()).toEqual([quotaWarning]);
  });

  it('recommends the pinned agy version when an older one is installed', async () => {
    agyOutputs.set('--version', 'agy 1.5.10\n');

    expect(await antigravityWarnings()).toEqual([
      quotaWarning,
      "antigravity: agy 1.5.19+ recommended for yaawn's experimental Antigravity support (found 1.5.10)",
    ]);
  });

  it('does not warn about a version above the pin', async () => {
    agyOutputs.set('--version', 'agy 1.6.0\n');

    expect(await antigravityWarnings()).toEqual([quotaWarning]);
  });

  it('reads the version from agy --help when agy has no --version flag', async () => {
    agyOutputs.set('--help', 'Antigravity CLI v1.4.2\nUsage: agy [options]\n');

    expect(await antigravityWarnings()).toContain(
      "antigravity: agy 1.5.19+ recommended for yaawn's experimental Antigravity support (found 1.4.2)",
    );
  });

  it('warns that the version is unreadable when neither flag prints one', async () => {
    agyOutputs.set('--help', 'Usage: agy [options]\n');

    expect(await antigravityWarnings()).toEqual([quotaWarning, unreadableVersion]);
  });

  it('reads no version past the first 1024 characters of the output', async () => {
    agyOutputs.set('--version', `${'x'.repeat(1024)} 1.5.10`);

    expect(await antigravityWarnings()).toEqual([quotaWarning, unreadableVersion]);
  });

  it('kills a version probe that outlasts its timeout with SIGKILL', async () => {
    agyOutputs.set('--help', 'Usage: agy [options]\n');

    await antigravityWarnings();

    expect(probeOptions).toEqual([
      expect.objectContaining({ killSignal: 'SIGKILL' }),
      expect.objectContaining({ killSignal: 'SIGKILL' }),
    ]);
  });

  it('closes the stdin of every version probe', async () => {
    agyOutputs.set('--help', 'Usage: agy [options]\n');

    await antigravityWarnings();

    expect(closedStdins).toEqual([true, true]);
  });
});

describe('antigravityEffortWarnings', () => {
  afterEach(() => {
    settings.text = null;
  });

  it("warns that a model slug's own effort wins over a differing saved stage effort", () => {
    settings.text = JSON.stringify({ effort: { review: { default: 'low' } } });

    expect(antigravityEffortWarnings(['review'])).toEqual([
      'antigravity review stage: model gemini-4-neon-high names its own effort high, which wins over the effort low set for it — pick a slug ending in -low to run at low',
    ]);
  });

  it("warns about the stage's differing effort, ignoring a leftover per-model effort for its model", () => {
    settings.text = JSON.stringify({
      models: { fix: 'gemini-3.8-flash-medium' },
      effort: { fix: { default: 'max', models: { 'gemini-3.8-flash-medium': 'medium' } } },
    });

    expect(antigravityEffortWarnings(['fix'])).toEqual([
      'antigravity fix stage: model gemini-3.8-flash-medium names its own effort medium, which wins over the effort max set for it — pick a slug ending in -max to run at max',
    ]);
  });

  it("stays silent when the saved effort matches the slug's", () => {
    settings.text = JSON.stringify({ effort: { review: { default: 'high' } } });

    expect(antigravityEffortWarnings(['review'])).toEqual([]);
  });

  it('stays silent without a saved effort, even when the default effort differs', () => {
    settings.text = JSON.stringify({ models: { summarize: 'gemini-4-neon-high' } });

    expect(antigravityEffortWarnings(['summarize'])).toEqual([]);
  });

  it('stays silent for a slug that names no effort, which gets --effort', () => {
    settings.text = JSON.stringify({
      models: { review: 'gemini-pro-orchestrator' },
      effort: { review: { default: 'low' } },
    });

    expect(antigravityEffortWarnings(['review'])).toEqual([]);
  });

  it('names only the given stages', () => {
    settings.text = JSON.stringify({
      effort: { implement: { default: 'low' }, review: { default: 'low' } },
    });

    expect(antigravityEffortWarnings(['implement'])).toEqual([
      'antigravity implement stage: model gemini-4-neon-high names its own effort high, which wins over the effort low set for it — pick a slug ending in -low to run at low',
    ]);
  });

  it.each([
    ['a model agy could read as a flag', { models: { review: '--x-low' }, effort: { review: { default: 'high' } } }],
    ['an effort that is not a plain word', { effort: { review: { default: 'low\u001b[2J' } } }],
  ])('never echoes %s, leaving it to fail at session start', (_case, saved) => {
    settings.text = JSON.stringify(saved);

    expect(antigravityEffortWarnings(['review'])).toEqual([]);
  });

  it('never throws on unparsable settings', () => {
    settings.text = '{ not json';

    expect(antigravityEffortWarnings(['review'])).toEqual([]);
  });
});
