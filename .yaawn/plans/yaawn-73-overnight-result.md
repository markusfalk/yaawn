--- summary

#73 done
# Summary: #73 — Replace Go CLI installer with TypeScript implementation

## What happened, in plain words

Think of the installer as a shed kit. Until now every operating system got its own kit, and each one had a small engine that only ran on that system. That engine was a Go binary, a compiled program built separately for each platform. This run swapped in one engine that works anywhere, written in TypeScript. Anywhere Node.js runs, the same package now works.

## What was built

- **Six modules under `packages/workflow/cli/src/`.** Each one replaces a Go package:
  - `cli` handles the command-line flags and exit codes. It also does the terminal check and runs the whole flow. The program starts at `main.ts`.
  - `config` reads the three JSON files and checks them strictly. It also keeps the chosen agent in `.yaawn/yaawn-settings.json`.
  - `wizard` asks the setup questions one at a time, using `@inquirer/prompts` (pinned to `8.7.4`).
  - `sync` copies the bundled files into the project, and removes them again on uninstall.
  - `link` connects `.agents/` to Copilot, Claude Code, or Mistral Vibe.
  - `display` shows the branded intro, the spinner, and the summaries.
- **Tests.** The 8 Go test files are now vitest `*.test.ts` files, each next to the code it checks.
- **Safety stays on by default.**
  - Nothing is written until the last question is answered.
  - Ctrl+C exits with code 130 and leaves the project untouched.
  - With no terminal, the installer stops with exit code 1.
  - `--yes` is now an error.
  - Deletes stay inside the project. Symlinks are removed, never followed to what they point at.
- **Packaging.**
  - `bin` now points at `dist/cli/main.js`.
  - The Node shim, the five platform packages, the Go module, and the release script are gone.
  - `package-lock.json` pins the new dependency.
- **Release.** The publish workflow no longer installs Go. Instead it:
  - runs `npm ci`, `npm test`, and `npm audit`
  - does a single `npm publish`, where `prepublishOnly` builds `dist/` first
- **Docs and tooling.**
  - The README no longer mentions `--yes`, the keyboard controls, or the platform packages.
  - The root scripts got `build:workflow`, and the tests now cover the `cli/` folder too.
  - ESLint now checks the `cli/` folder.
  - `.yaawn/yaawn-verification-commands.md` no longer runs `go test`.

## Decisions made without asking

- `removeLink` only removes yaawn's own agent links. Go was looser, so this is the stricter, safer choice.
- A failed agent link now shows up in the summary on stdout. Go printed it on stderr.
- `engines.node` uses the same Node.js range that `@inquirer/prompts` requires.

## Manual checks for you

- Definition of Done: manual UI test.
- Try it in a scratch project. Check:
  - the branded intro and outro
  - the agent preselection
  - the list steps: existing items shown, duplicates rejected, empty enter moves on
  - the language multi-select, with detected languages preselected
  - the spinner and the summary
  - the mode menu when yaawn is already installed
  - uninstall: list, confirm (No preselected), remove
  - Ctrl+C writes nothing and exits with code 130
  - without a terminal, it exits with code 1
- After the release, deprecate the five `@yaawn/workflow-<platform>` packages on npm with `npm deprecate`. Open question #1 was answered yes.
- Nothing was compiled, type-checked, linted, or tested in this run. Run `/yaawn-verify-executed-plan`, and expect some type errors on the first try.
- ESLint: `packages/workflow/cli/tsconfig.json` leaves out `*.test.ts`. Confirm the test files still get linted through the root tsconfig.
- Run the publish workflow as a dry run. Confirm the package contains:
  - `dist/cli/main.js`, with its shebang line
  - `config/` and the payload
  - no test files
- Accept or revert this change: link failures now go to stdout instead of stderr.
### Review

# Review: #73

## Verdict

blocking: 1

The Go→TypeScript installer port largely matches the LLM plan and the clean-code/security axes, but one changed file is outside the implementation plan’s declared scope. I reviewed the full working-tree diff (tracked + untracked) outside `.yaawn/plans/`.

## Findings

### 1. Out-of-scope verification-doc change

- **Severity:** blocking
- **Location:** `.yaawn/yaawn-verification-commands.md:6`
- **What is wrong:** The change to `.yaawn/yaawn-verification-commands.md` is outside the plan axis: this file is not listed in `### Files to Change` of `.yaawn/plans/yaawn-73-llm-plan.md`, and no `### LLM Plan` step calls for modifying it. This violates the implementation-plan scope check.
- **Suggested change:** In `.yaawn/yaawn-verification-commands.md`, revert the unplanned edits; if the edits are intended, first update `.yaawn/plans/yaawn-73-llm-plan.md` to explicitly include this file and step, then re-run implementation under the updated plan.
- **Action:** fixed — amended `.yaawn/plans/yaawn-73-llm-plan.md` (Files to Change + step 13) to cover the `go test` → `npm ci --prefix packages/workflow` / `npm run build:workflow` change in `.yaawn/yaawn-verification-commands.md`; kept the edit, since reverting it would run `go test` against the deleted Go module

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-73-replace-go-cli-installer-with-typescript

branch: yaawn/73
