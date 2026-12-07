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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Does the leftover-session check stop catching agents opened by hand in a worktree on macOS and Linux too, and is that acceptable, or must macOS and Linux keep catching them? | /yaawn-grill-design | Obsolete: under WSL2 the leftover-session check keeps working as on Linux (decision 3) |
| 2 | Technical direction: build on the agreed research in research/yaawn-windows-support.md, including its "still to check" list | /yaawn-grill-design | Superseded: build on the WSL2 decisions 3 and 15–22; the native research is parked |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | A Developer working on a Windows computer | The maintainer's own team's Windows developers can't use yaawn today |
| 2 | Problem evidence | The team needs it and uses no yaawn today | The need is real |
| 3 | Alternative [ADR] | WSL2 only — not native Windows, not Git Bash (revised 2026-12-07; was native Windows) | Least change and maintenance in yaawn: under WSL2, 13 of the 15 native blockers disappear; Git Bash leaves about 11, because Node still runs natively and Codex, Copilot and agy use PowerShell |
| 4 | Scope | Installing and updating yaawn, every pipeline step including extract-learnings, and the metrics report | "Whole workflow" means what the team actually touches |
| 5 | Windows version | Windows 11 only | Windows 10 consumer updates ended in Oct 2026; one version is less to support and test |
| 6 | Locked-down machines | No opt-out in this story | The team's machines aren't locked down; the opt-out stays for later |
| 7 | Battery | The docs say to keep the computer plugged in; no battery check | Matches macOS, where keep-awake works on AC power only |
| 8 | Agents | claude, codex, vibe and agy all work inside WSL2, as on Linux | Any agent picked in setup works, and the docs keep one list; WSL2 is Linux to yaawn, so no extra checks |
| 9 | Verification commands | Run in WSL2's Linux shell, as on Linux (revised; was PowerShell 7) | The team's projects all build and test on Linux |
| 10 | Testing | One real overnight run on WSL2 proves the story; no Windows CI for now | The team reports breakages; a CI job stays for later |
| 11 | Story text | "on a Windows computer", not "from PowerShell" | Names the need, not a tool |
| 12 | Value type | Market | Ports yaawn to a new platform and wins developers who can't use it today |
| 13 | Dependency | None; the blocked-by link to #152 is removed (revised; was blocked by #152) | npx tsx works inside WSL2 as on Linux; #152 stays its own issue |
| 14 | Rollout flag | flag: no | Windows is a new platform with no old path, and macOS and Linux keep their behavior, so a flag would guard nothing |
| 15 | Audience | The maintainer's team first | Its setup can be prescribed; native Windows comes back only if a teammate can't use WSL2 |
| 16 | Keep-awake in WSL2 | Detect WSL2 and skip systemd-inhibit there; hold the wake through pwsh.exe, else powershell.exe, over WSL interop | systemd-inhibit passes preflight in WSL2 but Windows still sleeps; Windows PowerShell 5.1 is on by default, and preferring pwsh.exe survives its removal |
| 17 | Keep-awake check | which only, like caffeinate and systemd-inhibit; an early holder exit is ignored | Least code; parity with macOS and Linux |
| 18 | Native Windows | Docs only: Windows means WSL2; no refusal checks | Least code |
| 19 | WSL idle shutdown | The docs say to set instanceIdleTimeout=-1 in .wslconfig | WSL can stop a distro about 15 s after its last terminal closes; one docs line avoids a lost night |
| 20 | Project location | The docs say to clone inside the WSL2 home folder, not /mnt/c; no check | Microsoft's advice; least code |
| 21 | WSL2 availability | Rewrite now, without checking each teammate first | Some teammates' WSL2 access is unknown; a blocked teammate reopens native Windows |
| 22 | Native research | research/yaawn-windows-support.md stays, marked parked, with the WSL2 findings added | Kept in case native Windows is ever needed |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
