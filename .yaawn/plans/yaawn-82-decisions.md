# Decisions: #82 — Animate the owl mascot in the install terminal

## Decisions

- Persona: Developer — The person running the installer; the website's setup flow has every teammate run it and past stories use "developer" (from issue)
- Goal: The install terminal shows the owl mascot at five moments — Blinking welcome, reading while typing, sitting and blinking while the install runs, in love on completion, shocked on failure (from issue)
- Benefit: The workflow's first impression feels warm, polished, and on-brand — The need is the feeling, not the owl (from issue)
- Acceptance criteria: Seven criteria — The five moments, a static frame for reduced motion, and questions that appear and work exactly as before (from issue)
- Value type: Market — A distinctive, memorable brand moment at the product's front door (from issue)
- Alternatives: The animated owl over a static owl or a text-only intro — The brand already moves on the website (from issue)
- Scope: All five moments in one story — They fit in one sprint; no split (from issue)
- Edge cases: Reduced motion shows a static frame; shocked owl on failure; no wing flapping while waiting — Surfaced and settled during the concept challenge (from issue)
- Drawbacks: Contained — The owl lives in the installer's display, away from the questions (from issue)

## Open questions

- How to detect a reduced-motion preference in a terminal — owner: /yaawn-grill-design during /yaawn-create-plan (from issue)
## Facts: Domain
- Contexts in packages/workflow/cli/src: cli (orchestration: run/Dispatcher, Installer, Uninstaller, session, args, errors, exit-codes, terminal), config (loadConfig, Messages/fill, settings.brandColor, wizard.json schema, agents, paths, tasks), display (Renderer, Palette, sanitize, report types), wizard (buildWizard, Section, runWizard/PromptSession, Prompts + clackPrompts), link (agent symlinks/memory blocks), sync (file plans/apply). link and sync are untouched by this issue.
- Owning module per part: the owl component (ASCII frames + animation) belongs in display (new display/owl.ts, exported from display/index.ts) — the decision log already says "the owl lives in the installer's display". Moments 1/3/4/5 render inside Renderer methods (display/renderer.ts). Moment 2 (reading while typing) is asked by the wizard, so the per-question decoration lives in wizard/prompts.ts (PromptSession) or in a Prompts wrapper in cli.
- Public APIs: display/index.ts exports Renderer, Output, MODE_INSTALL/MODE_UNINSTALL, ReportCollector, InstallSummary/Mode/ReportLine/Reporter/UninstallReport/UninstallSummary, sanitize. wizard/index.ts exports buildWizard, readSeededFiles, runWizard, clackPrompts, Prompts, PromptContext, RunOptions, SelectChoice/CheckboxChoice, Section, Wizard, WizardResult, items helpers. cli/index.ts exports run/RunDeps, Installer, Uninstaller, InstallReport, Session/Ui/WizardPrompts types, parseArgs/Options, error helpers, exit codes, resolvePackageRoot/resolveProjectRoot, isInteractive, helpText/versionText. config/index.ts exports loadConfig/createConfig/Config, fill/Messages/MessageKey, agents, settings, tasks, wizard kinds, contain.
- Dependency directions today: cli → config, display, wizard, link, sync (cli is the top). display → config (renderer.ts imports fill, Messages). wizard → config and display (prompts.ts imports sanitize). link → config. sync → config. Nothing imports cli; display does not import wizard.
- Cross-domain access needed: wizard importing owl frames/decorator from display is consistent with the existing wizard → display edge (sanitize). Renderer needs no new imports for moments 1/3/4/5. Reduced-motion detection is open question #1 in the issue; Palette (display/palette.ts) already reads env (NO_COLOR/FORCE_COLOR/TERM) — precedent for env-based detection, or a new RunDeps flag.
- Five moments, exact call sites:
  1. Blinking welcome: Renderer.intro(version) — display/renderer.ts:48, called from Installer.run() — cli/install.ts:47 (ui.intro(this.session.version)).
  2. Reading while typing: PromptSession.ask/askAgent/askLanguages/askItems — wizard/prompts.ts:155-200, driven by runWizard (wizard/prompts.ts:151) from Installer.run() — cli/install.ts:49. Seam: Prompts interface (wizard/prompts.ts:27) injected as RunDeps.prompts (cli/run.ts:31), default clackPrompts (wizard/prompts.ts:88).
  3. Sitting+blinking during install: Renderer.installing(task) — display/renderer.ts:75 (clack spinner), called from Installer.run() — cli/install.ts:53. ReportCollector (display/report.ts) exists because lines printed during the spinner garble it — the owl faces the same constraint.
  4. In love on completion: Renderer.installSummary(summary) → outro — display/renderer.ts:100-113 and 57; called from Installer.run() — cli/install.ts:54-59; success = summary.failure undefined.
  5. Shocked on failure: same installSummary failure branch (log.error, display/renderer.ts:110-112); failures escaping the flow print via Dispatcher.guard → printError to stderr — cli/run.ts:158-176 (cli/errors.ts).
- Renderer injection: Ui type = Pick<Renderer, "intro"|"installing"|"installSummary"|"chooseMode"|"confirmUninstall"|"uninstalling"|"uninstallCancelled"|"nothingToRemove"|"uninstallSummary"> — cli/session.ts:7. RunDeps.createUi factory (cli/run.ts:33), default createRenderer → new Renderer(messages, brandColor, output) (cli/run.ts:88-90), wired into Session.ui in runChecked (cli/run.ts:74-81). Prompts injection: RunDeps.prompts (cli/run.ts:31) wrapped into WizardPrompts { prompts, context: { input: deps.stdin, output: deps.stdout } } (cli/run.ts:82-85), passed to Installer (cli/run.ts:130) and into runWizard via RunOptions (wizard/prompts.ts:147).
- Tests: cli/run.test.ts fakes the terminal with TextSink (Writable collecting text), ScriptedRenderer extends Renderer overriding chooseMode/confirmUninstall, acceptingPrompts/cancellingPrompts fake Prompts, Harness.run wires run() with TextSink stdout/stderr + createUi. wizard/wizard.test.ts uses ScriptedPrompts implements Prompts + discardingOutput() Writable passed as context.output. Other suites: config/config.test.ts, config/paths.test.ts, link/link.test.ts, sync/sync.test.ts, wizard/items.test.ts, wizard/section.test.ts. No display tests exist today — an owl component would add display/owl.test.ts.
- Website source of the frames: index.html:2185-2193 FRAMES = normal (◉,◉), blink (○,○), flap <(   )>, confused (☉,☉), shocked (x,x), readingLeft (.,.), readingRight (.⹁.); in-love is the footer logo (♥,♥) at index.html:1891-1895; reduced motion there is matchMedia("prefers-reduced-motion: reduce") (index.html:2203).
- sanitize() (display/sanitize.ts) strips VT control characters, so animated frames (cursor moves) must be written to the output stream directly, not through sanitize; the frames themselves are plain text and safe.
<!-- end Domain -->

## Decisions

- Rollout strategy: Ship directly — the change is additive and contained to the display layer plus the wizard's message building; no feature-flag mechanism exists in the CLI; rollback is a revert + republish; the reason is recorded in the plan
- Seam exploration: n/a — ship directly uses no flag

## Decisions

- Architecture: Persistent top region (DECSTBM scroll margins) — the owl is drawn by our own code in a reserved area at the top of the screen; clack renders below it inside the scroll region, untouched, and the wizard module does not change. A left region was rejected: left/right margins (DECLRMM) are spottily supported and break clack's line-width math (clack pre-wraps frames to the full terminal width; the terminal would re-wrap them at the margins, garbling prompts — criterion 7)
- Welcome-to-reading transition: On first keystroke — the owl blinks from the welcome screen until the user starts typing the first answer (passive keypress listener on stdin while a prompt is active; clack unaffected); no artificial welcome beat
- Owl state machine: blinking (welcome, until first keystroke) → reading (eyes alternate left/right on a timer while the questionnaire runs) → waiting (sits and blinks, no wing flap, while the install runs) → love (completion) / shocked (failure)
- Owl frames: Reuse the website's six frames verbatim — normal (◉,◉), blink (○,○), readingLeft (.,.), readingRight (.⹁.), love (♥,♥, the website footer logo), shocked (x,x); no flap or confused frames in the CLI
- Reduced motion: No dedicated env var — the owl goes static (one frame, no animation, no scroll region) when clack's ACCESSIBLE env var is set or TERM=dumb; the dedicated reduced-motion preference is dropped and acceptance criterion 6 is removed from the issue by the developer
- Region teardown: Before the summary prints — the final face (love/shocked) is drawn in the owl rows, the scroll margins are reset, and the summary renders with normal full-screen scrolling so the install log lands in the terminal's scrollback
- Screen takeover: The region setup clears the visible screen below the owl (scrollback preserved); the installer's content renders from below the owl inside the scroll region

## Open questions

- Has acceptance criterion 6 (reduced motion) been removed from issue #82? — owner: @markusfalk
- How to detect a reduced-motion preference in a terminal — owner: /yaawn-grill-design during /yaawn-create-plan (from issue) — answer: via clack's ACCESSIBLE env var and TERM=dumb; no dedicated setting, criterion 6 removed from the issue by the developer

## Decisions

- Domain ownership: display owns the owl (new display/owl.ts behind Renderer); cli only wires stdin/env into the Renderer factory (run.ts) and calls ui.dispose() in a finally (install.ts); wizard, config, link, sync untouched; the Ui Pick gains dispose; no new cross-domain edges
- Failure paths: Shocked face on any failure — success → love + teardown; summary failure branch → shocked + teardown; unexpected error escaping the flow → shocked face drawn by the finally before the guard prints the error line; Ctrl+C → teardown with no face, 'Install cancelled.', exit 130; terminal resize → re-assert the scroll region and redraw the owl; very short terminals (< ~12 rows) or unknown size → static inline fallback, no region; mode menu and uninstall flow → no owl (it starts at the install intro)
- Verification: Unit tests for the owl (state machine, frames, static mode, region setup/teardown sequences on a fake stream, keystroke transition) + the existing suite for criterion 7 + the manual UI test (five moments, static mode, narrow/short terminal, resize, Ctrl+C) + typecheck/lint/test/build
- Security (A10): The owl's timers and the scroll region are torn down on every exit path — installSummary on success/failure, a finally in Installer.run for cancellation and escaped errors, and an idempotent dispose; no timer outlives the run
- Security (A05): The owl frames are compile-time constants (no user or config input reaches them); the region/animation escape sequences are written directly to the output stream, never through sanitize (which strips VT control characters); the frames themselves are plain text

## Decisions

- Owl color: Painted with the existing Palette brand color (the website's owl is the brand blue); plain text when NO_COLOR is set or the terminal has no color support (bulk)
- Animation timings: Match the website — blink: eyes closed ~150ms every 2.5-5s (randomized); reading: eyes alternate left/right every ~600ms; waiting: the same blink as the welcome (bulk)
- Owl position: Top-left of the reserved area (column 0), one blank row between the owl and the installer's content (bulk)
- Static-mode moments: In static mode (ACCESSIBLE or TERM=dumb) the owl prints once with the intro (normal frame) and the final face (love/shocked) with the summary — no per-question owl, no scroll region, no timers (bulk)

## Decisions

- Docs: README and website unchanged — the developer decided the owl needs no documentation in either; the README's behavior description stays accurate and the website's Installation section documents the commands, not the terminal screens
- Frames location: TS constants in display/owl.ts, duplicated from the website's JavaScript — no build step, no config schema change; the website and the CLI each keep their own copy of the brand asset
- Acceptance criteria: Six criteria — the five moments and questions that work exactly as before; the reduced-motion criterion is removed from the issue by the developer (supersedes the issue's seven-criteria row)

## Decisions

- Dispose call shape: Installer.run wraps the post-intro flow in try/catch — on a thrown error, `ui.dispose(...)` with no face when the error is a Ctrl+C prompt cancellation and with the shocked face otherwise, then rethrow; installSummary tears down on the success and summary-failure paths; dispose is idempotent (a no-op once torn down)

## Decisions

- Frame references: owl.md (repo root) is the canonical frame reference for the CLI — step 1 takes the six poses from owl.md by name (Sitting / eyes open, Sitting / eyes closed, Reading / eyes left, Reading / eyes right, Sitting / in love, Sitting / shocked), never from the website; the blink frame is owl.md's "eyes closed" (‿,‿), which differs from the website's blink glyph (○,○) — supersedes the website-verbatim source of the earlier Owl frames entry (the other five glyphs are identical); the frames stay TS constants in owl.ts
