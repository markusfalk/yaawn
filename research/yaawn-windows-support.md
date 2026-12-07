# Yaawn Workflow — native Windows support: research & agreed direction

Date: 2026-12-07

Scope: how yaawn can run on native Windows (PowerShell/cmd, Node installed on Windows),
including overnight `/yaawn-implement` runs, which today refuse to start without `caffeinate`
or `systemd-inhibit`. The decisions below were settled in a grilling session; staying awake
is dropped only as a last resort. WSL and the `--dangerously-skip-permissions` risk are out of
scope. Sources: the yaawn repo (`packages/workflow/agents/` only), Microsoft, Apple and
systemd docs, the agent CLIs' install docs, and npm registry data as of 2026-12-07.

## Verdict

Feasible with Windows built-ins and no new npm dependencies. Keep-awake is only the first
blocker: no Unix-tool fallback exists on Windows, and design, document and verify break
today as well. Design and document fail at the `pgrep` check for active runs, document also
calls `diff`, and verify uses `ps` and `lsof` to remove worktrees. Several skills tell the
agent to run `mktemp`, `rm -f` or `NO_COLOR=1 …`.

## Decisions

| Topic        | Decision                                                                                                                                                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | Native Windows only; the whole pipeline. WSL and `--dangerously-skip-permissions` are out of scope.                                                                                                                                                 |
| Prerequisite | Issue #152 first: run scripts with plain `node script.ts`, so no `npx` wrapper is involved.                                                                                                                                                         |
| Keep-awake   | yaawn starts `pwsh` (PowerShell 7, required) with a few lines that call `SetThreadExecutionState` and hold until yaawn closes its input. No npm package.                                                                                            |
| Guarantee    | Same as macOS/Linux: block idle and system sleep, let the display turn off, don't cover lid close. Power settings stay untouched.                                                                                                                   |
| Preflight    | Starts the holder once to prove it works. If it can't start, the run is refused. No opt-out for now.                                                                                                                                                |
| Unix tools   | Built-ins first, no new dependencies: `which` → Node PATH/PATHEXT lookup, group kill → `taskkill /T /F`, `diff -u` → `git diff --no-index`.                                                                                                         |
| Run checks   | The leftover-session and active-run checks switch to pid tracking on every OS. They record each pid's name and start time and check them with `pwsh Get-Process` on Windows, `ps -p` on macOS and `/proc` on Linux. `lsof` and `pgrep` are dropped. |
| Agents       | All four (claude, codex, vibe, agy) must be installed as a real `.exe`. Preflight rejects npm `.cmd` wrappers and prints the native install command.                                                                                                |
| Prompts      | Review prompts point to a file with the changed-file list instead of listing every file inline, which keeps every prompt under 32,767 characters on every OS.                                                                                       |
| Shell        | On Windows, `pwsh` is the only shell yaawn starts itself, including for the project's verify commands. Skill text contains only `node <script>`, `git` and `gh` lines that run unchanged in any shell.                                              |
| Symlinks     | On Windows, yaawn checks the path with `lstat` right before writing and refuses links.                                                                                                                                                              |
| Verification | One real overnight run on a Windows machine; no Windows CI.                                                                                                                                                                                         |

## Requirements on Windows once built

- Windows 10 or 11, with PowerShell 7 (`pwsh`) on PATH.
- Node at the minimum version #152 sets.
- Git for Windows and `gh`.
- Each agent installed with its native installer, so a real `.exe` is on PATH:

| Agent  | Install with                   | Note                                                     |
| ------ | ------------------------------ | -------------------------------------------------------- |
| codex  | `install.ps1`, WinGet or Scoop |                                                          |
| claude | Native installer               | You must add `%USERPROFILE%\.local\bin` to PATH yourself |
| vibe   | `uv tool install mistral-vibe` |                                                          |
| agy    | `install.ps1`                  |                                                          |

## Blockers and agreed fixes

| Blocker                                                                                                        | Where                                                                                                                                                                                                                                                                                                                                                                                | Fix                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keep-awake needs `caffeinate` or `systemd-inhibit`                                                             | [keep-awake.ts](../packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts), [preflight.ts:92](../packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts)                                                                                                                                                                                                | A `pwsh` process calls `SetThreadExecutionState(ES_CONTINUOUS\|ES_SYSTEM_REQUIRED)` and holds it until yaawn closes its input. Preflight requires `pwsh` 7, starts the holder once as a test, and refuses the run if it can't start. |
| `npx tsx` runs through a `.cmd` wrapper                                                                        | [parallel.ts:284](../packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts), [lane-update.ts:31](../packages/workflow/agents/skills/yaawn-implement/scripts/lane-update.ts), skill text                                                                                                                                                                                | #152: plain `node script.ts`; child scripts start via `process.execPath`.                                                                                                                                                            |
| Agent install check uses `which`                                                                               | [agent.ts:336](../packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts)                                                                                                                                                                                                                                                                                                  | A PATH + PATHEXT lookup in Node that skips the current folder. It rejects `.cmd` wrappers and prints the agent's native install command.                                                                                             |
| Active-run check uses `pgrep` and `ps`                                                                         | [active-runs.ts](../packages/workflow/agents/skills/yaawn-implement/scripts/active-runs.ts), [verify.ts:143](../packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts)                                                                                                                                                                                                      | The launcher records its pid, name and start time. The check reads them back with `pwsh Get-Process` on Windows, `ps -p` on macOS and `/proc` on Linux.                                                                              |
| Leftover-session check uses `ps` and `lsof`                                                                    | [yaawn-processes.ts:164](../packages/workflow/agents/lib/yaawn-processes.ts), [leftover-sessions.ts](../packages/workflow/agents/skills/yaawn-implement/scripts/leftover-sessions.ts), verify's worktree removal                                                                                                                                                                     | The same pid tracking for every agent session yaawn starts, on every OS.                                                                                                                                                             |
| Group kills with a negative pid probably do nothing on Windows, with no error                                  | [yaawn-processes.ts:52](../packages/workflow/agents/lib/yaawn-processes.ts), [sessions.ts:415](../packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts), [parallel.ts:396](../packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts), `main-update-conflict.ts:152`, [yaawn-verification.ts:342](../packages/workflow/agents/lib/yaawn-verification.ts) | Close the child's input first, which is the existing graceful stop, then `taskkill /T /F`.                                                                                                                                           |
| SIGTERM and SIGHUP handlers never fire on Windows                                                              | [parallel.ts:559](../packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts), [sessions.ts:547](../packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts)                                                                                                                                                                                                 | Rely on the existing stop when input closes.                                                                                                                                                                                         |
| `detached: true` opens a console window on Windows                                                             | [sessions.ts:133](../packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts), `lane-update.ts`                                                                                                                                                                                                                                                                          | Add `windowsHide: true`.                                                                                                                                                                                                             |
| Verify commands run in `cmd.exe`, and the exit-code 126/127 and "command not found" checks assume a Unix shell | [yaawn-verification.ts:316, :442](../packages/workflow/agents/lib/yaawn-verification.ts), [session-retry.ts:487](../packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts)                                                                                                                                                                                        | Run verify commands in `pwsh` and detect its "not recognized" error instead.                                                                                                                                                         |
| `diff -u`                                                                                                      | [save-plan.ts:345](../packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts)                                                                                                                                                                                                                                                                                           | `git diff --no-index --no-prefix --no-color --no-ext-diff --no-textconv -U3`                                                                                                                                                         |
| About 24 Unix-only commands in skill text, across 9 files                                                      | e.g. [yaawn-implement SKILL.md:115](../packages/workflow/agents/skills/yaawn-implement/SKILL.md), [yaawn-issue-writing.md:17](../packages/workflow/agents/yaawn-issue-writing.md), [exploration.md:10](../packages/workflow/agents/skills/yaawn-design/references/exploration.md) (heredoc)                                                                                          | Move `mktemp`/`rm`, `NO_COLOR`, `mkdir`, `test -f` and the decisions append into the scripts. The text keeps only `node`, `git` and `gh` lines.                                                                                      |
| Review prompts can exceed 32,767 characters (about 37.8K on PR #141)                                           | [session-specs.ts:250, :360](../packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts)                                                                                                                                                                                                                                                                            | Write the changed-file list to a file and pass its path, as plans and diffs already are.                                                                                                                                             |
| Git's forward-slash paths are compared with Node's backslash paths                                             | [yaawn-worktrees.ts:162](../packages/workflow/agents/lib/yaawn-worktrees.ts), [preflight.ts:151](../packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts), [yaawn-porcelain.ts:97](../packages/workflow/agents/lib/yaawn-porcelain.ts)                                                                                                                               | Normalize both paths before comparing.                                                                                                                                                                                               |
| `O_NOFOLLOW` is 0 on Windows, so the symlink protection silently disappears                                    | [sessions.ts:61](../packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts), `metrics.ts:667`                                                                                                                                                                                                                                                                           | Check the path with `lstat` right before opening and refuse links.                                                                                                                                                                   |
| Docs say "any platform" and name only `caffeinate`/`systemd-inhibit`                                           | [README.md:190](../packages/workflow/README.md), `index.html`, glossary, implement SKILL.md                                                                                                                                                                                                                                                                                          | List the Windows requirements.                                                                                                                                                                                                       |

## Works unchanged

- **Git editor helpers** (`cp '<path>'`, `:`): Git for Windows runs editor commands through its
  bundled `sh`, and `:` starts no process at all.
- **`ssh -o BatchMode=yes`**: Git for Windows bundles ssh.
- **Sign-in checks:** on Windows `keyringHas` always returns false, but claude falls back to
  `.credentials.json` or `claude auth status`, and vibe falls back to its environment variables
  and config.
- **Prompts passed as arguments:** without `cmd.exe`, line breaks are fine. 32,767 characters is
  enough once the review file lists move to a file.

## Order of work

1. #152: plain `node script.ts`.
2. Changes that work the same on every OS and can be tested on Linux CI now: shell-neutral skill
   text, the review file list in a file, and pid tracking for both run checks.
3. The Windows process code:
   - PATH lookup and the `.exe` requirement
   - `taskkill` tree kill
   - `windowsHide`
   - path normalization
   - the `lstat` check
   - `git diff --no-index`
   - `pwsh` for verify commands
4. The keep-awake `pwsh` holder and the preflight test start.
5. Docs, then one overnight run on a Windows machine.

## Known limits

- **Lid, power button, Start → Sleep:** the machine still sleeps, the same as with `caffeinate`
  and `systemd-inhibit`.
- **Laptops on battery with Modern Standby:** they drop the keep-awake request about 5 minutes
  after the sleep timeout, so keep them plugged in.
- **Locked-down machines:** where IT blocks the holder (AppLocker/WDAC puts PowerShell into
  Constrained Language mode, or a group policy forbids apps from preventing sleep), every
  overnight run is refused.
- **Leftover-session check:** it no longer catches an agent someone opened by hand in a
  worktree, on any OS. On Windows, removing that worktree then fails instead of deleting files
  under the agent.
- **Symlink check:** a tiny race window remains between the `lstat` check and the write.
- **Windows-only code:** only a real overnight run verifies it. Unit tests can still fake
  `process.platform`, the way today's tests fake `caffeinate`.

## Options considered and rejected

- **npm keep-awake packages** (pervigil, pig-pwr, dsh-keep-awake): months old, under 400
  downloads a week; the `pwsh` pattern is about 40 lines.
- **PowerToys Awake:** has a `--pid` option but ships only inside PowerToys, a ~300 MB install.
- **Windows PowerShell 5.1 for the holder:** deprecated by KB5137172 and becoming optional in
  later Windows releases.
- **Starting agents through `cmd.exe`** (or `cross-spawn`/`nano-spawn`): limits the command line
  to 8,191 characters with no line breaks, which breaks nearly every yaawn prompt.
- **Reading npm `.cmd` wrappers to start their target:** works, but is extra Windows-only code
  once every agent has an official `.exe` installer.
- **Asking Windows for a process's working folder** (today's `lsof` approach): impossible without
  native code that reads another process's memory.
- **Requiring Git Bash for skill text:** only Claude Code uses it; Codex uses PowerShell.
- **Prompts via stdin:** agy has no documented stdin or prompt-file option.

## Saved for later

- An opt-out for locked-down machines, e.g. `YAAWN_KEEP_AWAKE=off`.
- WSL: `systemd-inhibit` inside WSL doesn't keep Windows awake, but calling `powershell.exe`
  from WSL through interop does.
- A `windows-latest` CI job.

## Still to check while building (not yet confirmed)

- How long `pwsh` takes to start the holder (reports range from 2 to 20 s); this sets the
  preflight timeout.
- Whether the claude and agy installers put their folder on PATH.
- That yaawn's vibe call doesn't use `agent-socket` or `run-server`, which vibe doesn't support
  on Windows.
- That `git diff --no-index` output fits what the save-plan preview expects.
- Whether `taskkill /T` reaches grandchildren whose parent has already exited.

## Sources

- SetThreadExecutionState: <https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-setthreadexecutionstate>
- System sleep criteria (Modern Standby): <https://learn.microsoft.com/en-us/windows/win32/power/system-sleep-criteria>
- PowerSetRequest: <https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-powersetrequest>
- PowerShell language modes: <https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_language_modes>
- Windows PowerShell 5.1 deprecation (KB5137172): <https://support.microsoft.com/en-us/servicing/os/windows/docs/2026/11/kb5137172-windows-powershell-5-1-deprecation>
- `pwsh` holder released on stdin end, also from WSL: <https://github.com/pingdotgg/t3code/pull/38072>
- macOS idle-sleep assertion limits: <https://developer.apple.com/documentation/iokit/kiopmassertiontypepreventuseridlesystemsleep>
- systemd `LidSwitchIgnoreInhibited=`: <https://www.freedesktop.org/software/systemd/man/latest/logind.conf.html>
- Node `.cmd`/`.bat` spawn change (CVE-2024-27980): <https://nodejs.org/en/blog/vulnerability/april-2024-security-releases-2>
- cmd.exe command-line limit: <https://learn.microsoft.com/en-us/troubleshoot/windows-client/shell-experience/command-line-string-limitation>
- CreateProcess command-line limit: <https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw>
- WMIC removal: <https://support.microsoft.com/en-us/servicing/os/windows/docs/2025/09/windows-management-instrumentation-command-line-wmic-removal-from-windows>
- Git editor handling: <https://github.com/git/git/blob/master/editor.c>
- Claude Code install: <https://code.claude.com/docs/en/setup>
- Codex releases: <https://github.com/openai/codex/releases>
- Mistral Vibe CLI: <https://docs.mistral.ai/vibe/code/cli>
- Antigravity CLI: <https://antigravity.google/docs/getting-started?tab=cli>
