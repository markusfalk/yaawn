# Progress: #201 — Use the whole yaawn workflow on Windows through WSL2

## Steps

- [x] Step 1 — `isWsl` in `lib/yaawn-platform.ts`; `detectKeepAwakeTool`/`keepAwakeWhileRunning` take `inWsl` (default `isWsl()`) and in WSL2 probe `wslKeepAwakeTools` (`pwsh.exe`, `powershell.exe`) via `spawnWindowsWakeHolder`
  - Holder script uses `Add-Type -Name YaawnWakeHolder -Namespace Yaawn -PassThru -MemberDefinition …` and calls `[uint32]2147483649`; the test file's `fakeChild` gained `stdin: { end, unref }` (the holder unrefs/ends stdin) — step 3 asserts on it
  - stdin is unref'd via a `Socket` cast (piped stdin is a net.Socket; `ChildProcess.stdin` is typed `Writable`)
  - Security: spawn with an args array, no shell, constant encoded script — no user input reaches PowerShell (A05); spawn error still rejects, exit handler ends stdin and kills the holder (A10)
  - `npx prettier --write` on keep-awake.ts reflowed the untouched `spawnCaffeinate` call; restored by hand — format only your own lines in this file
  - Worktree had no `node_modules`; ran `npm ci --ignore-scripts` to run the red test
  - red confirmed: keep-awake.test.ts#spawns a pwsh.exe wake holder with an encoded script and piped stdin failed with spawn called with `caffeinate` (no WSL2 path yet)
- [x] Step 2 — `lib/yaawn-platform.test.ts` covers `isWsl`: WSL2 and WSL1 releases true, macOS `24.1.0` and Ubuntu `6.8.0-45-generic` false (two `it.each` tables)
  - `isWsl` already existed from step 1, so the test was not red at first; proved it instead with a temporary mutation (dropped `.toLowerCase()`) — the WSL1 case failed with `expected false to be true`; the implementation was restored unchanged
  - red confirmed: yaawn-platform.test.ts#is true for the 4.4.0-22621-Microsoft kernel release (WSL1) failed with `expected false to be true` against the mutated, case-sensitive `isWsl`
- [x] Step 3 — `keep-awake.test.ts` mocks `../../../lib/yaawn-platform.js` (`isWslMock`, reset to `false` in `afterEach`); new tests: probe order outside/inside WSL2 via `recordingProbe`, default `inWsl` comes from `isWsl`, `powershell.exe` fallback, decoded `-EncodedCommand` script, holder + stdin unref, one exit handler that ends stdin and kills the holder
  - `isWsl` is a hoisted `vi.fn` rather than a constant `false`, so one test can flip it to prove the default parameter wiring
  - Implementation existed from step 1, so the new tests passed at once; red proved with a temporary mutation (removed `holder.stdin?.end();` from the exit handler), source restored byte-for-byte (`cmp` against a scratch copy)
  - red confirmed: keep-awake.test.ts#ends the holder's stdin and kills it on exit failed with `expected "vi.fn()" to be called at least once` against the mutated exit handler
- [x] Step 4 — `keepAwakeToolFailure(isAvailable, inWsl): string | null` returns the WSL2 refusal (`noWslKeepAwakeToolMessage`, unexported) in WSL2, today's `noKeepAwakeToolMessage` elsewhere; `keepAwakeWhileRunning` rejects with the same text via the shared `noKeepAwakeToolFound(inWsl)`; `preflight.ts:92` now calls `keepAwakeToolFailure()`
  - `preflight.test.ts` mocks `keepAwakeToolFailure` through a hoisted `keepAwake.failure` (reset to `null` in the top-level `beforeEach`); new describe `pre-flight of the keep-awake tool` covers launch and refusal (`FAIL <message>`)
  - Red proved with a stub `keepAwakeToolFailure` that returned only today's message, then the WSL2 branch was added
  - These four files already fail `prettier --check` on main-era code; not reformatted — only own lines kept in each file's local style
  - red confirmed: keep-awake.test.ts#names pwsh.exe and powershell.exe in WSL2 when neither is found failed with today's caffeinate/systemd-inhibit message (stub `keepAwakeToolFailure` had no WSL2 message yet)
- [x] Step 5 — `printWalkAwayBanner(agents = [], inWsl = isWsl())` prints `Plug it in - keep the lid open.` in WSL2 via `lidLine(inWsl)` padded to a 47-char field (`lidLineWidth`); macOS/Linux banner byte-identical
  - The plan's "59 characters" is wrong: every banner line is 60 chars (two-space indent + `│` + 56 + `│`); fixed the code comment and made the width test assert every line equals the top border's length instead of a hard-coded number
  - New tests: WSL2 lid line (and not the old one), default `inWsl` from `isWsl`, `it.each` width check on both platforms; callers in `parallel.ts`/`target-run.ts` unchanged (default param)
  - Security: terminal output of constant strings only — no routing-table match beyond A10, nothing to mitigate
  - red confirmed: keep-awake.test.ts#says to keep the lid open in WSL2 failed with `expected … to contain 'Plug it in - keep the lid open.'` (banner had no WSL2 lid line yet)
- [x] Step 6 — `target-run.test.ts` mocks `../../../lib/yaawn-platform.js` to `{ isWsl: () => false }` right after the `node:child_process` mock, so inside WSL2 the suite still fakes `caffeinate` and never spawns a real `pwsh.exe`
  - Constant factory, not a hoisted `vi.fn`: no test in this suite flips the platform (WSL cases live in `keep-awake.test.ts`); `yaawn-platform.ts` exports only `isWsl`, so the factory covers the whole module
  - No new test, so no `red confirmed:` line — the mock changes nothing on macOS/Linux, where `isWsl()` is already false
  - Security: test-only change that prevents a real Windows process from starting during tests; no routing-table match to mitigate
- [x] Step 7 — `yaawn-implement/SKILL.md` names the WSL2 `pwsh.exe`/`powershell.exe` holder in the overview (line 25), the banner/preflight bullet (line 174: banner tool order in WSL2, refusal when neither PowerShell is found) and the keep-awake gotcha (line 218: idle sleep blocked, display may turn off, lid/Sleep still sleeps Windows → banner says keep the lid open, holder ends with the run or Ctrl+C, power settings unchanged); glossary's Overnight run row names both PowerShells via WSL interop
  - Glossary row: the added text was absorbed by the cell's trailing padding, so the table's column alignment stays unchanged (no prettier reflow needed)
  - Docs only, no test, so no `red confirmed:` line; no Copilot mention (checked with grep)
  - Security: constant documentation text; no routing-table match to mitigate
- [x] Step 8 — `packages/workflow/README.md`: `## Supported platforms` now says macOS and Linux with Node.js, Windows only inside WSL2 on Windows 11 (tools and agents installed inside WSL2) with a link to `https://markusfalk.github.io/yaawn/#windows`, `engines` sentence kept; the Known limitations bullet became **Native Windows is not supported — run yaawn inside WSL2.** with the same link
  - Kept the symlink explanation inside the new bullet (why native Windows breaks: links check out as text files) and dropped the Vibe `ln -s` aside — the `.vibe/skills` warning is already documented under the link rules
  - Docs only, no test, so no `red confirmed:` line; "Antigravity (experimental)" kept, no Copilot (checked with grep)
  - Security: constant documentation text with one https link to the project's own site; no routing-table match to mitigate
- [x] Step 9 — `index.html`: new `Windows (WSL2)` `prereq-card` with `id="windows"` after `Required tools` (Design Decision 14 in order, as an `<ol class="stage-list">`); `Required tools` keep-awake paragraph and the pre-flight workflow step name the WSL2 `pwsh.exe`/`powershell.exe` holder; changelog untouched
  - No new CSS: reused the existing `stage-list` class (already used inside cards, `.prereq-card .stage-list` zeroes its bottom margin) for the ordered setup list instead of numbered `<strong>` paragraphs, so the steps are a real `<ol>`
  - Agents named as "Google Antigravity (experimental)" (line break is fine — the shipped-surfaces guard collapses whitespace); no Copilot
  - Docs only, no test, so no `red confirmed:` line
  - Security: static constant markup, no new external link or script; no routing-table match to mitigate

- [x] Fix 1 — Preflight accepts a PowerShell that cannot hold a wake request — in WSL2 the holder script checks `SetThreadExecutionState`'s result and prints a ready marker; async `keepAwakeToolFailure` (awaited in preflight's `Promise.all`) and `keepAwakeWhileRunning` wait for it (30 s timeout, `pwsh.exe` then `powershell.exe`), refuse naming each exe's cause, kill a failed holder, and keep the verified holder for the run; tests and SKILL.md updated [correctness c1]
- [x] Fix 2 — New tests mock project modules — `keep-awake.test.ts` and `target-run.test.ts` mock `node:os` `release()` instead of `yaawn-platform.js`, so the real `isWsl` runs; `preflight.test.ts` drops the `./keep-awake.js` mock and drives the real `keepAwakeToolFailure` through faked `which`/`spawn` (`node:child_process`) and `node:os` release, asserting the real refusal text; no test spawns a real PowerShell or system tool [maintainability c1]
- [x] Fix 3 — Unused WSL start callbacks obscure the holder path — `wslKeepAwakeTools` became the name list `wslKeepAwakeCommands`, used for detection and confirmed acquisition; `detectKeepAwakeTool` returns a start-less `KeepAwakeCommand` (WSL2 holder starts only through the confirmed path) and the non-WSL launch finds its startable tool via private `findKeepAwakeTool` [maintainability c1]

## AC → tests

- AC-4 ← keep-awake.test.ts#spawns a pwsh.exe wake holder with an encoded script and piped stdin; keep-awake.test.ts#spawns powershell.exe when only it is installed; keep-awake.test.ts#prefers pwsh.exe when both PowerShells are installed; keep-awake.test.ts#encodes a script that asks Windows to stay awake until stdin closes; yaawn-platform.test.ts#is true for the %s kernel release (%s)
- AC-5 ← keep-awake.test.ts#ends the holder's stdin and kills it on exit
- AC-8 ← keep-awake.test.ts#names pwsh.exe and powershell.exe in WSL2 when neither is found; keep-awake.test.ts#refuses in WSL2 even when caffeinate and systemd-inhibit are installed; keep-awake.test.ts#rejects in WSL2 with the message naming both PowerShells; keep-awake.test.ts#asks isWsl whether the run is inside WSL2 by default (keepAwakeToolFailure); preflight.test.ts#blocks the launch with the keep-awake refusal naming the cause
- AC-13 ← keep-awake.test.ts#names caffeinate and systemd-inhibit outside WSL2 when neither is installed; keep-awake.test.ts#passes %s when %s is installed; preflight.test.ts#launches when a keep-awake tool is installed; yaawn-platform.test.ts#is false for the %s kernel release (%s); keep-awake.test.ts#probes caffeinate then systemd-inhibit outside WSL2, never pwsh.exe; keep-awake.test.ts#says to plug in and close the lid; keep-awake.test.ts#keeps every banner line as wide as its border %s

## Manual checks (for the human, after the run)

- AC-1: on Windows 11 in WSL2 (set up per the website guide), install and update yaawn in a project — completes as on macOS/Linux (Design Decision 19: one real run by a Windows teammate after release)
- AC-2: in WSL2, run every pipeline step from refine to verify, plus extract-learnings for a prototype — each completes as on macOS/Linux
- AC-3: in WSL2, open the metrics report — same information as on macOS/Linux
- AC-4 (real machine): in WSL2, start an overnight run, leave the computer idle and plugged in — Windows does not sleep until the run ends (display may turn off)
- AC-5 (real machine): after the run, `powercfg /requests` lists no yaawn request and Windows sleeps normally again; power settings unchanged
- AC-6: no extra console window appears during the WSL2 overnight run (holder runs without `-WindowStyle`)
- AC-7: after an overnight run in WSL2 finishes, fails, or is stopped with Ctrl+C, no agent process or `pwsh.exe`/`powershell.exe` holder that yaawn started is still running
- AC-9: read `packages/workflow/README.md` `## Supported platforms` and Known limitations — Windows means WSL2 only, with a working link to the website's `#windows` guide
- AC-10: on the website's `#windows` card — Windows 11, clone into `~` not `/mnt/c`, `instanceIdleTimeout=-1` in `.wslconfig`, install each agent inside WSL2
- AC-11: the `#windows` card says to run the agent inside WSL2 from the Claude desktop app's WSL mode or VS Code Remote - WSL
- AC-12: the `#windows` card says to keep the computer plugged in and that closing the lid or choosing Sleep still sleeps it
- manual ui test — applies: `index.html` gains a `Windows (WSL2)` prerequisites card (Step 9); eyeball it in a browser, light and dark, desktop and phone width
