<!-- Who and Why. Talk about this during Refinement. -->

As a developer setting up yaawn in my project, I want the install terminal to greet me with the owl mascot — blinking with a welcome message before the questionnaire, reading while I type, sitting and blinking while the install runs, in love when it completes, and shocked when it fails — so that the workflow's first impression feels warm, polished, and on-brand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am running the installer for the first time
  - [ ] **When** the welcome screen appears before the first question
    - [ ] **then** I see the owl blinking — eyes opening and closing — alongside the welcome message
- [ ] **Given** I am answering an install question
  - [ ] **When** I type my answer
    - [ ] **then** the owl plays the reading animation — eyes looking left and right
- [ ] **Given** the install is running
  - [ ] **When** the waiting screen appears
    - [ ] **then** the owl sits and blinks — eyes opening and closing — without wing flapping
- [ ] **Given** the installation has completed
  - [ ] **When** the completion screen appears
    - [ ] **then** the owl shows the in-love face
- [ ] **Given** the installation has failed
  - [ ] **When** the failure screen appears
    - [ ] **then** the owl shows the shocked face
- [ ] **Given** I prefer reduced motion
  - [ ] **When** the installer runs
    - [ ] **then** the owl shows a static frame — no blinking, no reading animation
- [ ] **Given** the owl animation is on screen
  - [ ] **When** an install question appears
    - [ ] **then** the question appears and works exactly as before — the animation never blocks, garbles, or replaces it

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the terminal screen as a stage with two zones: a fixed spotlight at the top where the owl lives, and the rest of the screen where the installer's questions and messages appear. The owl is a small animated character drawn in that top spotlight. It blinks while the welcome screen shows, switches to a "reading" pose when you start typing, sits and blinks while the install runs, and shows a happy or shocked face at the end.

#### How it works

The owl is a new component in the display layer (`owl.ts`). It owns six hand-drawn frames (taken from `owl.md` at the repo root), a small state machine, and an animation loop. When the installer starts, it reserves the top rows of the terminal as a permanent region using scroll margins — everything the installer prints below scrolls normally, and the owl stays put. A passive listener on stdin watches for the first keystroke to switch from blinking to reading.

The `Renderer` creates the owl and drives it through the install lifecycle: `intro` starts it blinking, `installing` switches it to waiting, and `installSummary` tears it down with the final face (love on success, shocked on failure). A new `dispose` method on the `Ui` interface is the single teardown point — it's idempotent and handles cancellation (no face) and errors (shocked face).

#### Static mode

When the terminal is in screen-reader mode (`ACCESSIBLE` env var) or a dumb terminal (`TERM=dumb`), the owl prints one static frame and skips the region, timers, and animation entirely. No dedicated reduced-motion setting is needed.

#### Files

| File | What changes |
| --- | --- |
| `packages/workflow/cli/src/display/owl.ts` | New: owl component — frames, state machine, region setup, animation loop, keystroke listener, resize handler, teardown |
| `packages/workflow/cli/src/display/renderer.ts` | Wire the owl in: construct it, start on intro, switch to waiting, tear down on summary, add `dispose` |
| `packages/workflow/cli/src/cli/session.ts` | Add `dispose` to the `Ui` Pick |
| `packages/workflow/cli/src/cli/run.ts` | Pass stdin and env through the `createUi` factory |
| `packages/workflow/cli/src/cli/install.ts` | Wrap the flow in try/catch; call `ui.dispose` on errors and cancellation |
| `packages/workflow/cli/src/display/owl.test.ts` | New: unit tests for state machine, frames, static mode, region sequences, keystroke transition, resize, failure faces |
| `packages/workflow/cli/src/cli/run.test.ts` | Update integration tests: pass input/env to harness, run with `ACCESSIBLE=1`, assert owl frames appear |

#### Architecture

```mermaid
flowchart TD
    A[Installer starts] --> B[Renderer.intro]
    B --> C[Owl: blinking in top region]
    C --> D{First keystroke?}
    D -->|Yes| E[Owl: reading animation]
    E --> F[Renderer.installing]
    F --> G[Owl: sitting and blinking]
    G --> H[Renderer.installSummary]
    H --> I{Success?}
    I -->|Yes| J[Owl: love face, teardown]
    I -->|No| K[Owl: shocked face, teardown]
    L[Error / Ctrl+C] --> M[ui.dispose — shocked or no face]
    N[ACCESSIBLE or TERM=dumb] --> O[Static frame, no region, no timers]
```

#### Testing

Unit tests cover the state machine, frames, static mode, region sequences, keystroke transition, resize, and failure faces — all with fake timers and fake streams. Integration tests run with `ACCESSIBLE=1` so the owl is static and output is deterministic. A manual UI test verifies all five moments, static mode, narrow/short terminals, resize, and Ctrl+C.

### Open Questions

| #   | Questions                                                                | Owner                                         | Answer                                                                                                                       |
| --- | ------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Has acceptance criterion 6 (reduced motion) been removed from issue #82? | @markusfalk                                   | Yes — criterion 6 removed from the issue; static frame handled via ACCESSIBLE/TERM=dumb |
| 2   | How to detect a reduced-motion preference in a terminal?                 | /yaawn-grill-design during /yaawn-create-plan | Via clack's ACCESSIBLE env var and TERM=dumb; no dedicated setting; criterion 6 removed from the issue by the developer       |

### Design Decisions

| #   | Decision           | Choice                                                                         | Rationale                                                                                                                                                                                                                                                            |
| --- | ------------------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy   | Ship directly (no flag)                                                        | The change is additive and contained to the display layer plus cli wiring; no feature-flag infrastructure exists in the CLI; rollback is a revert + republish                                                                                                       |
| 2   | Domain access      | display owns the owl; cli drives it through the Ui interface                   | The owl is a display component (owl.ts behind Renderer); cli only wires stdin/env into the factory and calls dispose on exit paths; wizard, config, link, sync untouched; no new cross-domain edges                                                                    |
| 3   | Architecture       | Persistent top region (DECSTBM scroll margins)                                 | The owl is drawn by our own code in a reserved area at the top of the screen; clack renders below it inside the scroll region, untouched, and the wizard module does not change; a left region was rejected (DECLRMM is spottily supported and breaks clack's line-width math) |
| 4   | Interface          | Ui Pick gains dispose; the createUi factory passes stdin and env; Prompts unchanged | The Renderer constructs the owl from the output stream, input stream, and env; the Ui seam stays a Pick of Renderer methods                                                                                                                                          |
| 5   | State machine      | blinking → reading → waiting → love/shocked                                    | Blinking from the welcome screen until the first keystroke; reading (eyes alternate ~600ms) while the questionnaire runs; sitting and blinking (no wing flap) while the install runs; in love on completion, shocked on failure                                        |
| 6   | Transition         | On first keystroke                                                             | The owl blinks until the user starts typing the first answer (passive keypress listener on stdin while a prompt is active); no artificial welcome beat                                                                                                               |
| 7   | Static mode        | ACCESSIBLE or TERM=dumb → one static frame, no region, no timers               | Respects clack's screen-reader mode and dumb terminals; the dedicated reduced-motion setting is dropped and criterion 6 is removed from the issue                                                                                                                  |
| 8   | Failure paths      | Shocked on any failure; Ctrl+C → teardown with no face                         | Success → love + teardown; summary failure → shocked + teardown; an escaped error → shocked face drawn before the guard prints the error line; cancellation → teardown only, exit 130; resize → re-assert the region and redraw; very short terminals → static fallback; mode menu and uninstall show no owl |
| 9   | Verification       | Unit tests + existing suite + manual UI test                                   | Unit tests for the state machine, frames, static mode, region sequences, keystroke transition; the existing suite proves the questions work exactly as before; the manual UI test covers the five moments and edge cases                                            |
| 10  | Goal               | The install terminal shows the owl mascot at five moments                      | Blinking welcome, reading while typing, sitting and blinking while the install runs, in love on completion, shocked on failure (from issue)                                                                                                                          |
| 11  | Acceptance criteria | Six criteria                                                                  | The five moments and questions that work exactly as before; the reduced-motion criterion is removed from the issue by the developer (from issue, updated)                                                                                                             |
| 12  | Scope              | All five moments in one story                                                  | They fit in one sprint; no split (from issue)                                                                                                                                                                                                                        |
| 13  | Edge cases         | Shocked owl on failure; no wing flapping while waiting; static frame in ACCESSIBLE/TERM=dumb | Surfaced and settled during the concept challenge; the reduced-motion criterion is removed (from issue, updated)                                                                                                                                                    |
| 14  | Alternatives       | The animated owl over a static owl or a text-only intro                        | The brand already moves on the website (from issue)                                                                                                                                                                                                                  |

### Files to Change

- `packages/workflow/cli/src/display/owl.ts`
- `packages/workflow/cli/src/display/owl.test.ts`
- `packages/workflow/cli/src/display/renderer.ts`
- `packages/workflow/cli/src/cli/session.ts`
- `packages/workflow/cli/src/cli/run.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/cli/src/cli/run.test.ts`

### LLM Plan

1. **[display]** Create the owl component: the six frames as constants, referenced from owl.md (the repo-root owl frame reference) by pose name — Sitting / eyes open, Sitting / eyes closed, Reading / eyes left, Reading / eyes right, Sitting / in love, Sitting / shocked — always refer to owl.md for frame references, not the website; the state machine (blinking → reading → waiting → love/shocked); static detection (clack's ACCESSIBLE env var, TERM=dumb, unknown terminal size); the region setup (clear the visible screen with scrollback preserved, draw the owl at the top rows at column 0, set DECSTBM scroll margins below it with one blank row between); the animation loop (blink: eyes open alternating with eyes closed, closed ~150ms every 2.5-5s randomized; reading: eyes left alternating with eyes right every ~600ms; waiting: the same blink, no wings-spread frame); the first-keystroke listener on stdin (passive, attached while the owl runs, removed on teardown); the resize handler (re-assert the region and redraw the owl); and the idempotent teardown (draw the final face when given, reset the margins, clear the owl rows when no face). Paint the owl with the Palette brand color (plain when NO_COLOR or no color support). — `packages/workflow/cli/src/display/owl.ts`

2. **[display]** Wire the owl into the Renderer: construct it from the output stream, input stream, and env; `intro` starts it (blinking) after printing the welcome block; `installing` switches it to waiting; `installSummary` tears it down with the final face (love on success, shocked on failure) before the summary prints, so the summary scrolls with normal full-screen scrolling into the terminal's scrollback; add `dispose(finalFace?)` as the idempotent teardown (no face on cancellation). In static mode, `intro` prints the normal frame once and `installSummary` prints the final face inline — no region, no timers. — `packages/workflow/cli/src/display/renderer.ts`

3. **[cli]** Extend the Ui seam: add `dispose` to the Ui Pick in session.ts; pass stdin and env through the createUi factory in run.ts into the Renderer. The Prompts interface and the wizard do not change. — `packages/workflow/cli/src/cli/session.ts`, `packages/workflow/cli/src/cli/run.ts`

4. **[cli]** In Installer.run, wrap the post-intro flow in try/catch: on a thrown error, call `ui.dispose(...)` — no face when the error is a Ctrl+C prompt cancellation, the shocked face otherwise — and rethrow. Cancellation tears down with no face (the guard prints 'Install cancelled.', exit 130); an escaped error draws the shocked face before the guard prints the error line. The success and summary-failure paths tear down inside installSummary. — `packages/workflow/cli/src/cli/install.ts`

5. **[display]** Add the owl's unit tests: the state machine and frames; static mode (ACCESSIBLE/TERM=dumb → one frame, no timers, no region); the region setup/teardown sequences on a fake stream; the keystroke transition; the resize handler; the failure-path faces. Fake timers and fake streams; no real terminal. — `packages/workflow/cli/src/display/owl.test.ts`

6. **[cli]** Update the integration tests: the Harness's createUi receives the input stream and env and passes them to ScriptedRenderer; run the integration tests with ACCESSIBLE=1 in the env so the owl is static and the output deterministic; assert the owl frames appear at the welcome and summary moments; keep the existing prompt-answering assertions (criterion 7: the questions appear and work exactly as before). — `packages/workflow/cli/src/cli/run.test.ts`

7. **[manual]** Manual UI test (the Definition of Done's manual ui test, specific to this issue): build the installer and run it from a scratch project (the README's Development section describes the local run); verify the five moments (blinking welcome, reading while typing, sitting and blinking while installing, in love on completion, shocked on failure), static mode (ACCESSIBLE=1), a narrow and a very short terminal, a resize during the questionnaire, and Ctrl+C (clean teardown, exit 130). — manual (no file)
