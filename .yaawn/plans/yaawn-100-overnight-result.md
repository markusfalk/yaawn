--- summary

#100 done
tokens:
- overnight-session-1:
  - main agent: 602K input (550.2K cached), 4.2K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-2:
  - main agent: 727.3K input (670.6K cached), 10.6K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-3:
  - main agent: 472.7K input (427.2K cached), 7.5K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-4:
  - main agent: 1.3M input (1.2M cached), 14.4K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-5:
  - main agent: 683.4K input (638.3K cached), 6.4K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-6:
  - main agent: 573.5K input (529.4K cached), 9.1K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-7:
  - main agent: 351.2K input (320.3K cached), 2.8K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-8:
  - main agent: 235.3K input (209.9K cached), 1.4K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-9:
  - main agent: 308.3K input (277K cached), 2.1K output
  - subagents: 0 input (0 cached), 0 output
- summarize:
  - main agent: 154.9K input (127.9K cached), 2.8K output
  - subagents: 0 input (0 cached), 0 output
- review-1:
  - main agent: 513.1K input (432.4K cached), 7K output
  - subagents: 0 input (0 cached), 0 output
- review-2:
  - main agent: 728K input (661.9K cached), 6.3K output
  - subagents: 0 input (0 cached), 0 output
- total:
  - main agent: 6.6M input (6M cached), 74.7K output
  - subagents: 0 input (0 cached), 0 output

# Summary: #100 — Verification opens a pull request only when setup enabled it

## The short version

Think of a light switch that gets installed during setup. Setup now asks one new yes/no question: "should verification open a pull request?" The answer is yes unless you change it. Setup writes the answer into a small settings file, `.yaawn/yaawn-settings.json`. Later, when verification finishes, it checks that switch before it opens a pull request.

## Why

Before this change, a passing verification always opened a pull request. Some projects do not want that. Now each project chooses once, at setup, and verification follows that choice.

## What changed

### 1. Setup asks a new question

- `packages/workflow/config/wizard.json` has a new question, "Pull Request After Verification", with the answers Yes and No. Yes is the default. The question comes right after the verification commands question. The help text explains it and names `.yaawn/yaawn-settings.json`.
- The setup wizard is the step-by-step question flow. Until now it allowed only one pick-one-answer question: the agent choice. The installer code (`packages/workflow/cli/src/config/wizard.ts`, `wizard/build.ts`, `wizard/wizard.ts`, `wizard/prompts.ts`) now allows more than one. Each such question remembers its own previous answer. When you run setup again, it shows the answer you saved last time.

### 2. Setup saves the answer

- `packages/workflow/cli/src/config/agents.ts` now treats the settings file as a small document with two keys: `agent` and `verificationOpensPullRequest`.
- Saving one key keeps the other one. Each save is atomic: the file is written in full or not changed at all.
- Reads are capped at 64 KiB. Only allowed values are kept. Unknown keys and bad values are dropped.
- `packages/workflow/cli/src/cli/install.ts` saves the pull request choice right after it saves the agent choice.

### 3. Verification checks the switch

- New file `scripts/settings.ts` in the verify skill reads the setting. It reads from the **main copy** of the repo. The main copy is the original checkout, not the extra working folder made for one issue. The settings file is gitignored, so it usually exists only there.
- It "fails closed". That means: if anything is unclear, the answer is **off**. A missing file, broken JSON, a file over 64 KiB, or a value that is not a plain `true` all count as off. Only an explicit `true` turns it on. This also covers projects set up before this feature existed.
- In `scripts/verify.ts`, the `finish` step now does this:
  - **On:** same as before. It opens a pull request, or reports the one that is already open, so you never get a duplicate.
  - **Off:** it opens no pull request. It prints that pull request creation is not enabled, and that you can turn it on by re-running `npx @yaawn/workflow`.
  - **Either way:** it still removes the workflow labels and still offers to clean up the working folder.

### 4. Tests

- Installer tests (`config.test.ts`, `wizard.test.ts`, `run.test.ts`) cover the new question, saving and re-reading both keys, keeping one key when the other is saved, and dropping bad values.
- Verify tests: the new `settings.test.ts` covers the whole "fails closed" list and finding the main copy. `verify.test.ts` covers finish with the switch on, off, and missing.
- Tests were **not run** during the overnight run. `/yaawn-verify-executed-plan` runs them.

### 5. Docs and copies

- The verify skill's `SKILL.md` now says a pull request is opened only when the setting is explicitly `true`.
- The verify skill lives in two copies. All changed files were copied from `packages/workflow/agents/skills/yaawn-verify-executed-plan/` to `.agents/skills/yaawn-verify-executed-plan/`. A `diff -r` showed only the expected non-yaawn skill differences.
- `packages/workflow/README.md` lists the new setup question. It notes that older setups have no saved choice, so they stay off until you re-run `npx @yaawn/workflow`.
- `index.html` now says verification gives a pull request only when the project enabled it.

## Key decisions from the plan

- **No feature flag.** The new setting is the switch, and it is off for existing setups.
- **One shared contract.** The installer writes `.yaawn/yaawn-settings.json`. The verify skill only reads it.
- **Read from the main copy**, because that is where the gitignored file lives.
- **Only pull request creation is gated.** Everything else in finishing works as before.

## Files changed

Changed: `index.html`, `packages/workflow/README.md`, `packages/workflow/config/wizard.json`, `packages/workflow/cli/src/cli/install.ts`, `packages/workflow/cli/src/cli/run.test.ts`, `packages/workflow/cli/src/config/agents.ts`, `packages/workflow/cli/src/config/config.ts`, `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/config/index.ts`, `packages/workflow/cli/src/config/wizard.ts`, `packages/workflow/cli/src/wizard/build.ts`, `packages/workflow/cli/src/wizard/index.ts`, `packages/workflow/cli/src/wizard/prompts.ts`, `packages/workflow/cli/src/wizard/wizard.ts`, `packages/workflow/cli/src/wizard/wizard.test.ts`, and in both copies of the verify skill: `SKILL.md`, `scripts/verify.ts`, `scripts/verify.test.ts`.

New: `scripts/settings.ts` and `scripts/settings.test.ts` in both copies of the verify skill.

## Manual checks

- manual ui test (Definition of Done) — run `npx @yaawn/workflow` and check the new "Pull Request After Verification" question shows default Yes, re-running setup preselects the saved choice, and the help text reads well.
### Review

# Review: #100

## Verdict

blocking: 0
findings: 0

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The reviewed changes in this chunk align with the #100 LLM plan scope and design decisions, including fail-closed settings handling, gated pull-request creation, mirrored skill payload updates, and matching docs updates. No clean-code or OWASP issues were identified in the listed chunk files.
- Chunk 2 of 2: The reviewed chunk implements the planned wizard-side changes for the new pull-request toggle consistently across config parsing, wizard building, prompting, result modeling, and tests. I found no blocking or non-blocking issues in the listed chunk files against the implementation-plan, clean-code, and OWASP-security review axes.

## Findings

No findings.

run result: all 1 targets done
run tokens:
- main agent: 6.6M input (6M cached), 74.7K output
- subagents: 0 input (0 cached), 0 output

worktree: /Users/markusfalk/projects/yaawn/yaawn-100-verification-opens-a-pull-request-only-w

branch: yaawn/100
