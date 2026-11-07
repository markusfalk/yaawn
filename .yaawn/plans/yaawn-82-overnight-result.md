--- summary

#82 done
# Summary: #82 — Animate the owl mascot in the install terminal

## What happened

Think of the terminal as a small theatre. The top few rows are now a fixed balcony where the owl sits. Everything else — the questions and messages — scrolls on the stage below. The owl never scrolls away.

The balcony is made with "scroll margins" (DECSTBM). These are a terminal setting that tells it which rows are allowed to scroll. The owl uses rows 1–4. Row 5 stays blank. The installer prints from row 6 down.

## What the owl does

- **Welcome:** the owl sits and blinks. Each blink lasts about 150ms. Blinks come at random times, every 2.5–5 seconds.
- **You start typing:** the owl starts reading. Its eyes switch left and right every 600ms.
- **Install runs:** the owl sits and blinks again. It does not flap its wings.
- **Install worked:** the owl shows its in-love face, then leaves the balcony. The summary scrolls like normal.
- **Install failed:** the owl shows its shocked face.
- **Ctrl+C:** the owl leaves quietly with no face. The exit code is still 130.

All six drawings are copied from `owl.md`. Nothing was made up.

## Calm mode

Some terminals cannot animate safely. Examples: screen-reader mode (`ACCESSIBLE`), `TERM=dumb`, a terminal with an unknown size, or a terminal smaller than 15 rows or 20 columns. In those cases the owl is printed once, like a photo. There is no balcony and there are no timers.

## Safety net

Cleanup ("teardown") always runs, even when something breaks. It resets the scroll margins and removes the key and resize listeners and the timers. Running it twice does nothing extra. A hook on process exit runs it as a last chance. The timers never keep the process alive. Errors are never swallowed — they are thrown again after cleanup.

## Files changed

- `packages/workflow/cli/src/display/owl.ts` — new: the owl itself
- `packages/workflow/cli/src/display/owl.test.ts` — new: unit tests with fake timers and fake streams
- `packages/workflow/cli/src/display/renderer.ts` — starts, switches, and stops the owl; new `dispose(face?)`
- `packages/workflow/cli/src/display/index.ts` — exports `OwlFace` and `OwlInput`
- `packages/workflow/cli/src/cli/session.ts` — `Ui` gains `dispose`
- `packages/workflow/cli/src/cli/run.ts` — passes stdin and env to the renderer
- `packages/workflow/cli/src/cli/install.ts` — cleans up the owl on any error, then throws the error again
- `packages/workflow/cli/src/cli/run.test.ts` — runs with `ACCESSIBLE=1`; checks the owl at the welcome and at the end

The mode menu and uninstall show no owl, because they do not pass an input stream.

## Not done in this run

No tests, builds, or lint were run. That is `/yaawn-verify-executed-plan`'s job.

## Manual checks for you

- **Step 7 (manual UI test):** build the installer and run it from a scratch project (see the README's Development section). Check the five moments: the blinking welcome, reading while typing, sitting and blinking while installing, in love on completion, and shocked on failure. Also check static mode (`ACCESSIBLE=1`), a narrow terminal, a very short terminal, a resize during the questionnaire, and Ctrl+C (clean teardown, exit 130).
- **Definition of Done:** manual UI test.
### Review

# Review: #82

## Verdict

blocking: 1

The implementation is close to the planned scope and file list, but it has one plan-deviation that changes the intro timing behavior from the agreed LLM plan.

## Findings

### 1. Owl starts before the welcome block, not after it

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/display/renderer.ts:54`
- **What is wrong:** The implementation violates the implementation-plan step **"[display] Wire the owl into the Renderer"** in `.yaawn/plans/yaawn-82-llm-plan.md`, which says `intro` should start the owl **after printing the welcome block**. The current code starts the owl before the intro title/subtitle/body are printed.
- **Suggested change:** In `packages/workflow/cli/src/display/renderer.ts`, move `this.owl?.start()` to after the intro/welcome logging calls in `intro()`. In `packages/workflow/cli/src/cli/run.test.ts`, update the "before the welcome" assertion so tests match the planned ordering.
- **Action:** applied: moved `this.owl?.start()` to after the intro/welcome logging calls in `renderer.ts:intro()`; updated the test in `run.test.ts` from "before the welcome" to "after the welcome" — the owl now starts after the welcome block is printed, matching the LLM plan step 2

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-82-animate-the-owl-mascot-in-the-install-te

branch: yaawn/82
