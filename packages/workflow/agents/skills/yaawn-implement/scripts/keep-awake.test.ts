import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  type CommandProbe,
  detectKeepAwakeTool,
  keepAwakeWhileRunning,
  noKeepAwakeToolMessage,
  printWalkAwayBanner,
} from './keep-awake.js';

const { spawnMock, spawnSyncMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  spawnSyncMock: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
  spawnSync: spawnSyncMock,
}));

const INHIBITOR_PID = 4242;

const only =
  (installed: string): CommandProbe =>
  (command) =>
    command === installed;
const everything: CommandProbe = () => true;
const nothing: CommandProbe = () => false;

type FakeChild = ChildProcess & {
  unref: ReturnType<typeof vi.fn>;
  kill: ReturnType<typeof vi.fn>;
};

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), {
    pid: INHIBITOR_PID,
    unref: vi.fn(),
    kill: vi.fn(),
  }) as unknown as FakeChild;
}

function spawnEmitting(event: 'spawn' | 'error', error?: Error): FakeChild {
  const child = fakeChild();
  spawnMock.mockImplementation(() => {
    queueMicrotask(() => child.emit(event, error));
    return child;
  });
  return child;
}

function errorWithCode(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

type ExitHandler = () => void;

function captureExitHandlers(): ExitHandler[] {
  const handlers: ExitHandler[] = [];
  vi.spyOn(process, 'once').mockImplementation(((
    event: string,
    handler: ExitHandler,
  ) => {
    if (event === 'exit') handlers.push(handler);
    return process;
  }) as typeof process.once);
  return handlers;
}

function bannerOutput(): string {
  vi.stubEnv('NO_COLOR', '1');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  printWalkAwayBanner();
  return log.mock.calls.map((call) => String(call[0])).join('\n');
}

afterEach(() => {
  spawnMock.mockReset();
  spawnSyncMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('detectKeepAwakeTool', () => {
  it('prefers caffeinate when both tools are installed', () => {
    const tool = detectKeepAwakeTool(everything);

    expect(tool?.command).toBe('caffeinate');
  });

  it('falls back to systemd-inhibit without caffeinate', () => {
    const tool = detectKeepAwakeTool(only('systemd-inhibit'));

    expect(tool?.command).toBe('systemd-inhibit');
  });

  it('finds no tool when neither is installed', () => {
    const tool = detectKeepAwakeTool(nothing);

    expect(tool).toBeUndefined();
  });

  it('probes with which by default', () => {
    spawnSyncMock.mockReturnValue({ status: 0 });

    detectKeepAwakeTool();

    expect(spawnSyncMock).toHaveBeenCalledWith('which', ['caffeinate'], {
      stdio: 'ignore',
    });
  });

  it('treats a failing which as not installed', () => {
    spawnSyncMock.mockReturnValue({ status: 1 });

    const tool = detectKeepAwakeTool();

    expect(tool).toBeUndefined();
  });
});

describe('keepAwakeWhileRunning with caffeinate', () => {
  it('spawns caffeinate watching this process', async () => {
    spawnEmitting('spawn');

    await keepAwakeWhileRunning(only('caffeinate'));

    expect(spawnMock).toHaveBeenCalledWith(
      'caffeinate',
      ['-ims', '-w', String(process.pid)],
      { stdio: 'ignore' },
    );
  });

  it('unrefs caffeinate so the run can exit', async () => {
    const child = spawnEmitting('spawn');

    await keepAwakeWhileRunning(only('caffeinate'));

    expect(child.unref).toHaveBeenCalled();
  });

  it('registers no exit handler', async () => {
    spawnEmitting('spawn');
    const handlers = captureExitHandlers();

    await keepAwakeWhileRunning(only('caffeinate'));

    expect(handlers).toHaveLength(0);
  });
});

describe('keepAwakeWhileRunning with systemd-inhibit', () => {
  it('spawns a detached systemd-inhibit blocking sleep and idle', async () => {
    spawnEmitting('spawn');
    captureExitHandlers();

    await keepAwakeWhileRunning(only('systemd-inhibit'));

    expect(spawnMock).toHaveBeenCalledWith(
      'systemd-inhibit',
      [
        '--what=sleep:idle',
        '--who=yaawn',
        '--why=yaawn overnight run in progress',
        'sleep',
        'infinity',
      ],
      { stdio: 'ignore', detached: true },
    );
  });

  it('unrefs the inhibitor so the run can exit', async () => {
    const child = spawnEmitting('spawn');
    captureExitHandlers();

    await keepAwakeWhileRunning(only('systemd-inhibit'));

    expect(child.unref).toHaveBeenCalled();
  });

  it('registers one exit handler', async () => {
    spawnEmitting('spawn');
    const handlers = captureExitHandlers();

    await keepAwakeWhileRunning(only('systemd-inhibit'));

    expect(handlers).toHaveLength(1);
  });

  it("kills the inhibitor's process group on exit", async () => {
    spawnEmitting('spawn');
    const handlers = captureExitHandlers();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    await keepAwakeWhileRunning(only('systemd-inhibit'));

    handlers.forEach((handler) => handler());

    expect(kill).toHaveBeenCalledWith(-INHIBITOR_PID, 'SIGTERM');
  });

  it('kills the inhibitor itself when its group is gone', async () => {
    const child = spawnEmitting('spawn');
    const handlers = captureExitHandlers();
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw errorWithCode('ESRCH');
    });
    await keepAwakeWhileRunning(only('systemd-inhibit'));

    handlers.forEach((handler) => handler());

    expect(child.kill).toHaveBeenCalled();
  });
});

describe('keepAwakeWhileRunning refusals', () => {
  it('rejects when no keep-awake tool is installed', async () => {
    const running = keepAwakeWhileRunning(nothing);

    await expect(running).rejects.toThrow(noKeepAwakeToolMessage);
  });

  it('never spawns when no keep-awake tool is installed', async () => {
    await keepAwakeWhileRunning(nothing).catch(() => {});

    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('rejects when the tool fails to spawn', async () => {
    const error = errorWithCode('EACCES');
    spawnEmitting('error', error);

    const running = keepAwakeWhileRunning(only('caffeinate'));

    await expect(running).rejects.toBe(error);
  });
});

describe('printWalkAwayBanner', () => {
  it('says the computer stays awake until the run ends', () => {
    const output = bannerOutput();

    expect(output).toContain('This computer stays awake until the run ends.');
  });

  it('says to plug in and close the lid', () => {
    const output = bannerOutput();

    expect(output).toContain('Plug it in - you can close the lid.');
  });
});
