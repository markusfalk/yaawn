<!-- Who and Why. Talk about this during Refinement. -->

As a Developer working on a Windows computer, I want to use the whole yaawn workflow there — install it, run every pipeline step, and leave overnight runs unattended — so that I can develop with an AI agent at the same quality as on macOS and Linux, without a second machine.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a Developer on Windows 11 who set up WSL2 as the docs describe
  - [ ] **When** they install or update yaawn in a project
    - [ ] **then** it completes just as it does on macOS and Linux
  - [ ] **When** they run each pipeline step, from refine to verify, and extract-learnings for a prototype
    - [ ] **then** each step completes just as it does on macOS and Linux
  - [ ] **When** they open the metrics report
    - [ ] **then** it shows the same information as on macOS and Linux
  - [ ] **When** they start an overnight run and leave the computer idle and plugged in
    - [ ] **then** the computer does not go to sleep until the run ends, though the display may turn off
    - [ ] **then** once the run ends, the computer goes back to its normal sleep behavior, with its power settings unchanged
    - [ ] **then** no extra console windows appear during the run
  - [ ] **When** an overnight run stops, whether finished, failed, or stopped by the developer
    - [ ] **then** no agent process that yaawn started is still running
- [ ] **Given** a Developer in WSL2 whose Windows computer cannot be kept awake
  - [ ] **When** they start an overnight run
    - [ ] **then** the run is refused before any work starts, with a message naming the cause
- [ ] **Given** a Developer on Windows reading the setup docs
  - [ ] **When** they look for what yaawn needs
    - [ ] **then** they learn that yaawn runs on Windows only inside WSL2
    - [ ] **then** they find the supported Windows version, where to keep their projects, the WSL setting that keeps overnight runs alive, and how to install each agent inside WSL2
    - [ ] **then** they learn how to run their agent inside WSL2 from the Claude desktop app or VS Code
    - [ ] **then** they learn that the computer must stay plugged in, and that closing the lid or choosing Sleep still puts it to sleep
- [ ] **Given** a Developer on macOS or Linux, including Linux outside WSL2
  - [ ] **When** they use yaawn after this change
    - [ ] **then** everything behaves as before

## Screenshots, Mockups

Under WSL2, yaawn sees Linux: 13 of the 15 native-Windows blockers in the [Windows support research](https://github.com/markusfalk/yaawn/blob/84556db71327e36a3c774220f3e4c7680af7fbcc/research/yaawn-windows-support.md) disappear. File links point to commit 84556db. What remains:

| Gap under WSL2 | Where | Fix |
| --- | --- | --- |
| Keep-awake: inside WSL2, `systemd-inhibit` passes preflight and the banner says the computer stays awake, but it only reaches the WSL VM — Windows still sleeps | [keep-awake.ts](https://github.com/markusfalk/yaawn/blob/84556db71327e36a3c774220f3e4c7680af7fbcc/packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts), [preflight.ts:92](https://github.com/markusfalk/yaawn/blob/84556db71327e36a3c774220f3e4c7680af7fbcc/packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts#L92) | Detect WSL2 and skip `systemd-inhibit` there. Start `pwsh.exe`, else `powershell.exe`, through WSL interop; it calls `SetThreadExecutionState(ES_CONTINUOUS\|ES_SYSTEM_REQUIRED)` and holds until yaawn closes its input. Preflight checks it with `which`, like `caffeinate`. |
| Docs say "any platform" and name only `caffeinate`/`systemd-inhibit` | [README.md:190](https://github.com/markusfalk/yaawn/blob/84556db71327e36a3c774220f3e4c7680af7fbcc/packages/workflow/README.md#L190), `index.html`, glossary, implement SKILL.md | Say Windows means WSL2 and list the setup: WSL2 with a distro; clone into the WSL home folder, not `/mnt/c`; set `instanceIdleTimeout=-1` in `%UserProfile%\.wslconfig` (WSL 2.5.4+); install Node, Git, `gh` and the agents inside WSL2; run the agent inside WSL2 (Claude desktop app's WSL mode, or VS Code Remote-WSL); keep the computer plugged in. |

Rejected: **Git Bash.** Node still runs natively on Windows, so about 11 blockers stay: Git for Windows ships no `pgrep` or `lsof`, its `ps` lists MSYS pids, and Codex, Copilot and agy use PowerShell, not Git Bash.

Still to check in the real overnight run:

- No console window appears when the holder starts from the agent host's background terminal.
- The WSL2 distro stays up overnight with `instanceIdleTimeout=-1`.
- Vibe and agy run inside WSL2 as on Linux; their docs don't mention WSL.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the overnight run keeps the computer awake with `caffeinate` (macOS) or `systemd-inhibit` (Linux). Inside WSL2 — the Linux system that runs inside Windows — `systemd-inhibit` only keeps that Linux system awake, so Windows still goes to sleep. The change teaches the overnight run to notice it is inside WSL2 and, there, ask Windows itself to stay awake. Native Windows outside WSL2 gets documentation only, no new code.

#### How the run picks its keep-awake tool

A new shared helper, `isWsl`, reads the system's release name. That name contains `microsoft` inside WSL2, so no file has to be read. The keep-awake code uses this answer to choose which tools to look for. macOS and Linux keep exactly today's order.

```mermaid
flowchart TD
    A[Overnight run starts] --> B{Inside WSL2?}
    B -- No --> C{caffeinate or systemd-inhibit found?}
    C -- Yes --> D[Keep awake as today]
    C -- No --> E[Refuse with today's message]
    B -- Yes --> F{pwsh.exe or powershell.exe found?}
    F -- Yes --> G[Start Windows wake holder]
    F -- No --> H[Refuse with WSL2 message naming both tools]
```

#### How the Windows wake holder works

The holder is a small PowerShell program. PowerShell is the Windows command shell, and WSL2 can start it directly. The holder tells Windows "the system is needed" through the Windows function `SetThreadExecutionState`, then waits for its input to close. When yaawn's process ends — normally, on Ctrl+C, or even when it is killed — that input closes, the holder exits, and Windows drops the request by itself. Windows power settings never change. The script is fixed text sent encoded, so no user input reaches it and nothing has to be quoted.

```mermaid
sequenceDiagram
    participant Y as yaawn overnight run
    participant H as PowerShell holder
    participant W as Windows
    Y->>H: start holder, keep its input open
    H->>W: SetThreadExecutionState (system needed)
    Note over H: waits for its input to close
    Y-->>H: run ends, input closes
    H->>W: holder exits, request is dropped
```

#### Messages and banner

The preflight check — the checks before a run starts — now asks one function, `keepAwakeToolFailure`, for its refusal text. That function returns the WSL2 message inside WSL2 and today's message elsewhere. The walk-away banner says `Plug it in - keep the lid open.` inside WSL2, because closing the lid still puts Windows to sleep. macOS and Linux keep `you can close the lid`.

#### Docs

The website gets a new `Windows (WSL2)` setup guide in its prerequisites section: Windows 11, WSL2, cloning into the WSL home folder, keeping WSL running, leaving interop on, and installing every tool inside WSL2. The package README says Windows means WSL2 and links to that guide. The `/yaawn-implement` skill and the glossary name the new holder next to `caffeinate` and `systemd-inhibit`.

#### Verification

Unit tests cover the WSL check, the tool order on both platforms, the encoded script, the holder's clean-up, both refusal messages, and both banners. The test suites pin the platform to "not WSL2", so running them inside WSL2 never starts a real `pwsh.exe`. There is no Windows CI: after release, a Windows teammate does one real overnight run in WSL2.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Does the leftover-session check stop catching agents opened by hand in a worktree on macOS and Linux too, and is that acceptable, or must macOS and Linux keep catching them? | /yaawn-grill-design | Obsolete: under WSL2 the leftover-session check keeps working as on Linux (decision 3) |
| 2 | Should the technical direction build on the agreed research in research/yaawn-windows-support.md, including its "still to check" list? | /yaawn-grill-design | Superseded: build on the WSL2 decisions 3 and 15–22; the native research is parked |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | `flag: no` — Windows is a new platform with no old path, and macOS and Linux keep their behavior, so a flag would guard nothing; rollback is a revert |
| 2 | Domain access | The overnight run (`packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`) owns the holder, the tool order, the refusal message and the banner line; it imports the new shared helper `isWsl` from `packages/workflow/agents/lib/yaawn-platform.ts`. `preflight.ts` changes one line to call `keepAwakeToolFailure()`; `parallel.ts` and `target-run.ts` stay unchanged. Docs: website owns the full Windows guide, the package README links to it | All callers already go through keep-awake.ts's exports; the user chose a reusable lib helper for the WSL check |
| 3 | Platform [ADR] | Windows means WSL2 only — not native Windows, not Git Bash; native Windows gets docs only, no refusal check | Under WSL2, 13 of the 15 native blockers disappear; Git Bash leaves about 11 |
| 4 | Windows version | Windows 11 only | Windows 10 consumer updates ended in Oct 2026 |
| 5 | WSL detection | `isWsl(release = os.release())` is true when the release contains `microsoft` (case-insensitive) | Pure Node, no file read, can't be stripped like `WSL_*` env vars, injectable in tests. Also matches WSL1 (`…-Microsoft`), where the interop holder works too |
| 6 | Keep-awake in WSL2 | Skip `caffeinate` and `systemd-inhibit`; start `pwsh.exe`, else `powershell.exe`, through WSL interop | `systemd-inhibit` reaches only the WSL VM, so Windows still sleeps; Windows PowerShell 5.1 is on by default, preferring `pwsh.exe` survives its removal |
| 7 | Holder invocation | `<exe> -NoLogo -NoProfile -NonInteractive -EncodedCommand <base64 of the UTF-16LE script>`; the constant script Add-Types kernel32 `SetThreadExecutionState`, calls it with `ES_CONTINUOUS\|ES_SYSTEM_REQUIRED` (0x80000001), then blocks on `[Console]::In.ReadToEnd()`; no `-WindowStyle` flag | No quoting through interop's argument conversion; no user input reaches the script; the display may still turn off; `-WindowStyle Hidden` could hide the user's own terminal |
| 8 | Holder release | stdin is piped and kept open for the run; stdin EOF ends the holder whenever yaawn's process ends (even SIGKILL); an `exit` handler also ends stdin and kills the child, mirroring systemd-inhibit; child and stdin are unref'd | Windows clears the wake request when the holder exits, so power settings stay unchanged; the run never waits on the holder |
| 9 | Keep-awake check | `which` only, like `caffeinate`; an early holder exit (blocked Add-Type, killed in Task Manager, interop off but the exe on the PATH) is ignored; a spawn error rejects `keepAwakeWhileRunning` as today | Least code; parity with macOS and Linux |
| 10 | Refusal message | In WSL2: `no keep-awake tool found: overnight runs in WSL2 need pwsh.exe or powershell.exe from Windows on the PATH (WSL interop) to keep Windows awake`; elsewhere today's message unchanged; returned by `keepAwakeToolFailure(): string \| null` | Names the cause, as the refusal criterion asks |
| 11 | Banner | In WSL2 only, the lid line reads `Plug it in - keep the lid open.`; macOS and Linux keep `Plug it in - you can close the lid.` | Closing the lid still sleeps Windows; the macOS/Linux banner stays as before |
| 12 | Docker Desktop containers | A Linux container on Docker Desktop for Windows (WSL2 kernel, no interop) counts as WSL and is refused with the WSL2 message | Nothing there can keep Windows awake; Docker on a Linux host reports the host kernel and is unaffected |
| 13 | Docs home | Full Windows (WSL2) guide is a new `Windows (WSL2)` prereq-card with `id="windows"` in `index.html`'s `#prerequisites` section; `packages/workflow/README.md` says Windows means WSL2 and links to `https://markusfalk.github.io/yaawn/#windows` | User's choice: the website carries the whole setup |
| 14 | Windows guide contents | Windows 11; WSL2 with a distro; clone into the WSL home folder (`~`), not `/mnt/c`; `instanceIdleTimeout=-1` under `[general]` in `%UserProfile%\.wslconfig` (WSL 2.5.4+); leave `enabled` and `appendWindowsPath` under `[interop]` in `/etc/wsl.conf` on (the defaults) so `pwsh.exe`/`powershell.exe` are found; install Node, Git, `gh` and the agents inside WSL2 — a Windows install found on the PATH doesn't count; run the agent inside WSL2 from the Claude desktop app's WSL mode or VS Code Remote-WSL; keep the computer plugged in; closing the lid or choosing Sleep still puts it to sleep | The setup-docs criteria; WSL can stop a distro about 15 s after its last terminal closes |
| 15 | Agents | Claude Code, Codex, Vibe and Antigravity (experimental) work inside WSL2 as on Linux; no extra checks. Docs never name Copilot and write "Antigravity (experimental)" | WSL2 is Linux to yaawn; `shipped-surfaces.test.ts` guards both |
| 16 | Battery and locked-down machines | Docs say keep the computer plugged in; no battery check; no opt-out for locked-down machines | Matches macOS; the team's machines aren't locked down |
| 17 | Known limitation | README's "Windows without symlink support" bullet becomes "Native Windows is not supported — run yaawn inside WSL2" with the guide link | Inside WSL2's Linux filesystem links work |
| 18 | Glossary | No new project-glossary term: `pwsh.exe` and `powershell.exe` are keep-awake tools like `caffeinate` and `systemd-inhibit`; the yaawn glossary's Overnight run row names all four | One term for one concept |
| 19 | Testing | Unit tests here; one real overnight run on WSL2 by a Windows teammate after merge and release, untracked — the team reports breakages; no Windows CI | User's choice; the macOS maintainer cannot run the Windows criteria before merge |
| 20 | Test isolation | `keep-awake.test.ts` and `target-run.test.ts` mock `lib/yaawn-platform.js` to `false` by default; WSL cases pass `inWsl` explicitly | A machine inside WSL2 never spawns a real `pwsh.exe`, and the suites behave as on Linux |
| 21 | Payload edits | Edit only `packages/workflow/agents/`; `npm run sync:self` runs once at the end of `/yaawn-verify`, never during `/yaawn-implement` | Settled by `yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md` |
| 22 | Website sync | `index.html` is in Files to Change | Where yaawn runs and how the run stays awake is a concept change — settled by `yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md` |
| 23 | Native research | No step: `research/yaawn-windows-support.md` is already parked with the WSL2 findings on main (commit 541d303) | Kept in case native Windows is ever needed |

### Files to Change

- `packages/workflow/agents/lib/yaawn-platform.ts`
- `packages/workflow/agents/lib/yaawn-platform.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `packages/workflow/README.md`
- `index.html`

### LLM Plan

1. **[Overnight run]** Vertical slice — in WSL2 the overnight run keeps Windows awake through a `pwsh.exe` holder. Write the test first in `keep-awake.test.ts`: `keepAwakeWhileRunning(everything, true)` spawns `pwsh.exe` with `-NoLogo -NoProfile -NonInteractive -EncodedCommand <base64>`, stdin piped, and resolves on `spawn`. Then make it pass: create `isWsl` in `packages/workflow/agents/lib/yaawn-platform.ts` (step 2 tests it) and import it as `../../../lib/yaawn-platform.js`; add an optional `inWsl` parameter (default `isWsl()`) to `detectKeepAwakeTool` and `keepAwakeWhileRunning`; in WSL2 probe the list `[pwsh.exe, powershell.exe]` instead of `[caffeinate, systemd-inhibit]`; add `spawnWindowsWakeHolder(command)` that encodes a constant script with `Buffer.from(script, 'utf16le').toString('base64')`, spawns with `stdio: ['pipe', 'ignore', 'ignore']`, unrefs the child and its stdin, and registers a `process.once('exit')` handler that ends stdin and kills the child. The script: `Add-Type -MemberDefinition` with `[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);`, call it with 2147483649 (`ES_CONTINUOUS|ES_SYSTEM_REQUIRED`, written as an unsigned decimal because the hex literal `0x80000001` parses as a negative Int32 in Windows PowerShell 5.1), then `[void][Console]::In.ReadToEnd()`. No `-WindowStyle` flag. — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, `packages/workflow/agents/lib/yaawn-platform.ts`
2. **[Shared lib]** `isWsl(release: string = os.release()): boolean` — true when `release` contains `microsoft`, case-insensitive — is the default for `keep-awake.ts`'s `inWsl`. Test it in `yaawn-platform.test.ts`: `5.15.167.4-microsoft-standard-WSL2` and `4.4.0-22621-Microsoft` are true; `24.1.0` (macOS) and `6.8.0-45-generic` (Ubuntu) are false. — `packages/workflow/agents/lib/yaawn-platform.test.ts`
3. **[Overnight run]** Cover the holder and both platforms in `keep-awake.test.ts`: mock `../../../lib/yaawn-platform.js` to `false` by default so the existing default-parameter tests (`which caffeinate`) behave the same inside WSL2; in WSL2, `powershell.exe` is used when only it is installed, `pwsh.exe` wins when both are, and `caffeinate`/`systemd-inhibit` are never probed even when installed; outside WSL2, the order stays `caffeinate` then `systemd-inhibit` and `pwsh.exe` is never probed; the `-EncodedCommand` argument decodes (base64, UTF-16LE) to a script containing `SetThreadExecutionState`, `2147483649` and `[Console]::In.ReadToEnd()`; the captured `exit` handler ends the holder's stdin and kills it. — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts`
4. **[Overnight run]** Refusal message per platform. Add `keepAwakeToolFailure(isAvailable = isInstalled, inWsl = isWsl()): string | null` returning `null` when a tool is found, else the WSL2 message `no keep-awake tool found: overnight runs in WSL2 need pwsh.exe or powershell.exe from Windows on the PATH (WSL interop) to keep Windows awake` or today's message unchanged; `keepAwakeWhileRunning` rejects with the same message. Replace the `detectKeepAwakeTool() === undefined ? noKeepAwakeToolMessage : null` pairing at `preflight.ts:92` with `keepAwakeToolFailure()`, and update `preflight.test.ts`'s `./keep-awake.js` mock (today it returns a stale `{ command, args }` shape) to mock `keepAwakeToolFailure` — `null` for the pass case, a message for the refusal case. Test both messages in `keep-awake.test.ts`. — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, `preflight.ts`
5. **[Overnight run]** Banner lid line per platform: `printWalkAwayBanner(agents = [], inWsl = isWsl())` prints `Plug it in - keep the lid open.` in WSL2 and `Plug it in - you can close the lid.` elsewhere, both padded to the banner's 56-character interior so every line stays 59 characters. Extend the banner test (`keep-awake.test.ts:241-251`): the non-WSL banner is unchanged, the WSL2 banner has the new line and not the old one, and every line keeps its width. — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`
6. **[Overnight run]** Pin the platform in `target-run.test.ts`: mock `../../../lib/yaawn-platform.js` so `isWsl()` returns `false`; the suite fakes only `spawn('caffeinate')` and makes `which` succeed for every command, so inside WSL2 it would otherwise spawn a real `pwsh.exe`. The parallel suite never reaches the keep-awake code and needs no change. — `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
7. **[Overnight run docs]** Name the WSL2 holder where the skill names the keep-awake tools: line 25 (kept awake by `caffeinate` or `systemd-inhibit`, or in WSL2 by a `pwsh.exe`/`powershell.exe` holder through WSL interop), line 174 (which tool makes the banner appear, and that preflight in WSL2 refuses when neither `pwsh.exe` nor `powershell.exe` is found), and the line 218 gotcha (in WSL2 the holder blocks idle sleep while the display may turn off; closing the lid or choosing Sleep still sleeps Windows, which is why the WSL2 banner says to keep the lid open; the holder ends when the run ends or on Ctrl+C). Update the yaawn glossary's Overnight run row the same way. Never name Copilot. — `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, `packages/workflow/agents/yaawn-glossary.md`
8. **[Package docs]** In `packages/workflow/README.md`, rewrite `## Supported platforms` to: macOS and Linux with Node.js; Windows only inside WSL2 (Windows 11), with a link to the setup guide at `https://markusfalk.github.io/yaawn/#windows`; keep the `engines` sentence. Replace the Known limitations bullet "Windows without symlink support" with "Native Windows is not supported — run yaawn inside WSL2", linking the same guide. Keep "Antigravity (experimental)" wherever Antigravity is named. — `packages/workflow/README.md`
9. **[Website]** In `index.html`'s `#prerequisites` section, add a `Windows (WSL2)` `prereq-card` with `id="windows"`, in the existing card markup and classes (no new CSS), listing the guide contents of Design Decision 14 in order. In the `Required tools` card (around line 2141), extend the keep-awake paragraph: inside WSL2, `/yaawn-implement` keeps Windows awake with `pwsh.exe`, else `powershell.exe`, and preflight refuses when neither is found. In the pre-flight workflow step (around line 962), add the WSL2 holder to "Keeps the machine awake with …". Leave the changelog untouched. Write "Antigravity (experimental)", never Copilot, so the shipped-surfaces doc guard passes. — `index.html`
