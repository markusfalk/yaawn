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

export function printWalkAwayBanner(): void {
  const useColor = shouldUseColor();
  const ansi = (code: string): string => (useColor ? `\x1b[${code}m` : "");
  const skyBlue = ansi("38;5;117");
  const red = ansi("31");
  const yellow = ansi("33");
  const green = ansi("32");
  const dim = ansi("2");
  const reset = ansi("0");
  console.log(String.raw`
     z Z     .------------.
    z        | [x] ${green}step 1${reset} |
 ${skyBlue}      __${reset}    | [ ] step 2 |
 ${skyBlue}(___()'${"`"};${reset}   '-----..-----'
 ${skyBlue}/,    /${"`"}${reset}          ||
 ${skyBlue}\\"--\\${reset}___________||________

 ╭────────────────────────────────────────────────────────╮
 │ ${red}●${reset} ${yellow}●${reset} ${green}●${reset}           ${dim}overnight — caffeinate${reset}                 │
 ├────────────────────────────────────────────────────────┤
 │  caffeinate is active - you can walk away now.         │
 │  The Mac stays awake until the run ends.               │
 │                                                        │
 │  Plug it in so the battery lasts the night.            │
 │  Keep the lid open - closing it puts the Mac to sleep. │
 │  Leave this terminal and the editor open.              │
 │                                                        │
 │  ${green}~ $${reset} █                                                 │
 ╰────────────────────────────────────────────────────────╯
`);
}
