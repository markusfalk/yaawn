import { spawn } from "node:child_process";

// Shared by the overnight scripts of yaawn-implement-plan and
// yaawn-verify-executed-plan.

export function keepMacAwakeWhileRunning(): Promise<void> {
  return new Promise((resolve, reject) => {
    const caffeinate = spawn(
      "caffeinate",
      ["-ims", "-w", String(process.pid)],
      { stdio: "ignore" },
    );
    // caffeinate -w waits for this process to exit; a ref'd handle would make
    // this process wait for caffeinate in turn, so the run would never exit.
    caffeinate.unref();
    caffeinate.once("spawn", resolve).once("error", reject);
  });
}

function shouldUseColor(): boolean {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  if (NO_COLOR) return false;
  if (FORCE_COLOR && FORCE_COLOR !== "0") return true;
  return Boolean(process.stdout.isTTY) && TERM !== "dumb";
}

export function printWalkAwayBanner(agent?: string): void {
  const useColor = shouldUseColor();
  const ansi = (code: string): string => (useColor ? `\x1b[${code}m` : "");
  const red = ansi("31");
  const yellow = ansi("33");
  const green = ansi("32");
  const dim = ansi("2");
  const reset = ansi("0");
  // Every banner line is 59 chars: " │" + 56 interior chars + "│". The
  // header's 39-char text field names the running agent; runs without
  // one (verification) keep the plain overnight label.
  const header =
    agent === undefined
      ? "overnight — staying awake"
      : `${agent} is working ...`;
  const headerPadding = " ".repeat(39 - header.length);
  console.log(String.raw`
  ╭────────────────────────────────────────────────────────╮
  │ ${red}●${reset} ${yellow}●${reset} ${green}●${reset}           ${dim}${header}${reset}${headerPadding}│
  ├────────────────────────────────────────────────────────┤
  │                                                        │
  │  ,___,  You can walk away now.                         │
  │  (‿,‿)  The Mac stays awake until the run ends.        │
  │  („_„)                                                 │
  │         Plug it in - you can close the lid.            │
  │         Leave this terminal open.                      │
  │                                                        │
  │  ${green}~ $${reset} █                                                 │
  ╰────────────────────────────────────────────────────────╯
`);
}
