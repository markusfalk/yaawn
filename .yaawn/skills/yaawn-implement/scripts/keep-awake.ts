import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import type { Socket } from 'node:net';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { isWsl } from '../../../lib/yaawn-platform.js';

// Shared by the overnight scripts of yaawn-implement.

export interface KeepAwakeCommand {
  command: string;
}

export interface KeepAwakeTool extends KeepAwakeCommand {
  start: () => ChildProcess;
}

export type CommandProbe = (command: string) => boolean;

export const noKeepAwakeToolMessage =
  'no keep-awake tool found: overnight runs need caffeinate or systemd-inhibit to keep the computer awake';

const noWslKeepAwakeToolMessage =
  'no keep-awake tool found: overnight runs in WSL2 need pwsh.exe or powershell.exe from Windows on the PATH (WSL interop) to keep Windows awake';

function spawnCaffeinate(): ChildProcess {
  const caffeinate = spawn(
    'caffeinate',
    ['-ims', '-w', String(process.pid)],
    { stdio: 'ignore' },
  );
  // caffeinate -w waits for this process to exit; a ref'd handle would make
  // this process wait for caffeinate in turn, so the run would never exit.
  caffeinate.unref();
  return caffeinate;
}

function releaseInhibitorOnExit(inhibitor: ChildProcess): void {
  process.once('exit', () => {
    if (inhibitor.pid === undefined) return;
    try {
      // Detached, so the inhibitor leads its own process group; killing the
      // group also ends its `sleep infinity` child.
      process.kill(-inhibitor.pid, 'SIGTERM');
    } catch {
      // The group is already gone (ESRCH) or not signalable; try the child.
      inhibitor.kill();
    }
  });
}

function spawnSystemdInhibit(): ChildProcess {
  const inhibitor = spawn(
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
  // Unlike caffeinate -w, the inhibitor does not watch this process, so the
  // exit handler ends it; unref keeps it from holding the run open.
  inhibitor.unref();
  releaseInhibitorOnExit(inhibitor);
  return inhibitor;
}

// Asks Windows to keep the system awake (ES_CONTINUOUS | ES_SYSTEM_REQUIRED,
// written unsigned because Windows PowerShell 5.1 parses 0x80000001 as a
// negative Int32), confirms the request on stdout, and holds it until stdin
// closes. Any failure, a refused request included, exits 1 with the cause on
// stderr. Windows drops the request when the holder exits, so its power
// settings never change.
const wakeHeldMarker = 'yaawn-wake-held';
const windowsWakeHolderScript = [
  "$ErrorActionPreference = 'Stop'",
  'try {',
  "  $kernel32 = Add-Type -Name 'YaawnWakeHolder' -Namespace 'Yaawn' -PassThru -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);'",
  "  if ($kernel32::SetThreadExecutionState([uint32]2147483649) -eq 0) { throw 'SetThreadExecutionState refused the wake request' }",
  '} catch {',
  '  [Console]::Error.WriteLine($_.Exception.Message)',
  '  exit 1',
  '}',
  `[Console]::Out.WriteLine('${wakeHeldMarker}')`,
  '[Console]::Out.Flush()',
  '[void][Console]::In.ReadToEnd()',
].join('\n');

// PowerShell and Add-Type can take a while on a cold start.
const wakeConfirmationTimeoutMs = 30_000;
// Bounds what the holder's output can make this process keep.
const capturedOutputMaxLength = 1024;
const causeMaxLength = 200;

function releaseWindowsWakeHolderOnExit(holder: ChildProcess): void {
  process.once('exit', () => {
    holder.stdin?.end();
    holder.kill();
  });
}

function spawnWindowsWakeHolder(command: string): ChildProcess {
  // A constant script, encoded so WSL interop's argument conversion never has
  // to quote it; no user input reaches it.
  const encodedScript = Buffer.from(
    windowsWakeHolderScript,
    'utf16le',
  ).toString('base64');
  const holder = spawn(
    command,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      encodedScript,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  releaseWindowsWakeHolderOnExit(holder);
  return holder;
}

// One line of the holder's stderr, without control characters, short enough
// for a refusal.
function shortCause(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, causeMaxLength);
}

function exitCause(
  code: number | null,
  signal: NodeJS.Signals | null,
  stderr: string,
): string {
  const status =
    code === null ? `ended by ${signal}` : `exited with code ${code}`;
  const detail = shortCause(stderr);
  return detail === '' ? status : `${status}: ${detail}`;
}

// Resolves once the holder prints its marker; rejects with the cause when it
// fails to start, exits first, or stays silent past the timeout. Its handles
// stay ref'd meanwhile, so this process waits for the answer.
function wakeConfirmation(holder: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const onStdout = (chunk: Buffer | string): void => {
      stdout = (stdout + String(chunk)).slice(-capturedOutputMaxLength);
      if (stdout.includes(wakeHeldMarker)) settle(null);
    };
    const onStderr = (chunk: Buffer | string): void => {
      stderr = (stderr + String(chunk)).slice(0, capturedOutputMaxLength);
    };
    const onError = (error: Error): void => settle(error.message);
    const onClose = (
      code: number | null,
      signal: NodeJS.Signals | null,
    ): void => settle(exitCause(code, signal, stderr));
    const timer = setTimeout(
      () =>
        settle(
          `no wake confirmation within ${wakeConfirmationTimeoutMs / 1000} s`,
        ),
      wakeConfirmationTimeoutMs,
    );
    // The error listener stays: a later holder error must not crash the run.
    function settle(cause: string | null): void {
      clearTimeout(timer);
      holder.stdout?.off('data', onStdout);
      holder.stderr?.off('data', onStderr);
      holder.off('close', onClose);
      if (cause === null) resolve();
      else reject(new Error(cause));
    }
    holder.stdout?.on('data', onStdout);
    holder.stderr?.on('data', onStderr);
    holder.on('error', onError).on('close', onClose);
  });
}

// stdin stays open for the run: it closes whenever this process ends, even on
// SIGKILL, and the holder exits on that EOF. Further output is discarded, and
// unref keeps every handle from holding the run open.
function keepHolderForRun(holder: ChildProcess): void {
  holder.stdout?.resume();
  holder.stderr?.resume();
  holder.unref();
  [holder.stdin, holder.stdout, holder.stderr].forEach((pipe) =>
    (pipe as Socket | null)?.unref(),
  );
}

async function holdWindowsAwake(command: string): Promise<ChildProcess> {
  const holder = spawnWindowsWakeHolder(command);
  try {
    await wakeConfirmation(holder);
  } catch (error) {
    // Never leave a holder running that did not confirm the request.
    holder.kill();
    throw new Error(
      `${command} could not keep Windows awake (${errorMessage(error)})`,
    );
  }
  keepHolderForRun(holder);
  return holder;
}

// Tries each PowerShell in order; the first that holds the request wins.
async function firstWindowsWakeHolder(
  commands: readonly string[],
): Promise<ChildProcess> {
  const causes: string[] = [];
  for (const command of commands) {
    try {
      return await holdWindowsAwake(command);
    } catch (error) {
      causes.push(errorMessage(error));
    }
  }
  throw new Error(`keep-awake check failed: ${causes.join('; ')}`);
}

// The verified holder, kept for the run: the pre-flight acquires it, and the
// launch in the same process reuses it instead of starting a second one. A
// failed acquisition or an exited holder is forgotten, so the next call
// acquires again.
let windowsWakeHolder: Promise<ChildProcess> | undefined;

function heldWindowsWake(commands: readonly string[]): Promise<ChildProcess> {
  if (windowsWakeHolder !== undefined) return windowsWakeHolder;
  const acquiring = firstWindowsWakeHolder(commands);
  const forget = (): void => {
    if (windowsWakeHolder === acquiring) windowsWakeHolder = undefined;
  };
  windowsWakeHolder = acquiring;
  acquiring.then((holder) => holder.once('exit', forget), forget);
  return acquiring;
}

// Probed in this order; the first one installed keeps the computer awake.
const keepAwakeTools: readonly KeepAwakeTool[] = [
  { command: 'caffeinate', start: spawnCaffeinate },
  { command: 'systemd-inhibit', start: spawnSystemdInhibit },
];

// Inside WSL2, systemd-inhibit only keeps the Linux VM awake, so the run asks
// Windows itself through PowerShell over WSL interop instead.
const wslKeepAwakeCommands: readonly string[] = ['pwsh.exe', 'powershell.exe'];

function isInstalled(command: string): boolean {
  return spawnSync('which', [command], { stdio: 'ignore' }).status === 0;
}

function findKeepAwakeTool(
  isAvailable: CommandProbe,
): KeepAwakeTool | undefined {
  return keepAwakeTools.find(({ command }) => isAvailable(command));
}

// In WSL2 this only names the PowerShell; the holder starts through the
// confirmed path alone.
export function detectKeepAwakeTool(
  isAvailable: CommandProbe = isInstalled,
  inWsl: boolean = isWsl(),
): KeepAwakeCommand | undefined {
  if (!inWsl) return findKeepAwakeTool(isAvailable);
  const command = wslKeepAwakeCommands.find((name) => isAvailable(name));
  return command === undefined ? undefined : { command };
}

// In WSL2 a PowerShell on the PATH is not enough: one of them must confirm
// that Windows holds the wake request. Null once a holder does.
async function windowsWakeFailure(
  isAvailable: CommandProbe,
): Promise<string | null> {
  const installed = wslKeepAwakeCommands.filter((command) =>
    isAvailable(command),
  );
  if (installed.length === 0) return noWslKeepAwakeToolMessage;
  try {
    await heldWindowsWake(installed);
    return null;
  } catch (error) {
    return errorMessage(error);
  }
}

// The pre-flight refusal: null when a keep-awake tool is installed — in WSL2,
// when a holder keeps Windows awake, and it stays held for the run.
export async function keepAwakeToolFailure(
  isAvailable: CommandProbe = isInstalled,
  inWsl: boolean = isWsl(),
): Promise<string | null> {
  if (inWsl) return windowsWakeFailure(isAvailable);
  return detectKeepAwakeTool(isAvailable, inWsl) === undefined
    ? noKeepAwakeToolMessage
    : null;
}

async function keepWindowsAwake(isAvailable: CommandProbe): Promise<void> {
  const failure = await windowsWakeFailure(isAvailable);
  if (failure !== null) throw new Error(failure);
}

export function keepAwakeWhileRunning(
  isAvailable: CommandProbe = isInstalled,
  inWsl: boolean = isWsl(),
): Promise<void> {
  if (inWsl) return keepWindowsAwake(isAvailable);
  const tool = findKeepAwakeTool(isAvailable);
  if (tool === undefined) {
    return Promise.reject(new Error(noKeepAwakeToolMessage));
  }
  return new Promise((resolve, reject) => {
    tool
      .start()
      .once('spawn', () => resolve())
      .once('error', reject);
  });
}

function shouldUseColor(): boolean {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  if (NO_COLOR) return false;
  if (FORCE_COLOR && FORCE_COLOR !== '0') return true;
  return Boolean(process.stdout.isTTY) && TERM !== 'dumb';
}

const headerWidth = 39;
const lidLineWidth = 47;

// Names every stage agent when they fit the header, else the first one (the
// implement stage's); no agents (verification) keep the overnight label.
function bannerHeader(agents: readonly string[]): string {
  const working = (names: string): string => `${names} is working ...`;
  if (agents.length === 0) return 'overnight — staying awake';
  const all = working(agents.join(', '));
  return all.length <= headerWidth ? all : working(agents[0]);
}

// Closing the lid still sleeps Windows, whatever the WSL2 holder asks for.
function lidLine(inWsl: boolean): string {
  return inWsl
    ? 'Plug it in - keep the lid open.'
    : 'Plug it in - you can close the lid.';
}

export function printWalkAwayBanner(
  agents: readonly string[] = [],
  inWsl: boolean = isWsl(),
): void {
  const useColor = shouldUseColor();
  const ansi = (code: string): string => (useColor ? `\x1b[${code}m` : '');
  const red = ansi('31');
  const yellow = ansi('33');
  const green = ansi('32');
  const dim = ansi('2');
  const reset = ansi('0');
  // Every banner line is 60 chars: "  │" + 56 interior chars + "│". The
  // header's 39-char text field names the running agents; the lid line's
  // 47-char text field follows a 9-char indent.
  const header = bannerHeader(agents);
  const headerPadding = ' '.repeat(headerWidth - header.length);
  const lid = lidLine(inWsl);
  const lidPadding = ' '.repeat(lidLineWidth - lid.length);
  console.log(String.raw`
  ╭────────────────────────────────────────────────────────╮
  │ ${red}●${reset} ${yellow}●${reset} ${green}●${reset}           ${dim}${header}${reset}${headerPadding}│
  ├────────────────────────────────────────────────────────┤
  │                                                        │
  │  ,___,  You can walk away now.                         │
  │  (‿,‿)  This computer stays awake until the run ends.  │
  │  („_„)                                                 │
  │         ${lid}${lidPadding}│
  │         Leave this terminal open.                      │
  │                                                        │
  │  ${green}~ $${reset} █                                                 │
  ╰────────────────────────────────────────────────────────╯
`);
}
