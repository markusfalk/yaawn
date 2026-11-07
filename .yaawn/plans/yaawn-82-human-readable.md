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
