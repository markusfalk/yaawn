import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  type CommandProbe,
  detectKeepAwakeTool,
  keepAwakeToolFailure,
  keepAwakeWhileRunning,
  noKeepAwakeToolMessage,
  printWalkAwayBanner,
} from './keep-awake.js';

const { spawnMock, spawnSyncMock, osRelease, macosRelease } = vi.hoisted(() => {
  const macosRelease = '24.1.0';
  return {
    spawnMock: vi.fn(),
    spawnSyncMock: vi.fn(),
    osRelease: vi.fn(() => macosRelease),
    macosRelease,
  };
});
const wsl2Release = '5.15.153.1-microsoft-standard-WSL2';

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
  spawnSync: spawnSyncMock,
}));

// The kernel release the real isWsl reads, pinned to macOS's, so the suite
// behaves the same even inside WSL2 and never starts a real pwsh.exe; WSL
// cases pass inWsl explicitly or report a WSL2 release.
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  release: osRelease,
}));

const INHIBITOR_PID = 4242;

const only =
  (installed: string): CommandProbe =>
  (command) =>
    command === installed;
const everything: CommandProbe = () => true;
const nothing: CommandProbe = () => false;

function recordingProbe(installed: readonly string[]): {
  probe: CommandProbe;
  probed: string[];
} {
  const probed: string[] = [];
  const probe: CommandProbe = (command) => {
    probed.push(command);
    return installed.includes(command);
  };
  return { probe, probed };
}

type FakePipe = EventEmitter & {
  resume: ReturnType<typeof vi.fn>;
  unref: ReturnType<typeof vi.fn>;
};

type FakeChild = ChildProcess & {
  unref: ReturnType<typeof vi.fn>;
  kill: ReturnType<typeof vi.fn>;
  stdin: { end: ReturnType<typeof vi.fn>; unref: ReturnType<typeof vi.fn> };
  stdout: FakePipe;
  stderr: FakePipe;
};

// Every child a test started; afterEach ends them, so no held or pending
// Windows wake holder carries over into the next test.
const started: FakeChild[] = [];

function fakePipe(): FakePipe {
  return Object.assign(new EventEmitter(), {
    resume: vi.fn(),
    unref: vi.fn(),
  });
}

function fakeChild(): FakeChild {
  const child = Object.assign(new EventEmitter(), {
    pid: INHIBITOR_PID,
    unref: vi.fn(),
    kill: vi.fn(),
    stdin: { end: vi.fn(), unref: vi.fn() },
    stdout: fakePipe(),
    stderr: fakePipe(),
  }) as unknown as FakeChild;
  started.push(child);
  return child;
}

function spawnEmitting(event: 'spawn' | 'error', error?: Error): FakeChild {
  const child = fakeChild();
  spawnMock.mockImplementation(() => {
    queueMicrotask(() => child.emit(event, error));
    return child;
  });
  return child;
}

// How a fake Windows wake holder behaves once spawned.
type HolderBehavior = (holder: FakeChild) => void;

const holds: HolderBehavior = (holder) => {
  holder.emit('spawn');
  holder.stdout.emit('data', Buffer.from('yaawn-wake-held\r\n'));
};

const exitsWith =
  (code: number, stderr: string): HolderBehavior =>
  (holder) => {
    holder.emit('spawn');
    holder.stderr.emit('data', Buffer.from(stderr));
    holder.emit('close', code, null);
  };

const failsToSpawn =
  (error: Error): HolderBehavior =>
  (holder) =>
    holder.emit('error', error);

const staysSilent: HolderBehavior = (holder) => holder.emit('spawn');

// Spawns one fake holder per call, behaving as given for its command.
function spawnHolders(
  behaviors: Record<string, HolderBehavior>,
): FakeChild[] {
  const holders: FakeChild[] = [];
  spawnMock.mockImplementation((command: string) => {
    const holder = fakeChild();
    holders.push(holder);
    queueMicrotask(() => behaviors[command]?.(holder));
    return holder;
  });
  return holders;
}

const bothHold = { 'pwsh.exe': holds, 'powershell.exe': holds };

function encodedHolderScript(): string {
  const args = spawnMock.mock.calls[0][1] as string[];
  return Buffer.from(args.at(-1) ?? '', 'base64').toString('utf16le');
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

function bannerOutput(inWsl?: boolean): string {
  vi.stubEnv('NO_COLOR', '1');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  printWalkAwayBanner([], inWsl);
  return log.mock.calls.map((call) => String(call[0])).join('\n');
}

afterEach(() => {
  started.splice(0).forEach((child) => {
    child.emit('close', 0, null);
    child.emit('exit', 0, null);
  });
  vi.useRealTimers();
  spawnMock.mockReset();
  spawnSyncMock.mockReset();
  osRelease.mockReset();
  osRelease.mockReturnValue(macosRelease);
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

  it('probes caffeinate then systemd-inhibit outside WSL2, never pwsh.exe', () => {
    const { probe, probed } = recordingProbe([]);

    detectKeepAwakeTool(probe, false);

    expect(probed).toEqual(['caffeinate', 'systemd-inhibit']);
  });

  it('asks isWsl whether the run is inside WSL2 by default', () => {
    osRelease.mockReturnValue(wsl2Release);
    spawnSyncMock.mockReturnValue({ status: 0 });

    const tool = detectKeepAwakeTool();

    expect(tool?.command).toBe('pwsh.exe');
  });
});

describe('detectKeepAwakeTool in WSL2', () => {
  it('prefers pwsh.exe when both PowerShells are installed', () => {
    const tool = detectKeepAwakeTool(everything, true);

    expect(tool?.command).toBe('pwsh.exe');
  });

  it('falls back to powershell.exe without pwsh.exe', () => {
    const tool = detectKeepAwakeTool(only('powershell.exe'), true);

    expect(tool?.command).toBe('powershell.exe');
  });

  it('never probes caffeinate or systemd-inhibit, even when installed', () => {
    const { probe, probed } = recordingProbe([
      'caffeinate',
      'systemd-inhibit',
    ]);

    const tool = detectKeepAwakeTool(probe, true);

    expect(tool).toBeUndefined();
    expect(probed).toEqual(['pwsh.exe', 'powershell.exe']);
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

describe('keepAwakeWhileRunning in WSL2', () => {
  it('spawns a pwsh.exe wake holder with an encoded script and piped stdio', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();

    await keepAwakeWhileRunning(everything, true);

    expect(spawnMock).toHaveBeenCalledWith(
      'pwsh.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/),
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
  });

  it('spawns powershell.exe when only it is installed', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();

    await keepAwakeWhileRunning(only('powershell.exe'), true);

    expect(spawnMock).toHaveBeenCalledWith(
      'powershell.exe',
      expect.any(Array),
      expect.any(Object),
    );
  });

  it('encodes a script that asks Windows to stay awake until stdin closes', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();
    await keepAwakeWhileRunning(everything, true);

    const script = encodedHolderScript();

    expect(script).toContain('SetThreadExecutionState');
    expect(script).toContain('2147483649');
    expect(script).toContain('[Console]::In.ReadToEnd()');
  });

  it('encodes a script that exits 1 when Windows refuses the wake request', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();
    await keepAwakeWhileRunning(everything, true);

    const script = encodedHolderScript();

    expect(script).toContain('-eq 0) { throw');
    expect(script).toContain('exit 1');
  });

  it('encodes a script that confirms the held request on stdout', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();
    await keepAwakeWhileRunning(everything, true);

    const script = encodedHolderScript();

    expect(script).toContain("[Console]::Out.WriteLine('yaawn-wake-held')");
  });

  it('waits for the confirmation before it resolves', async () => {
    vi.useFakeTimers();
    spawnHolders({ 'pwsh.exe': staysSilent });
    captureExitHandlers();
    const settled = vi.fn();

    keepAwakeWhileRunning(only('pwsh.exe'), true).then(settled, settled);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(settled).not.toHaveBeenCalled();
  });

  it('unrefs the holder so the run can exit', async () => {
    const holders = spawnHolders(bothHold);
    captureExitHandlers();

    await keepAwakeWhileRunning(everything, true);

    expect(holders[0].unref).toHaveBeenCalled();
  });

  it.each(['stdin', 'stdout', 'stderr'] as const)(
    "unrefs the holder's %s so the run can exit",
    async (pipe) => {
      const holders = spawnHolders(bothHold);
      captureExitHandlers();

      await keepAwakeWhileRunning(everything, true);

      expect(holders[0][pipe].unref).toHaveBeenCalled();
    },
  );

  it('registers one exit handler', async () => {
    spawnHolders(bothHold);
    const handlers = captureExitHandlers();

    await keepAwakeWhileRunning(everything, true);

    expect(handlers).toHaveLength(1);
  });

  it("ends the holder's stdin and kills it on exit", async () => {
    const holders = spawnHolders(bothHold);
    const handlers = captureExitHandlers();
    await keepAwakeWhileRunning(everything, true);

    handlers.forEach((handler) => handler());

    expect(holders[0].stdin.end).toHaveBeenCalled();
    expect(holders[0].kill).toHaveBeenCalled();
  });

  it('reuses the holder the pre-flight check acquired', async () => {
    spawnHolders(bothHold);
    captureExitHandlers();
    await keepAwakeToolFailure(everything, true);

    await keepAwakeWhileRunning(everything, true);

    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it('acquires a new holder once the held one exits', async () => {
    const holders = spawnHolders(bothHold);
    captureExitHandlers();
    await keepAwakeToolFailure(everything, true);
    holders[0].emit('exit', 1, null);

    await keepAwakeWhileRunning(everything, true);

    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it('rejects with the cause when no PowerShell holds the request', async () => {
    spawnHolders({ 'pwsh.exe': exitsWith(1, 'Add-Type failed') });
    captureExitHandlers();

    const running = keepAwakeWhileRunning(only('pwsh.exe'), true);

    await expect(running).rejects.toThrow(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (exited with code 1: Add-Type failed)',
    );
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

  it('rejects in WSL2 with the message naming both PowerShells', async () => {
    const running = keepAwakeWhileRunning(nothing, true);

    await expect(running).rejects.toThrow(wslRefusal);
  });
});

const todaysRefusal =
  'no keep-awake tool found: overnight runs need caffeinate or systemd-inhibit to keep the computer awake';
const wslRefusal =
  'no keep-awake tool found: overnight runs in WSL2 need pwsh.exe or powershell.exe from Windows on the PATH (WSL interop) to keep Windows awake';

describe('keepAwakeToolFailure', () => {
  it('names caffeinate and systemd-inhibit outside WSL2 when neither is installed', async () => {
    expect(await keepAwakeToolFailure(nothing, false)).toBe(todaysRefusal);
  });

  it('names pwsh.exe and powershell.exe in WSL2 when neither is found', async () => {
    expect(await keepAwakeToolFailure(nothing, true)).toBe(wslRefusal);
  });

  it('refuses in WSL2 even when caffeinate and systemd-inhibit are installed', async () => {
    const { probe } = recordingProbe(['caffeinate', 'systemd-inhibit']);

    expect(await keepAwakeToolFailure(probe, true)).toBe(wslRefusal);
  });

  it.each([
    ['outside WSL2', 'systemd-inhibit', false],
    ['in WSL2', 'powershell.exe', true],
  ])('passes %s when %s is installed', async (_platform, installed, inWsl) => {
    spawnHolders(bothHold);
    captureExitHandlers();

    expect(await keepAwakeToolFailure(only(installed), inWsl)).toBeNull();
  });

  it('never starts a process outside WSL2', async () => {
    await keepAwakeToolFailure(everything, false);

    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('asks isWsl whether the run is inside WSL2 by default', async () => {
    osRelease.mockReturnValue(wsl2Release);
    spawnSyncMock.mockReturnValue({ status: 1 });

    expect(await keepAwakeToolFailure()).toBe(wslRefusal);
  });
});

describe('keepAwakeToolFailure when Windows cannot be kept awake', () => {
  it('names the PowerShell and its error when it exits before confirming', async () => {
    spawnHolders({
      'pwsh.exe': exitsWith(1, 'SetThreadExecutionState refused the wake request\r\n'),
    });
    captureExitHandlers();

    const failure = await keepAwakeToolFailure(only('pwsh.exe'), true);

    expect(failure).toBe(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (exited with code 1: SetThreadExecutionState refused the wake request)',
    );
  });

  it('names the spawn error when WSL interop cannot start the PowerShell', async () => {
    spawnHolders({
      'pwsh.exe': failsToSpawn(new Error('spawn pwsh.exe ENOEXEC')),
    });
    captureExitHandlers();

    const failure = await keepAwakeToolFailure(only('pwsh.exe'), true);

    expect(failure).toBe(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (spawn pwsh.exe ENOEXEC)',
    );
  });

  it('passes with powershell.exe when pwsh.exe fails', async () => {
    spawnHolders({ 'pwsh.exe': exitsWith(1, 'boom'), 'powershell.exe': holds });
    captureExitHandlers();

    const failure = await keepAwakeToolFailure(everything, true);

    expect(failure).toBeNull();
  });

  it('names every PowerShell it tried when none holds the request', async () => {
    spawnHolders({
      'pwsh.exe': exitsWith(1, 'boom'),
      'powershell.exe': failsToSpawn(new Error('spawn powershell.exe EACCES')),
    });
    captureExitHandlers();

    const failure = await keepAwakeToolFailure(everything, true);

    expect(failure).toBe(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (exited with code 1: boom); powershell.exe could not keep Windows awake (spawn powershell.exe EACCES)',
    );
  });

  it('kills a holder that exits before confirming', async () => {
    const holders = spawnHolders({ 'pwsh.exe': exitsWith(1, 'boom') });
    captureExitHandlers();

    await keepAwakeToolFailure(only('pwsh.exe'), true);

    expect(holders[0].kill).toHaveBeenCalled();
  });

  it('refuses after 30 seconds without a confirmation', async () => {
    vi.useFakeTimers();
    spawnHolders({ 'pwsh.exe': staysSilent });
    captureExitHandlers();

    const failure = keepAwakeToolFailure(only('pwsh.exe'), true);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await failure).toBe(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (no wake confirmation within 30 s)',
    );
  });

  it('kills a holder that stays silent past the timeout', async () => {
    vi.useFakeTimers();
    const holders = spawnHolders({ 'pwsh.exe': staysSilent });
    captureExitHandlers();

    const failure = keepAwakeToolFailure(only('pwsh.exe'), true);
    await vi.advanceTimersByTimeAsync(30_000);
    await failure;

    expect(holders[0].kill).toHaveBeenCalled();
  });

  it('keeps the refusal to one line without control characters', async () => {
    spawnHolders({
      'pwsh.exe': exitsWith(1, 'first\r\n\x1b[31msecond\x1b[0m\r\n'),
    });
    captureExitHandlers();

    const failure = await keepAwakeToolFailure(only('pwsh.exe'), true);

    expect(failure).toBe(
      'keep-awake check failed: pwsh.exe could not keep Windows awake (exited with code 1: first [31msecond [0m)',
    );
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

  it('says to keep the lid open in WSL2', () => {
    const output = bannerOutput(true);

    expect(output).toContain('Plug it in - keep the lid open.');
    expect(output).not.toContain('you can close the lid');
  });

  it('asks isWsl whether the run is inside WSL2 by default', () => {
    osRelease.mockReturnValue(wsl2Release);

    const output = bannerOutput();

    expect(output).toContain('Plug it in - keep the lid open.');
  });

  it.each([
    ['outside WSL2', false],
    ['in WSL2', true],
  ])('keeps every banner line as wide as its border %s', (_platform, inWsl) => {
    const lines = bannerOutput(inWsl)
      .split('\n')
      .filter((line) => line.trim() !== '');
    const borderWidth = lines[0].length;

    expect(lines.map((line) => line.length)).toEqual(
      lines.map(() => borderWidth),
    );
  });
});
