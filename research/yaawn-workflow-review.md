# yaawn workflow review

Date: 2026-11-25. Reviewed commit: `e279204` (`main`, clean working tree).

## Verdict

The shape of yaawn is right for its purpose: a five-step pipeline with file and issue handoffs, a new session per step, and scripts for everything mechanical or risky. That part is good enough to keep as it is.

The complexity problem is real, but it sits in a few places and most of it can be removed without dropping a feature:

1. **Every fact has four or five homes.** Skill docs, README, glossary, website and script messages all describe the same things by hand. Adding the `prototype` type and the Codex agent each left stale text behind.
2. **Metrics live in the issue branch.** That one choice forces scripts to commit and push, creates worktrees during refine, and adds ordering rules to verify.
3. **`/yaawn-implement` is three things at once:** the overnight orchestrator, the metrics library for all other steps, and a 7,800-word reference manual loaded into the launching session.
4. **The installer contains a second program** (the metrics report) and a runtime-validated config layer that nothing uses at runtime.
5. **Run artifacts are committed:** 50 of the repo's 54 MB tracked are `.yaawn/plans/`, mostly raw session transcripts.

There is also a short list of things that are wrong today and should be fixed before any restructuring. They are in [section 1.1](#11-wrong-today).

## Scope and method

- Read in full: all pipeline and shared docs, personas, instructions, ADRs, issue templates, both READMEs, the publish skill, and the earlier plan `research/yaawn-cleanup-plan.md` (2026-11-07).
- Code was audited in three parallel passes (installer CLI, `/yaawn-implement` scripts, shared lib plus verify and document scripts). Every finding in section 1.1 was then re-checked against the code by hand, unless it is marked "not re-checked".
- One finding was confirmed by running a throwaway test outside the repo (the retry-label bug). The project's own test suite was not run.
- Counts, shares and line estimates in sections 2 and 3 come from the three code passes and were spot-checked, not all re-derived.
- The earlier cleanup plan has mostly landed (`sync:self`, `lib/`, the split of the three large scripts, `yaawn-issue-writing.md`). Its agreed constraints are treated as settled here: `packages/workflow/agents/` stays the edited source, standalone `grill-*` and `write-*` stay allowed, breaking changes are fine before 1.0.

Path shorthands used below:

| Short | Full path |
| --- | --- |
| `agents/` | `packages/workflow/agents/` |
| `impl/` | `packages/workflow/agents/skills/yaawn-implement/scripts/` |
| `cli/` | `packages/workflow/cli/src/` |
| `pkg/` | `packages/workflow/` |

## Size at a glance

| Part | Files | Source lines | Test lines |
| --- | --- | --- | --- |
| Installer CLI (`cli/`) | 94 | 13,355 | 11,209 |
| `/yaawn-implement` scripts (`impl/`) | 67 | 9,072 | 8,112 |
| Shared lib (`agents/lib/`) | 32 | 2,866 | 2,135 |
| `/yaawn-verify` scripts | 6 | 1,000 | 1,870 |
| `/yaawn-document` scripts | 4 | 944 | 814 |
| `/yaawn-split-story` scripts | 2 | 155 | 107 |
| **TypeScript total** | **205** | **27,392** | **24,247** |

- Skill docs: 23 `SKILL.md` files, 34,386 words. `/yaawn-implement` alone is 7,787 words.
- Skill references and prompts: 26,448 words. Shared docs: 8,062 words. The glossary is 56 KB.
- The whole payload exists a second time in `.yaawn/` (200 files, about 34,000 lines), including 46 test and fixture files.
- `.yaawn/plans/`: 1,227 tracked files, 50 MB. It was 413 files on 2026-11-07 and grows by 270 to 500 files a week.

---

## 1. Inconsistencies and duplications

### 1.1 Wrong today

Ranked by impact. "Fix" is the smallest change that makes the statement true again.

| # | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| 1 | **A lane with a retried Codex session logs no sessions at all.** The retry label contains spaces (`"<label> retry <n>"`), the metrics parser only accepts `[A-Za-z0-9._-]`, and the reader swallows the error and returns an empty list. The report side expects the spaces. No test covers a retry label. | `impl/sessions.ts:153`, `impl/session-usage.ts:65`, `impl/metrics.ts:313` and `:379-381`, `:510-519`; `cli/metrics/names.ts:65`. Confirmed with a throwaway test on `parseLaneSessions`. | Accept the retry suffix in the label pattern, add a test. Longer term: one session-label table shared by writer and reader. |
| 2 | **Scripts commit and push, while the rules say agents never do.** Five call sites commit the metrics log; the push sends the whole branch (`HEAD`), not only the metrics commit, so local commits a developer has not pushed yet go with it. History has 30 `chore(yaawn): record …` commits. | Rule: `AGENTS.md` "Never commit, push, or rebase"; `/yaawn-implement` SKILL.md:3 and :46; `/yaawn-verify` SKILL.md:214; `/yaawn-refine` SKILL.md:27. Code: `impl/metrics-commit.ts:113` and `:167-175`; callers `impl/step-usage.ts:696`, `impl/parallel.ts:205`, `yaawn-document/scripts/save-plan.ts:478`, `yaawn-verify/scripts/pull-request.ts:186,189`. Only the recovery path checks that unpushed commits are metrics-only (`metrics-commit.ts:285-298`). | Decide the policy (see [3.3](#33-give-metrics-a-home-that-needs-no-choreography)). Until then: say it in `AGENTS.md` and the skill docs, and apply the metrics-only check to every push. |
| 3 | **Two pull-request gates exist only as prose.** `/yaawn-verify` tells the model to stop on prototypes and to block the pull request when an acceptance criterion has neither a test nor a manual check. The scripts check neither: `verify.ts finish` on a prototype issue would open a pull request. The criterion numbering already exists as code in the implement skill; verify asks the model to redo it by hand. | `/yaawn-verify` SKILL.md:31, :45, :86-106. `yaawn-verify/scripts/pull-request.ts:124` is a comment only; no `prototype` or acceptance-criteria code in `verify.ts`. Numbering: `impl/prompts.ts:21`. | Move both gates into `verify.ts preflight` and `finish`, reusing `numberedAcceptanceCriteria`. |
| 4 | **`tsx` is an undeclared, unpinned runtime dependency.** Every script runs as `npx tsx …` (24 call sites in skill docs, plus the lane spawn). `tsx` is in neither `package.json` and not installed here, so `npx` fetches whatever version is current, including during unattended runs. | `impl/parallel.ts:123`; `package.json`, `pkg/package.json`; `index.html:1938`. | Add a pinned `tsx` to the dependencies of `@yaawn/workflow`, so `npx tsx` resolves locally. |
| 5 | **`.yaawn/plans/` is committed, while two docs call it gitignored.** 45 of its 50 MB are raw transcripts of sessions that ran with all tools allowed. No code reads them. Anything a session printed is now in git history. | Docs: `/yaawn-implement` SKILL.md:44, `.yaawn/metrics/README.md:3`. Reality: `pkg/yaawn/gitignore` ignores only `yaawn-settings.json` and `metrics/step-markers/`; the package README says plans are "team-owned" and committed. | Decide what is kept (see [3.2](#32-put-the-run-artifacts-on-a-diet)), then ship the matching ignore rules. |
| 6 | **Vibe wiring differs between this repo and the installer.** Commit `6e0879b` (today) adds a hand-made `.vibe/skills` link, with the note that `skill_paths` does not work from Vibe Desktop. The installer and README still write only `skill_paths`. | `.vibe/config.toml`, `.vibe/skills`; `pkg/README.md` "Vibe" bullet; no `.vibe/skills` handling in `cli/link/`. | Teach the installer the link, or document the limit. If the link works everywhere, the 616 lines of hand-written TOML editing can go (see [3.6](#36-installer)). |
| 7 | **`/yaawn-design` forbids writes that the grill it calls must make.** Design may write only under `<worktree>/.yaawn/plans/`. `/yaawn-grill-design` writes the project glossary and ADR files, with paths relative to wherever the session runs, which is normally the main copy. So the files land as uncommitted changes outside the issue's branch, or are skipped. | `/yaawn-design` SKILL.md:25; `/yaawn-grill-design` SKILL.md:32-47; `agents/yaawn-worktrees.md:18` ("the runs never change it"). | State one location: the issue's worktree, so glossary and ADR changes ship with the pull request. List them in design's allowed writes. |
| 8 | **Two shipped prompts carry a rule that only applies to this repo, and is stale here too.** They tell every consumer project's fix session to copy changes to `packages/workflow/agents/`. In this repo the rule is now "edit there, then `npm run sync:self`". | `agents/skills/yaawn-implement/assets/fix-prompt.md:10`, `verify-fix-prompt.md:18`. | Delete both lines. |
| 9 | **Refining a spike creates a worktree, a branch and a commit that nothing ever merges.** Every step except verify creates the issue's worktree when it records usage. A spike ends at refine; a prototype branch is never merged. Their usage lines never reach `main`, so the report never shows them. | `impl/step-usage.ts:738-744`; `/yaawn-refine` SKILL.md:164 ("shows the line once the issue's branch is merged"). | Do not create worktrees for metrics alone. Resolved by [3.3](#33-give-metrics-a-home-that-needs-no-choreography). |
| 10 | **The metrics "report" writes to committed logs and calls GitHub.** It polls issues, pull requests and deployments through `gh` and appends what it learned to the log files. The README describes a command that prints. | `cli/metrics/outcomes.ts:62`, `:100-116`, `:620`; `pkg/README.md` "Metrics report". | Document it, or keep the fetched data in memory. |
| 11 | **The usage recorder guesses the session.** It takes the newest session log on the machine across all four agents. While an implement run is active, another agent's session can be "newest", so the step records nothing or the wrong session. It also hard-codes `~/.claude` where the orchestrator honours `CLAUDE_CONFIG_DIR`. | `impl/step-usage.ts:279-288`, `:751`; `impl/agent.ts:242` (not re-checked). | Pass the agent explicitly on `start`; resolve the home directory the same way as `agent.ts`. |
| 12 | **Code that rewrites user files has no tests.** `sync/projects.ts` (351 lines, a hand-written YAML list parser that edits issue templates) is referenced by no test; no test passes a project name. The TOML scanner (616 lines over three files) has no direct tests. | `cli/sync/projects.ts`; `cli/link/toml-scan.ts`, `vibe-skill-paths.ts`, `vibe.ts`. | Add tests before touching either. |
| 13 | **"Done" is defined twice.** The lib version is a substring test on the progress log; the orchestrator uses anchored patterns. A `- [ ]` inside a note or code block flips the first but not the second. | `agents/lib/yaawn-issues.ts:54-58` vs `impl/progress-log.ts:14-15`. | One predicate, in `progress-log.ts`, used by both. |
| 14 | **One settings file, five parsers.** They differ in bounds, symlink handling and strictness. One reads a key (`agent`) that no writer produces. The installer drops an empty model name; the runtime passes `""` to the agent CLI. | `cli/config/agents.ts:138`, `:170`; `impl/agent.ts:89-120`; `yaawn-verify/scripts/settings.ts`; `impl/step-usage.ts:290-303`. Only the last was re-checked. | One reader in `lib/`, one key list with a parity test against the installer. |
| 15 | **Issues that depend on each other are documented in two ways.** The skill says pre-flight refuses lanes that depend on each other (a "Conflict" failure), and elsewhere that an issue blocked by an open issue gets no lane and is picked up later. The code does the second: the blocked issue is dropped before lanes are built and one line names its open blocker. The conflict failure is only reachable when a launch names a closed blocker together with its dependent. A second blocker check inside the lane can never fire, because the lane never fills `blockedBy`. *Corrected 2026-11-25: an earlier version of this row said "silently skipped"; a line is printed.* | `/yaawn-implement` SKILL.md:27 and :120 vs :115; `impl/lanes.ts:196-229`, `impl/lane-output.ts:21`, `impl/lane-conflicts.ts:30-45`; dead check: `impl/target-run.ts:278-286` with `agents/lib/yaawn-issues.ts:36-43`. All re-checked. | Correct the two sentences; remove the dead check with the leftover target layer. |

Two more points came out of the code passes as inferences and are worth a look, but were not confirmed:

- `verify.ts finish` trusts `Result: passed` in the summary file and does not re-check the code fingerprint, so code changed after a passed verification could still get a pull request.
- `/yaawn-verify` offers to "verify the main copy" when an issue has no worktree, but `finish` refuses the default branch. That path looks like a dead end, and it contradicts "pre-flight fails closed until the project uses this layout" in `agents/yaawn-worktrees.md:28`.

### 1.2 Documents that contradict each other

> Resolved 2026-11-25 in one batch, except "Removed flags", which stays open. See "What was changed in the document batch" in the decision log.

| Topic | One place says | Another says |
| --- | --- | --- |
| Default persona | `yaawn-personas.instructions.md:27`: "No default persona … ask the user" | Same file, line 19: "never ask the user"; line 25 routes "everything else" to Developer, so line 27 can never apply. README:170 and the glossary say "Developer (default)". |
| Number of work-item types | `/yaawn-refine`: six types, "other" matches none of the five | "None of the four": `yaawn-write-other` SKILL.md:3 and :11, `yaawn-grill-other` SKILL.md:3 and :19, template `yaawn-other.md:2`. Prototype also missing in `yaawn-grilling.md:3`, root `README.md:7`, `pkg/README.md:171`. |
| Metrics needs a terminal | `pkg/README.md:133`, ADR installer-0001, code (`cli/metrics/index.ts:89`) | `pkg/README.md:155`: "`metrics` run[s] without one" |
| Install failure | Code exits 1 (`cli/cli/install.ts:98`) | `pkg/README.md:154`: "Non-blocking … does not fail" |
| Session size limit | `/yaawn-implement` SKILL.md:71: 150,000 tokens | Report default: 120,000 (`pkg/README.md:144`) |
| Who adds `Yaawn: Ready To Implement` | `/yaawn-document` script (SKILL.md:113) | `/yaawn-implement` SKILL.md:132-137: the model, by hand. Glossary: "pre-flight adds it". |
| Main copy during a run | `yaawn-worktrees.md:18`: "the runs never change it" | The run fast-forwards it (`agents/lib/yaawn-main-copy-sync.ts:117-119`) |
| Removed flags | ADR installer-0001: "must keep erroring with a hint" | The CLI ignores unknown flags (`cli/cli/args.ts:65-67`), and a test asserts that |
| What an overnight run is | Skill: one session per plan step, four agents, parallel lanes | Glossary row "Overnight run": "one Copilot CLI session per target issue … one target after another" |
| Implementation groups | Skill: labelled on GitHub, not printed, reset at run start | Glossary: printed as copyable commands, reset at run start and finish |
| Command name | Bin is `workflow`, run as `npx @yaawn/workflow metrics` | Skill docs say `` `yaawn metrics` `` 14 times |
| Agents supported | Four | `pkg/package.json:4` lists three; `/yaawn-implement` SKILL.md:208 and `.yaawn/metrics/README.md` omit Codex |
| ADR index | 11 ADRs exist | `AGENTS.md` lists 4, under the old skill names ("Create-plan", "The plan skill"). Three ADRs still cite "the rule in `AGENTS.md`", which was moved out. |

Smaller leftovers that ship to consumer projects:

- `yaawn-grilling.md:25` refers to "the plain grill", a skill that lives only in this repo's `.agents/skills/`.
- The glossary has a "Mascot" section about `owl.md` at the repository root.
- `yaawn-clean-code/references/principles.md:63` says "this codebase follows `AGENTS.md`, `.editorconfig`, and `eslint.config.mjs`"; `references/formatting.md` uses Angular examples.
- The spike template is named "Yawn Spike".
- `pkg/README.md:193` lists six CLI modules and omits `metrics`; `:211` still mentions a Go toolchain.
- Pre-flight prints `mode: parallel lanes`, although there is only one mode left.

### 1.3 Duplications

**Text**

- The usage-meter instructions are repeated word for word in refine, design, document and verify: about 1,290 words, a tenth of those four files.
- The six concept grills share about 55% of their lines. The five non-story writers follow one template. What differs is a field list, a checklist and three examples each.
- The Codex bridge (`yaawn-codex.instructions.md`) and the Vibe bridge (`yaawn-instructions` skill) carry the same four steps.
- The glossary restates the clean-code, story and splitting rules that already live in those skills' references. Only its "yaawn Workflow" section (16 of 56 KB) is unique, and that is the stale part. It defines none of lane, target, stage, session, plan step, main copy, rollout flag or value class.

**Code**

- Token usage and peak context are parsed per agent on four surfaces (session usage, session peak, time-window usage, time-window peak). The session and window variants differ only by a time filter (`impl/usage.ts`, `impl/peak.ts`, `impl/step-usage.ts`).
- The metrics log schema is declared by the writer (`impl/metrics.ts`, 520 lines) and again by the reader (`cli/metrics/log-reader.ts`, 547 lines), with no shared types and no contract test. Finding 1 is a direct result. Session-label patterns live in three places.
- Hardened file reads are hand-written at least nine times in the skill scripts and four more in the CLI. In the CLI, `link/fs-utils.ts` and `sync/fs-utils.ts` are copies that have drifted: `isMissing` treats `ENOTDIR` differently, `readSortedDir` throws in one and returns `undefined` in the other.
- The parent process and each lane child both render the summary, the stage table and the result line, and talk over five channels: stdout markers, exit code, a regex on a markdown file, a JSON file and stdin.
- Three ways to snapshot the working tree (`impl/review-diff.ts:87-110`, `impl/verify-stage.ts:139-171`, `agents/lib/yaawn-verification.ts:174-207`), and four definitions of "the run's own files" that disagree on whether `.yaawn/metrics` counts.
- Stage keys, agent names and model defaults are declared once in the payload and again in the CLI. Only agent names have a parity test.

---

## 2. Is the architecture right for the purpose?

### What fits well

- **The pipeline itself.** Refine, design, document, implement, verify, each in a new session, each working only from the issue and files. This keeps transcripts small and makes every step resumable.
- **Scripts for mechanics, the model for judgement.** Saving a plan, running verification commands and driving sessions are deterministic and fail closed. Text from issues is treated as data and never interpolated into a shell.
- **Verification is implemented once** (`agents/lib/yaawn-verification.ts`), and the fingerprint lets verify skip commands that already passed overnight on the same code.
- **Inside the installer**, `sync`, `link` and `wizard` do not import each other, and symlink layouts have a real per-agent table (`cli/link/linker.ts:78-135`).
- **Guard rails that work:** the payload mirror is in sync and tested, the website covers every shipped file, ADR installer-0003 holds (no migration code in the installer).

### Where it does not fit

**A. There is no single home for the two things everything varies by.**
Work-item types and agents each fan out across the system. Adding a type touches roughly fourteen places (template, writer, grill, checklist, the refine table, two shared docs, persona, glossary, two READMEs, website, label constants, tests). Adding an agent touches about eight places in the installer and ten script files in the orchestrator, plus tables in the docs. Nothing checks that the places agree, which is why section 1.2 exists.

**B. Skill docs do three jobs.**
A `SKILL.md` should be the procedure the model follows. Today it is also the reference manual for the scripts and partly a changelog ("is gone", "as before", "no longer"). About two thirds of the implement skill describes internals the launching model only relays: CLI flags per agent, sign-in probes, JSON formats. This costs tokens in every launch and is a second copy of the code's behaviour to keep true.

**C. Metrics in the issue branch couple everything to git.**
Because the per-issue log is committed on the issue's branch, the system needs: worktree creation during refine; scripts that commit and push; a recovery path for pending metrics; ordering rules in verify step 6; `.yaawn/metrics` exclusions in the fingerprint, the fast-forward rule and the read-only review check; and the caveat "visible once the branch is merged". A third of the orchestrator's source (about 3,000 lines) is usage, peak and metrics code, and over half of that serves other skills.

**D. The shared layer is in the wrong folder.**
`agents/lib/` exists for shared helpers, yet refine, design, document and verify all import from `yaawn-implement/scripts/` (`step-usage.ts`, `issue-worktree.ts`, `metrics.ts`, `metrics-commit.ts`). In the other direction, four lib modules serve a single skill (`start-point`, `main-copy-sync`, `worktree-check`, `worktree-removal`).

**E. The installer hosts a second program and a config layer without a user.**
The metrics report is 29% of the installer's source and 124 of its 204 message keys. It shares almost nothing with install and link, and forms an import cycle with `cli/`. Separately, ADR installer-0002 keeps wizard steps and messages in JSON "so no rebuild is needed", at a cost of about 1,200 source and 860 test lines of validation. But the JSON ships inside the package next to `dist/`, there is no override path, and step ids and kinds are hardcoded in TypeScript anyway. Adding a second question in JSON alone would ask it and drop the answer (`cli/wizard/wizard.ts:26-39`).

**F. ADRs cannot carry always-on rules.** *(Decided 2026-11-25: this stays as it is. Grills read their own domain only, and `AGENTS.md` deliberately holds no ADR rules. Within the domain, `/yaawn-design` now carries each constraining ADR into the plan.)*
Grill sessions read the ADRs of one inferred domain folder. Rules that were moved from `AGENTS.md` into ADRs (website sync, owl art, the two payload copies) are now seen only when a grill happens to infer that domain. Implement sessions never read them. `AGENTS.md` links four of eleven by hand.

**G. A leftover layer: "target".**
A lane once held several targets. Today `resolveTargets` returns exactly the issue (`agents/lib/yaawn-issues.ts:50-52`), but the multi-target machinery, a "skipped" state, the word "target" (69 times in the implement skill) and "targets that ran before this one" in all four prompts remain.

**H. Nothing runs on pull requests.**
The only workflow that runs tests is the manual publish. Lint and typecheck of the payload run in no workflow. For a project whose pull requests are written by unattended agents, this is the cheapest missing safety net.

### Overall

The architecture is the right one in outline and not yet right in its boundaries. None of A to H needs a redesign. Each is a boundary to redraw or a list to centralize.

---

## 3. Reducing complexity without losing features

Line count is not the main gain. The gain is fewer places to edit per change and fewer concepts to hold. Rough estimates are given where the code passes produced them.

### 3.1 Make it true first

Fix section 1.1 items 1, 3, 4, 8, 13 and 15, and correct the rows of section 1.2. Delete what is dead:

- CLI: `isYaawnInstalled`, `hasLinkFailure`, `allLanguageTags`, the unused `placeholder` field, five required messages nobody reads.
- Scripts: the `settings.agent` fallback, `rejectAgentFlag`, four unused lib exports (`checkRemoval`, `laneWorktreePath`, `usesBareLayout`, `branchWorktreeFromPorcelain`), the undocumented `reset-group-labels` subcommand.

Effort: small. Risk: none to features.

### 3.2 Put the run artifacts on a diet

Each lane writes about 25 kinds of files. Sorted by who reads them afterwards:

| Kept for a later step | Read once, then debris | Never read by code |
| --- | --- | --- |
| `progress.md`, `review.md`, `verify-overnight.json`, `verify-summary.md`, plan, decisions | `lane-result.md`, `overnight-metrics.json`, `review-<i>.md`, `*-usage.json`, body snapshots, `verify-fix-<i>-verdict.md` | all session transcripts (45 MB here) |

Suggested rule: commit the first column, ignore the rest, and write transcripts only with `--debug` or for a failed session. Ship that as ignore patterns in `.yaawn/.gitignore`. This keeps resume, verify and review working, including on another machine, and removes about 90% of the bytes and 70% of the files (about 890 of the 1,227 tracked today fall in the two right-hand columns). History already in git stays unless you rewrite it.

### 3.3 Give metrics a home that needs no choreography

> Decided 2026-11-25: scripts may commit and push (decision log, finding 2). Option A below is off the table. The simplification now comes from story #151 replacing the five metrics-only commit sites with one commit at step end.

Two options, both keep per-issue token records shared with the team.

- **Option A, smaller: scripts only append, people commit.** Usage lines are appended in the issue's worktree and ride along with the developer's normal commit. The two "outcome" lines that force a script commit today can be dropped as writes: the report already fetches pull-request state from GitHub (`cli/metrics/outcomes.ts`), and the value class is a label it can read the same way. Refine stops creating worktrees for spikes. This deletes `metrics-commit.ts` (313 lines), the pending-metrics recovery, the ordering rule in verify, and makes "never commits or pushes" true again.
- **Option B, larger: a dedicated metrics branch.** Scripts write to one separate branch through its own worktree. Records are visible at once, including for spikes and prototypes, and never touch code branches. Scripts still commit and push, but only there.

Recommendation: A. It removes code instead of adding it. It needs a check that nothing else depends on the outcome lines being committed at verify time.

### 3.4 One home per fact

- **A work-item type table and an agent table** as data files in the payload. Each row names what today is scattered: template, label, fields, grill checklist, next step; and for agents: command line, model and effort flags, sign-in probes, log locations, link layout.
- **Tests instead of hand-syncing.** Following the pattern of `scripts/sync-self.test.ts`: every type appears in the refine table, `yaawn-grilling.md`, `yaawn-issue-writing.md` and the READMEs; every agent appears in the wizard options, the defaults files and the docs; every payload file has a website anchor (today a manual grep loop in the publish skill); the README module list matches `cli/src/`; `AGENTS.md` lists every ADR.
- **Glossary:** cut it to the workflow vocabulary and add the missing terms (lane, stage, session, plan step, main copy, rollout flag, value class). The generic clean-code and story terms already live in the skills' references.
- **Always-on rules** go back into `AGENTS.md` as one line each with a link to the ADR for the reasoning. *Declined 2026-11-25: the owner keeps ADRs out of `AGENTS.md`; only the payload rule is stated there.*

### 3.5 Slim the skill docs

- **Implement:** keep steps 0 to 6 (about 2,000 words). Move "What this produces", agent command lines, sign-in checks and metrics format to a reference file that is read only on failure. Add an `overnight.ts status <issue>` subcommand to replace the `pgrep` and file-reading instructions in step 6. Saves about 5,000 words per launch.
- **Verify:** with both gates in code (finding 3) and one `verify.ts run` instead of the step-by-step protocol, about 1,100 words go. One verification record with a fingerprint for live and overnight runs replaces the three state files and closes the stale-pass question.
- **Usage meter:** one line to start, one to finish, one rule; or fold `finish` into `save-plan.ts save` and `verify.ts finish`, which already run at that moment. Saves about 1,000 words.
- **Grills and writers (your call):** one `yaawn-grill` and one `yaawn-write` skill that take the type as an argument and load the type's checklist and field list. Twelve skills become two; standalone use stays (`/yaawn-grill refactor`). It also shortens the skill list every session loads. The earlier plan decided to leave standalone skills alone, so treat this as optional.

### 3.6 Installer

| Change | Saves (estimate) | Note |
| --- | --- | --- |
| One fs-safety module for contain, lstat, atomic write, bounded read, prune | about 250 lines | Reconcile the two drifted behaviours on purpose; this is security-relevant |
| One settings store: one read path, one `update(partial)`, one write per install (today four read-modify-write cycles) | about 250 lines plus tests | Keep "a corrupt file reads as empty on install" |
| Import the config JSON as typed modules, drop the runtime validators | 900 to 1,100 source, 600 to 800 test lines | Supersedes ADR installer-0002. Path containment at write time stays. |
| Give metrics a boundary: its own message file, no import cycle, one log-schema module shared with the writer or a contract test | none; prevents the next finding 1 | Needs a `tsconfig` change (`rootDir`) to share types |
| Replace the Vibe TOML editing with a `.vibe/skills` link, if finding 6 shows the link works for both Vibe variants | up to 616 lines | Verify on Vibe CLI and Desktop first |

### 3.7 Orchestrator and lib

| Change | Saves (estimate) | Note |
| --- | --- | --- |
| Remove the target layer; the lane child writes one JSON status, the parent renders once | about 350 source, 300 test lines, two artifacts | Result format and metrics must stay identical |
| One adapter per agent: command, sign-in, usage, peak (with optional time window), failure classifier, quota | about 200 lines; agent conditionals from 7 files to 1 | Largest item; do it after the label and schema fixes |
| Move the cross-skill code (`step-usage`, `issue-worktree`, `metrics*`, `peak`, `usage`, `codex-rollout`) to `lib/`; move the four single-skill lib modules to their skill | none; `impl/` drops to about 33 files | No skill imports another skill's scripts afterwards |
| One hardened-read helper, one "done" predicate, one tree snapshot, one "run's own files" list | 250 to 400 lines | Fixes the plans-versus-metrics disagreement |

### 3.8 Build and release

- Add a pull-request workflow that runs the five verification commands (about 25 lines of YAML).
- Mirror the payload without tests and fixtures: 46 files and 13,000 lines fewer in `.yaawn/`. The package already excludes them. Add the issue templates, `gitignore` and the metrics README to `sync:self` and its drift test; they are hand-synced today.

### What this adds up to

| Measure | Today | After |
| --- | --- | --- |
| Words loaded to launch an overnight run | 7,787 | about 2,000 |
| Places to edit for a new work-item type | about 14 | 1 table, 1 template, 1 checklist; the rest tested |
| Places to edit for a new agent | about 18 | 1 adapter, 1 table row, defaults |
| Skills in every session's list | 23 | 23, or 13 with the optional grill and writer merge |
| TypeScript source | 27,400 lines | about 24,000 |
| Bytes committed to `.yaawn/plans/` for the same runs | 50 MB | about 5 MB |
| Script call sites that commit or push | 5 | 0 with option A |

---

## 4. Suggested order

Each line is sized as one issue.

**Phase 1: make it true** (small, independent, no design decisions)

1. Fix the retry-label bug and add the test.
2. Pin `tsx`.
3. Remove the repo-only rule from the two fix prompts; fix the rows of section 1.2 in docs, README and glossary.
4. Add the pull-request CI workflow.
5. Add tests for `sync/projects.ts` and the TOML scanner.
6. Delete the dead code listed in 3.1.

**Phase 2: decide, then simplify** (each needs one decision from section 5)

7. Artifact rule and ignore patterns (3.2).
8. Metrics home (3.3).
9. Prototype and acceptance-criteria gates in `verify.ts`; one verification record.
10. ADR and glossary write location for `/yaawn-design` (finding 7); always-on rules back in `AGENTS.md`.
11. Vibe link in the installer (finding 6).

**Phase 3: one home per fact**

12. Type table and agent table with drift tests (3.4).
13. Slim the implement, verify and usage-meter text (3.5).
14. Glossary cut.
15. Mirror without tests; extend `sync:self`.

**Phase 4: structural refactors** (behaviour-neutral, larger)

16. Move cross-skill code into `lib/`; shared helpers (3.7).
17. Remove the target layer; single lane status.
18. Agent adapter.
19. Installer: fs-safety module, settings store, typed config, metrics boundary (3.6).

## 5. Decisions only you can make

1. **Are plans and transcripts committed?** The docs disagree. Recommendation: commit the small files a later step reads, ignore the rest (3.2). **Decided 2026-11-25: each project decides; committing them shares a session. See the decision log.**
2. **May scripts commit and push?** If yes, `AGENTS.md` needs the exception and every push needs the metrics-only check. If no, option A in 3.3. **Decided 2026-11-25: yes, for every pipeline step; see the decision log and story #151.**
3. **Twelve type-specific grill and writer skills, or two with an argument?** Recommendation: two, but only after the type table exists. **Decided 2026-11-25: the twelve skills stay; the type list with tests is issue #155.**
4. **Keep ADR installer-0002 (runtime JSON config)?** Recommendation: supersede it; nothing benefits from "no rebuild".
5. **Should `/yaawn-extract-learnings` and prototypes appear in the metrics at all?** Today they cannot. Option A or B in 3.3 decides this as a side effect.

## 6. Decision log

Decisions taken while walking through the findings one by one, starting 2026-11-25. "Applied" means changed in the working tree; nothing is committed by the agent.

| Finding | Decision | Date | What was done |
| --- | --- | --- | --- |
| 1. A lane with a retried Codex session logs no sessions | Accepted the recommended fix | 2026-11-25 | Applied. The session-label check in `impl/metrics.ts` now accepts `<label> retry <n>`. Six test cases added in `impl/metrics.test.ts` (one accepts retry labels, five reject malformed ones). `.yaawn/` copy synced with `npm run sync:self`. The three affected test files (60 tests), lint and typecheck pass; the full suite was not run. Past log lines are not repaired. |
| 2. Scripts commit and push, while the rules say agents never do | Policy decided: every pipeline step may commit and push. No code change in this review; the work belongs to story [#151](https://github.com/markusfalk/yaawn/issues/151), which is implemented after the review. | 2026-11-25 | Nothing applied. Option A in section 3.3 (scripts stop committing) is off the table. The push guard recommended for this finding is moot once #151 pushes the whole worktree by design. Notes for #151 are below. |
| 3. Two pull-request gates (prototype stop, acceptance-criteria gate) exist only as prose | Skipped | 2026-11-25 | Nothing applied. The recommended split was: prototype check in `verify.ts` now, acceptance-criteria gate as its own issue. Neither was taken up; the finding stays open as described in section 1.1. |
| 4. `tsx` is an undeclared, unpinned runtime dependency | Skipped the pin for now; created an issue for the cleaner fix (run the scripts on Node's built-in TypeScript support, no `tsx`) | 2026-11-25 | No code change. Created refactor issue [#152](https://github.com/markusfalk/yaawn/issues/152) from the refactor template, Goal section only, labels `Yaawn: Refactor` and `Yaawn: To Be Refined`. Until #152 lands, `npx tsx` keeps fetching an unpinned version (4.23.15 is cached on this machine). Facts gathered for #152: no enum, namespace or parameter-property syntax in the payload scripts; 407 relative imports use `.js` endings; the package still allows Node 20. |
| 5. `.yaawn/plans/` is committed, while two docs call it gitignored | Decided: both rules are viable, so yaawn ships neither. Each project decides whether to commit `.yaawn/plans/`. Committing it is how a yaawn session is shared with others. | 2026-11-25 | No ignore rule added, nothing untracked. Sections 3.2 and 5 (item 1) are answered by this. What stays open is only the wording: the two docs that say "gitignored" (`/yaawn-implement` SKILL.md:44, `.yaawn/metrics/README.md:3`) should say "committed unless your project ignores it". That correction is moved to the document batch (section 1.2). |
| 6. Vibe wiring differs between this repo and the installer | Covered by bug [#150](https://github.com/markusfalk/yaawn/issues/150); not fixed in this review | 2026-11-25 | Nothing applied. #150 already answers the point this review could not verify: on Vibe 3.1.5 the `.vibe/skills` link alone loads the skills in both the CLI and the desktop app. Notes for #150 are below. |
| 7. `/yaawn-design` forbids writes that the grill it calls must make | Accepted, with a wider scope set by the owner: everything the workflow writes for an issue goes to that issue's worktree, and every participant is told so consistently. Changes in the main copy never reach the remote. Fixes made in this review session itself may stay in the main copy. | 2026-11-25 | Applied in the payload (`agents/`), synced to `.yaawn/`. Details below. Sync test and template test pass (30 tests). No code changed, only skill and doc text plus one website card. |
| 8. Two shipped prompts carry a rule that only applies to this repo | Accepted both parts of the recommended fix | 2026-11-25 | Applied. `fix-prompt.md` and `verify-fix-prompt.md` now say only "Follow `AGENTS.md`."; each prompt still names `AGENTS.md` and the matching instruction files further down. This repo's `AGENTS.md` has a new section "Edit the agent payload only in `packages/workflow/agents/`" with the real rule (edit there, run `npm run sync:self`) and a link to the ADR. Synced; sync test and prompt tests pass (11 tests). |
| 9. Refining a spike creates a worktree, branch and commit that nothing merges; prototype usage never reaches the default branch | Keep as is | 2026-11-25 | Nothing applied. Reason given by the owner: a user might merge such a branch by hand to record its data. The leftover worktrees and the missing prototype rows in the report are accepted. |
| 10. The metrics report writes to committed logs and calls GitHub | Skipped | 2026-11-25 | Nothing applied, no issue created. Recommended was a bug issue: keep the report's cache but store it in a git-ignored folder. Found while discussing it: with the main copy behind its upstream, the report's uncommitted lines make `/yaawn-implement`'s pre-flight stop ("uncommitted changes block the update", `agents/lib/yaawn-main-copy-sync.ts:104-112`). The 34 changed and 2 new log files from 10:42 were left untouched in the main copy. |
| 11. The usage recorder guesses the session | Accepted the small fix, and an issue for the real fix | 2026-11-25 | Applied in `impl/step-usage.ts`: (1) Claude's session folder now honours `CLAUDE_CONFIG_DIR`, through a new `agentHomes` function; (2) a finish that finds no start marker of its own, but a marker for the same step from another session that is under twelve hours old, prints one line saying the step was not recorded. Five tests added. Synced; the recorder tests and the sync test pass (51 tests), lint and typecheck pass. Created bug [#153](https://github.com/markusfalk/yaawn/issues/153) for the real fix. An idea for its design, left out of the issue because a bug report holds no solution: `start` prints a random token, which lands in the session's own log, and `finish` picks the log that contains it. |
| 12. Code that rewrites user files has no tests | Accepted for the projects code. The TOML code gets no tests: the owner decided it is removed in #150. | 2026-11-25 | Applied. New file `cli/sync/projects.test.ts` with 38 tests: the list parser (accepted and rejected forms, escapes), finding the `projects:` line (frontmatter only, block lists and trailing comments left alone, Windows line endings), and the capture-and-merge round trip on a temporary project (merge without duplicates, unparseable or symlinked templates never written, file mode and line endings kept, no temporary file left). All pass against the unchanged production code, so no parser bug was found. Lint and typecheck pass. |
| 13. "Done" is defined twice | Accepted the recommended fix | 2026-11-25 | Applied. New `agents/lib/yaawn-progress.ts` holds the one rule: a step is a line that starts with a checkbox; an issue is done when at least one step is checked and none is open. `impl/progress-log.ts` and `isDone` in `agents/lib/yaawn-issues.ts` both use it. Ten tests added in `agents/lib/yaawn-progress.test.ts`. Behaviour changes only where the two rules disagreed: a checkbox mentioned inside a note no longer blocks, and a log whose only `- [x]` sits inside a note is no longer done. Synced. Full suite: 2,062 of 2,063 tests pass; the one failure is unrelated (see below). Lint and typecheck pass. |
| 14. One settings file, five parsers | Accepted the small fix, and an issue for the shared reader | 2026-11-25 | Applied: (1) the overnight run treats an empty model or effort string as "not set" and uses the default, as the setup does (`impl/agent.ts`, two tests added); (2) the usage meter no longer reads the `agent` key that no writer produces, so its agent is the newest session's or `unknown` (`impl/step-usage.ts`, one test replaced by two); the metrics README (both copies) says the same and now lists `codex`. Synced; the affected tests pass (94 tests), lint and typecheck pass. Created refactor [#154](https://github.com/markusfalk/yaawn/issues/154) for one shared settings reader with a parity test. |
| 15. Issues that depend on each other are documented in two ways | Accepted the text fix | 2026-11-25 | Applied in `/yaawn-implement` SKILL.md: the "Parallel" bullet and the "Conflicts" bullet now say what the code does. An issue blocked by an open issue gets no lane and is named with its blocker; a conflict arises only when a lane's issue links to a blocker that is itself a lane although already closed. Synced; sync test passes. The dead blocker check inside the lane stays until the leftover target layer is removed as a whole; no issue was requested for that. |
| Document contradictions (section 1.2) and the smaller leftovers | Accepted as one batch ("fix all"). A: Developer is the default persona. B: as recommended. C and D: the proposed defaults. | 2026-11-25 | Applied; details below. Synced; templates and metrics README identical in both copies. Full suite passes with git's language pinned to English (69 files, 2,066 tests); lint, typecheck and the CLI type check pass. |
| ADRs in `AGENTS.md` (item 11 of the document batch) | Owner's instruction: remove ADR from `AGENTS.md` | 2026-11-25 | Applied. The section "Rules from architecture decisions" and the ADR link in the payload section were removed; `AGENTS.md` mentions no ADR. Section 3.4's suggestion to put always-on rules back into `AGENTS.md` is thereby declined, except for the payload rule. |
| ADRs in the design step (section 2, point F) | Owner's instruction: the design skill reads the ADRs of its own domain only | 2026-11-25 | Applied in the payload, synced. `/yaawn-design` now says that its grill reads the accepted ADRs of the issue's domain, and tells it to log each one that constrains the plan as a `(from ADR)` decision; the decision-log format names that entry, and the plan review checks that every such decision is reflected in the plan, including a file the ADR requires to change. A first version also read the ADR titles of other domains; it was withdrawn on the owner's instruction, so reading stays limited to the inferred domain for every grill. |
| Section 5, decision 3: twelve type-specific grill and writer skills, or two | Keep the twelve skills. Create an issue for one list of work-item types with tests. | 2026-11-25 | No code change. Created refactor [#155](https://github.com/markusfalk/yaawn/issues/155): the types are listed once with template, label, writer, grill and next step, and tests fail when another place names a different set. Merging the skills is not planned; the list would be its precondition if that changes. |

### Found during the walkthrough

- **One test depends on the shell's language.** `impl/metrics-commit.test.ts` ("warns once and never throws when another run holds the index lock") expects git's English text `fatal: … index.lock`. In this session's shell git answers in German ("Schwerwiegend: Konnte … nicht erstellen"), so the test fails; with `LC_ALL=C` it passes. Neither the tests nor the scripts pin git's language. Not caused by any change of this review, and not decided yet.

### What was changed in the document batch

1. **Six work-item types.** "None of the four" became "none of the other five", and `prototype` was added in `yaawn-write-other`, `yaawn-grill-other`, the "other" issue template (both copies), the list of grills in `yaawn-grilling.md`, the root README and the package README.
2. **Package README.** `metrics` needs a terminal; "Non-blocking" became "Fails visibly" (reports the error and what was already written, exits with code 1); the module list has `metrics`; the Go toolchain sentence is gone.
3. **Command name.** `yaawn metrics` became `npx @yaawn/workflow metrics` in five skill docs and in four code comments.
4. **Plans are not ignored by yaawn** (follow-up of finding 5). The implement skill and the metrics README (both copies) no longer call `.yaawn/plans/` gitignored; the package README says that committing the folder shares a session and how a project opts out.
5. **Glossary.** "Overnight run" and "Implementation group" rewritten to match the skill; "Label lifecycle" says the implement session adds the ready label, not pre-flight; the "Mascot" section left the shipped glossary (the owl is in this repo's own project glossary).
6. **"The plain grill"** is no longer referenced in `yaawn-grilling.md` and the glossary.
7. **Clean-code leftovers.** The TypeScript instruction points at the clean-code skill's comments reference instead of a missing `AGENTS.md` section; `principles.md` no longer names this repo's linter config.
8. **Spike template** is named "Yaawn Spike" (both copies).
9. **Package description** lists OpenAI Codex.
10. **Website.** The split-story card says native GitHub blocking links.
11. **`AGENTS.md`.** The list of four ADR links was a note left by the commit that moved four rules out of `AGENTS.md` on 2026-10-31 (`ae8e202`); ADRs created elsewhere never appeared in it. It was first replaced by three one-line rules with ADR links (website sync, owl art, contact point). The owner then decided that ADRs do not belong in `AGENTS.md` at all: that section was removed again, together with the ADR link in the payload section. `AGENTS.md` now mentions no ADR. The payload rule from finding 8 stays. Consequence: the website, owl and contact-point rules reach a session only through a grill that reads their own domain's ADRs (see the row "ADRs in the design step"); for the website, the publish skill's release-time catch-up covers what slips through.
- **A. Default persona.** The unreachable bullet "No default persona … ask the user" was removed from the personas instruction. Developer is the default.
- **B. Session size.** The implement skill no longer names 150,000 tokens or a manual check; it refers to the metrics report's limit (120,000 unless `contextLimitTokens` is set).
- **C. ADR wording.** Two ADR titles were updated: "The design skill keeps the website in sync" and "The yaawn pipeline is the only contact point". File names are unchanged. Three ADRs (owl, website sync, contact point) said "the rule in `AGENTS.md`"; they now say "the rule", since `AGENTS.md` no longer holds those rules. The payload ADR still refers to `AGENTS.md`, which is true.
- **D. Removed flags.** Nothing changed. ADR installer-0001 still says removed flags must keep erroring, and the installer still ignores unknown flags. Open.

Not part of the batch, because they are code: the `mode: parallel lanes` line, the config field `placeholder` that is read but never shown, and the Angular examples in a clean-code reference.

### What was changed for finding 7

- `yaawn-worktrees.md`: the rule is stated once, with the reason (a change in the main copy is on no issue's branch). The list of files that go to the worktree now includes glossary terms and ADRs. "The runs never change it" became "no step writes its files there", which is also true for the fast-forward.
- `/yaawn-design`: the hard rule allows the project glossary and confirmed ADRs inside `<worktree>/.yaawn/`; step 2 tells the grill to read and write them there; prototypes write neither (the branch is never merged) and log such decisions instead.
- `/yaawn-grill-design`: new section "Write in the issue's worktree". Called by a skill: the worktree that skill names. Standalone with an issue: the worktree `issue-worktree.ts` prints. Standalone without an issue: no file is written; terms and ADR candidates are listed in the result.
- `yaawn-adr.md`: reading, writing and reversing ADRs happen in the issue's worktree.
- Scratch files for `gh --body-file` are temporary files (`mktemp`), never files in the repository: `/yaawn-implement` step 2 (it wrote into the main copy's `.yaawn/plans/` before), `/yaawn-refine`, `/yaawn-split-story` steps 7 and 8. Two such leftovers from an earlier session are tracked in the main copy's plans (`yaawn-remove-sub-issues-body.md`, `yaawn-remove-sub-issues-split-comment.md`).
- Glossary row "Project glossary" and the website card for `yaawn-worktrees.md` say the same.

Code paths that can still write into the main copy were not changed and are open:

1. `/yaawn-document`: the plan lookup falls back to the current worktree and then the main copy; a plan found there gets its body snapshots and its value-class line written there.
2. `/yaawn-verify`: an issue without a worktree is verified in the main copy, with logs and summary written there.
3. The metrics report appends outcome lines to the logs of the copy it runs in, normally the main copy (finding 10). 36 log files changed that way on 2026-11-25 at 10:42.
4. The step markers stay in the main copy by design; they are git-ignored and never need to reach the remote.

### Notes for bug #150

1. **The code change is one row.** The installer's per-agent link table has an empty row for Vibe (`cli/link/linker.ts:78-135`). The mode Copilot's skills link uses (`either`) already covers both cases: a whole-folder link when `.vibe/skills` does not exist, one link per skill when it is a real folder. Removal when Vibe is unchecked is generic.
2. **Decided 2026-11-25: the TOML handling is removed in #150.** Background: open question 3 of #150 decides 616 lines. If the installer stops writing the `skill_paths` entry and also stops removing it, the hand-written TOML handling (`cli/link/toml-scan.ts`, `vibe-skill-paths.ts`, `vibe.ts`, no direct tests) can be deleted. If uninstall keeps removing legacy entries, all of it has to stay for that one purpose, which sits badly with ADR installer-0003 (no migration before 1.0).
3. **Existing installs end up with both.** With "no migration" (design decision 7 of #150), an updated project has the old `skill_paths` entry and the new link. Check that the Vibe CLI does not list every skill twice in that state.
4. **Text that becomes false:** the README file tree, the "who reads what" table, the Vibe bullet and "it is the only write that is not a link"; the known limitation "Vibe still reads `.yaawn/skills` through `skill_paths`" on Windows without symlinks; the code comments on the Vibe bridge skill and the link table; the website.

### Notes for story #151

#151 makes every pipeline step commit and push all uncommitted changes of the issue's worktree when the step ends without errors, never the main copy. Points from this review that its design should cover:

1. **It should replace the metrics-only commits, not sit next to them.** One commit at step end makes the five call sites and `impl/metrics-commit.ts` (313 lines, including the pending-metrics recovery) redundant, and removes the ordering rule in `/yaawn-verify` step 6 ("record the usage before the developer commits").
2. **Say how a project opts out of pushing `.yaawn/plans/` (finding 5).** Decided 2026-11-25: committing plans is each project's choice, and it is how a session is shared. With #151, a project that has not ignored the folder pushes session transcripts and usage files at every step end, without anyone looking at the commit first: about 45 MB so far in this repo, from sessions that ran with all tools allowed. The opt-out is an entry in the project's own root `.gitignore`; `.yaawn/.gitignore` is replaced on every install, so it cannot hold the choice. #151 should document this, or the setup could ask.
3. **Text that becomes false or obsolete:** `AGENTS.md` "Never commit, push, or rebase" (the story also rebases); `/yaawn-implement` SKILL.md:3, :46 and step 6 ("commit and push the branch" by hand); `/yaawn-verify` step 6 ("tell the developer to commit and push"); `yaawn-worktrees.md` workflow step 2; the glossary's pipeline row; and "staging, committing, merging, and rebasing is always the human's task" in the fix and verify-fix session prompts (the sessions still must not commit, but the step does).
4. **Design-grill writes land in the main copy (finding 7).** #151 never commits the main copy, so glossary and ADR changes made during `/yaawn-design` would stay uncommitted. Write them in the issue's worktree.
5. **Spikes (finding 9).** Refine would push a branch per spike that holds one metrics line. Decide whether a spike gets a worktree at all.
6. **Failed and stopped lanes.** The story keeps changes local on error. Resume already works from the local worktree, so nothing is lost, but the remote then lags the progress log.
7. **The review stage is read-only by snapshot** (HEAD and status before and after each review session). The commit has to happen outside those sessions; step end satisfies that.

## What was not verified

- The project's test suite was not run; "no test covers X" is based on searching the test files.
- Line savings are estimates from reading, not from trial refactors.
- Rows marked "not re-checked" and the two inferences at the end of section 1.1 come from one reading pass each.
- Agent behaviour that depends on the tool (two-hop symlink discovery, Vibe Desktop versus CLI) was not tested.
