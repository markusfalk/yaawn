<!-- Who and Why. Talk about this during Refinement. -->

As a developer starting an overnight run with yaawn on a Linux computer, I want the run to finish on its own while I am away, so that overnight work gets done without me keeping the machine awake by hand and without being tied to a Mac.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I start an overnight run on a Linux computer that is plugged in
  - [ ] **When** the run is in progress and I do not touch the machine
    - [ ] **then** the computer does not go to sleep and the run finishes on its own
  - [ ] **When** I close the laptop lid while the run is in progress
    - [ ] **then** the computer does not suspend and the run continues
  - [ ] **When** I read the message shown when the run starts
    - [ ] **then** the message describes my actual machine and does not claim it is a Mac
- [ ] **Given** I start an overnight run on a Linux computer that cannot keep itself awake
  - [ ] **When** the run starts
    - [ ] **then** the run stops right away and explains why, instead of failing obscurely later
- [ ] **Given** an overnight run on a Linux computer
  - [ ] **When** the run ends or I stop it
    - [ ] **then** the computer returns to its normal power behavior and can sleep again
- [ ] **Given** I start an overnight run on a macOS computer
  - [ ] **When** the run is in progress
    - [ ] **then** the computer stays awake exactly as it did before

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of it like a nightlight that turns itself off when you wake up. Today, yaawn's overnight runs only know how to keep a Mac awake — they call a macOS tool called `caffeinate`. On Linux, there is no such call, so the run just stops when the machine dozes off.

This change teaches the same "stay awake" idea to Linux, using a different tool that ships with most Linux systems: `systemd-inhibit`. The module that used to be Mac-only (`caffeinate.ts`) gets renamed to `keep-awake.ts` and becomes a dispatcher: it looks at which platform it's running on and picks the right tool. On a Mac, nothing changes — the exact same `caffeinate` command runs as before. On Linux, it starts a `systemd-inhibit` process that tells the system "don't sleep, don't suspend when the lid closes."

#### How the pieces fit together

```mermaid
flowchart LR
    A[Overnight run starts] --> B{Which platform?}
    B -->|macOS| C[caffeinate -w pid<br/>unchanged from today]
    B -->|Linux| D[systemd-inhibit<br/>blocks sleep + lid close]
    B -->|other| E[Stop with clear message]
    C --> F[Run executes]
    D --> F
    F --> G[Run ends or Ctrl+C]
    G --> H[Inhibition released<br/>machine can sleep again]
```

#### The flow from today to the new state

**The module.** `caffeinate.ts` becomes `keep-awake.ts`. Its main function `keepAwakeWhileRunning()` checks `process.platform` and spawns the right tool. On macOS it spawns `caffeinate -ims -w <pid>` exactly as before. On Linux it spawns `systemd-inhibit --what=sleep:idle --who=yaawn --why=<reason> sleep infinity` as a detached background process.

**Cleanup.** On Linux, the inhibitor process would normally keep running after yaawn exits. A process exit handler kills it, so when the run finishes — or when you press Ctrl+C — the machine goes back to its normal power behavior and can sleep again. On macOS, `caffeinate -w <pid>` already cleans itself up when the watched process exits, so no extra handler is needed there.

**Preflight check.** Before any work starts, the module checks that the platform's tool exists (`which caffeinate` on macOS, `which systemd-inhibit` on Linux). If the tool is missing, or the platform isn't supported (like Windows), the run stops immediately with a clear explanation instead of failing later with an obscure error.

**The banner.** When the run starts, it prints a message telling you the machine will stay awake. The message names the actual platform — "The Mac stays awake" on macOS (byte-identical to today), "This Linux machine stays awake" on Linux. The "Plug it in — you can close the lid" advice stays on all platforms.

**The callers.** Three files import the keep-awake module: the implementation overnight orchestrator (`overnight.ts`), the parallel preflight check (`parallel.ts`), and the verification overnight orchestrator (`overnight.ts` in verify). All three get updated to use the renamed module, and the preflight checks become platform-aware.

**Tests.** A new `keep-awake.test.ts` covers the platform dispatch, the exact command arguments per platform, the missing-tool refusal, and the banner wording (making sure the Linux message never says "Mac").

**Docs and website.** Both SKILL.md files, the glossary entry for "Overnight run," and the website's prerequisites card get updated to mention Linux support alongside macOS.

**Packaging.** Every change is mirrored under `packages/workflow/agents/` so the published npm package stays in sync with the working copy.

#### What changes for the developer

- **Before:** Overnight runs only work on macOS. On Linux, the machine sleeps and the run stops.
- **After:** Overnight runs work on both macOS and Linux. The platform is detected automatically — no flags, no configuration. macOS behavior is completely unchanged.

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Should the "Overnight run" entry in the project glossary be reworded to describe the keep-awake behavior platform-neutrally once Linux support lands? | /yaawn-grill-design | Yes — reworded platform-neutrally; the entry lives in yaawn's glossary (`.agents/yaawn-glossary.md` and its `packages/workflow/agents/` mirror), not the project glossary |
| 2   | Has AC #4 been removed from issue #84 and the Battery design decision revised to match (no battery warning, unconditional Linux keep-awake)? | @markusfalk | Yes — AC #4 removed from the issue and the Battery design decision revised to unconditional Linux keep-awake (no battery warning) |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | Additive change: a new linux platform branch next to an untouched darwin path; the platform itself is the switch, so there is no old-vs-new runtime choice to flag; this repo has no feature-flag mechanism and a plan must not invent one; macOS stays byte-identical (AC #7); rollback means a revert |
| 2   | Domain access | Verify orchestration consumes the keep-awake module's public exports (`keepAwakeWhileRunning`, `printWalkAwayBanner`) via the existing relative import | Same cross-domain pattern verify already uses for `targets.js` and `worktrees.js`; no new shared location, no API extension needed |
| 3   | Linux keep-awake tool | `systemd-inhibit --what=sleep:idle` | Blocks idle sleep and lid-close suspend (AC #1, #2); ships with systemd; no npm dependency |
| 4   | Module shape | Rename `caffeinate.ts` to `keep-awake.ts`; `keepAwakeWhileRunning()` dispatches on `process.platform` | Platform-neutral name and API (AC #3); updates the 3 import sites (implement `overnight.ts`, implement `parallel.ts`, verify `overnight.ts`) |
| 5   | Banner text | Name the platform; the macOS line stays byte-identical | AC #3: on Linux the message describes the actual machine and never claims it is a Mac; AC #7: macOS unchanged; the "Plug it in - you can close the lid." lines stay on all platforms |
| 6   | Battery | AC #4 removed by the developer; on Linux the inhibitor runs unconditionally | No battery check; a laptop may drain overnight — the banner's "Plug it in" line stays on all platforms as advice; supersedes the settled Battery decision; macOS stays AC-only (AC #7), so the platforms diverge on battery |
| 7   | Inhibitor lifecycle | Linux: detached `systemd-inhibit --what=sleep:idle --who=yaawn --why=<reason> sleep infinity` with a process exit handler that kills it | AC #6: a finished run and Ctrl+C both release the inhibition; macOS keeps `caffeinate -w <pid>`, which self-releases |
| 8   | Tool-less machines | Platform-aware preflight check plus a run-start guard | AC #5: a missing tool or an unsupported platform (e.g. win32) stops the run before any session launches, with a clear explanation instead of an obscure spawn error |
| 9   | Verification | New `keep-awake.test.ts` unit tests plus manual hardware checks | CI covers the dispatch, spawn arguments, refusal, and banner wording; AC #1, #2, #6 are walked on a real Linux machine, AC #7 on a Mac |
| 10  | Scope | Linux only | Windows would be its own story if ever wanted; unsupported platforms refuse at startup (from issue) |
| 11  | Coverage | Both overnight flows (implementation and verification) share the keep-awake behavior | Both orchestrators get Linux support from this story (from issue) |
| 12  | Website | Update `index.html` in the same change | The prerequisites card documents the overnight keep-awake as macOS-only today (from issue) |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/caffeinate.ts`
- `.agents/skills/yaawn-implement-plan/scripts/keep-awake.ts`
- `.agents/skills/yaawn-implement-plan/scripts/keep-awake.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/yaawn-glossary.md`
- `index.html`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/caffeinate.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/keep-awake.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/keep-awake.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/yaawn-glossary.md`

### LLM Plan

1. **[Overnight implementation orchestration]** Rename `caffeinate.ts` to `keep-awake.ts` and make it platform-neutral — `keepAwakeWhileRunning()` dispatches on `process.platform`: darwin spawns `caffeinate -ims -w <pid>` exactly as today (unref'd, stdio ignored); linux spawns `systemd-inhibit --what=sleep:idle --who=yaawn --why=<reason> sleep infinity` detached and unref'd — `keep-awake.ts`
2. **[Overnight implementation orchestration]** In the same module, register a process exit handler that kills the Linux inhibitor child, so a finished run and Ctrl+C both release the inhibition (AC #6) — `keep-awake.ts`
3. **[Overnight implementation orchestration]** Add the run-start guard to the same module: check the platform's tool (`which caffeinate` on darwin, `which systemd-inhibit` on linux); a missing tool or an unsupported platform (e.g. win32) stops the run before any session launches with a clear explanation (AC #5); spawn tools with argument arrays only, never a shell — `keep-awake.ts`
4. **[Overnight implementation orchestration]** Make `printWalkAwayBanner()` name the platform: macOS keeps "The Mac stays awake until the run ends." byte-identical; Linux says the machine stays awake (e.g. "This Linux machine stays awake until the run ends."); the "Plug it in" lines stay on all platforms (AC #3) — `keep-awake.ts`
5. **[Overnight implementation orchestration]** Update the import sites to the renamed module and make the `parallel.ts` preflight tool check platform-aware with a platform-correct failure message — `overnight.ts`, `parallel.ts`
6. **[Overnight verification orchestration]** Update verify's `overnight.ts`: import the renamed module via the existing cross-domain relative path and make its preflight tool check platform-aware — `overnight.ts`
7. **[Overnight implementation orchestration]** Add `keep-awake.test.ts` (vitest): the platform dispatch, the exact spawn arguments per platform, the missing-tool/unsupported-platform refusal, and the per-platform banner wording (the Linux banner never claims "Mac") — `keep-awake.test.ts`
8. **[Docs/website]** Update both SKILL.md files (frontmatter descriptions, the caffeinate notes, the preflight descriptions, the AC-power note), reword the "Overnight run" entry in the yaawn glossary to "Kept awake with `caffeinate` on macOS and `systemd-inhibit` on Linux (macOS: AC power only).", and update the `index.html` prerequisites card from "macOS caffeinate" to cover Linux `systemd-inhibit` — `SKILL.md` (implement and verify), `yaawn-glossary.md`, `index.html`
9. **[Packaging]** Apply every script, skill, and glossary change identically under `packages/workflow/agents/` (dual-copy rule) and verify the trees are in sync with `diff -r` — the `packages/workflow/agents/` mirrors listed above
10. **[Manual checks]** Record the hardware acceptance criteria as manual checks in the progress log — they cannot run in CI: on a plugged-in Linux machine, start a run, leave it untouched and close the lid (AC #1, #2); end or stop the run and confirm the machine sleeps again (AC #6); on a machine without `systemd-inhibit`, confirm the run refuses at startup with a clear explanation (AC #5); on a Mac, confirm the behavior is unchanged (AC #7)
