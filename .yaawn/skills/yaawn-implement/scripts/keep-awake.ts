import { spawn, spawnSync, type ChildProcess } from "node:child_process";

// Shared by the overnight scripts of yaawn-implement.

export interface KeepAwakeTool {
  command: string;
  start: () => ChildProcess;
}

export type CommandProbe = (command: string) => boolean;

export const noKeepAwakeToolMessage =
  "no keep-awake tool found: overnight runs need caffeinate or systemd-inhibit to keep the computer awake";

function spawnCaffeinate(): ChildProcess {
  const caffeinate = spawn(
    "caffeinate",
    ["-ims", "-w", String(process.pid)],
    { stdio: "ignore" },
  );
  // caffeinate -w waits for this process to exit; a ref'd handle would make
  // this process wait for caffeinate in turn, so the run would never exit.
  caffeinate.unref();
  return caffeinate;
}

function releaseInhibitorOnExit(inhibitor: ChildProcess): void {
  process.once("exit", () => {
    if (inhibitor.pid === undefined) return;
    try {
      // Detached, so the inhibitor leads its own process group; killing the
      // group also ends its `sleep infinity` child.
      process.kill(-inhibitor.pid, "SIGTERM");
    } catch {
      // The group is already gone (ESRCH) or not signalable; try the child.
      inhibitor.kill();
    }
  });
}

function spawnSystemdInhibit(): ChildProcess {
  const inhibitor = spawn(
    "systemd-inhibit",
    [
      "--what=sleep:idle",
      "--who=yaawn",
      "--why=yaawn overnight run in progress",
      "sleep",
      "infinity",
    ],
    { stdio: "ignore", detached: true },
  );
  // Unlike caffeinate -w, the inhibitor does not watch this process, so the
  // exit handler ends it; unref keeps it from holding the run open.
  inhibitor.unref();
  releaseInhibitorOnExit(inhibitor);
  return inhibitor;
}

// Probed in this order; the first one installed keeps the computer awake.
const keepAwakeTools: readonly KeepAwakeTool[] = [
  { command: "caffeinate", start: spawnCaffeinate },
  { command: "systemd-inhibit", start: spawnSystemdInhibit },
];

function isInstalled(command: string): boolean {
  return spawnSync("which", [command], { stdio: "ignore" }).status === 0;
}

export function detectKeepAwakeTool(
  isAvailable: CommandProbe = isInstalled,
): KeepAwakeTool | undefined {
  return keepAwakeTools.find(({ command }) => isAvailable(command));
}

export function keepAwakeWhileRunning(
  isAvailable: CommandProbe = isInstalled,
): Promise<void> {
  const tool = detectKeepAwakeTool(isAvailable);
  if (tool === undefined) {
    return Promise.reject(new Error(noKeepAwakeToolMessage));
  }
  return new Promise((resolve, reject) => {
    tool
      .start()
      .once("spawn", () => resolve())
      .once("error", reject);
  });
}

function shouldUseColor(): boolean {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  if (NO_COLOR) return false;
  if (FORCE_COLOR && FORCE_COLOR !== "0") return true;
  return Boolean(process.stdout.isTTY) && TERM !== "dumb";
}

const headerWidth = 39;

// Names every stage agent when they fit the header, else the first one (the
// implement stage's); no agents (verification) keep the overnight label.
function bannerHeader(agents: readonly string[]): string {
  const working = (names: string): string => `${names} is working ...`;
  if (agents.length === 0) return "overnight — staying awake";
  const all = working(agents.join(", "));
  return all.length <= headerWidth ? all : working(agents[0]);
}

export function printWalkAwayBanner(agents: readonly string[] = []): void {
  const useColor = shouldUseColor();
  const ansi = (code: string): string => (useColor ? `\x1b[${code}m` : "");
  const red = ansi("31");
  const yellow = ansi("33");
  const green = ansi("32");
  const dim = ansi("2");
  const reset = ansi("0");
  // Every banner line is 59 chars: " │" + 56 interior chars + "│". The
  // header's 39-char text field names the running agents.
  const header = bannerHeader(agents);
  const headerPadding = " ".repeat(headerWidth - header.length);
  console.log(String.raw`
  ╭────────────────────────────────────────────────────────╮
  │ ${red}●${reset} ${yellow}●${reset} ${green}●${reset}           ${dim}${header}${reset}${headerPadding}│
  ├────────────────────────────────────────────────────────┤
  │                                                        │
  │  ,___,  You can walk away now.                         │
  │  (‿,‿)  This computer stays awake until the run ends.  │
  │  („_„)                                                 │
  │         Plug it in - you can close the lid.            │
  │         Leave this terminal open.                      │
  │                                                        │
  │  ${green}~ $${reset} █                                                 │
  ╰────────────────────────────────────────────────────────╯
`);
}
