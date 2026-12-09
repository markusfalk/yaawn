## Summary

<!-- Describe in short easy to understand words the problem (not the solution). -->

In a project with yaawn installed, an overnight run can change the installed yaawn files — the skills, scripts, and shared docs yaawn delivers — while it works on an issue. Nothing in the run points this out, and the next yaawn update overwrites the change without warning, so the Developer loses it and the yaawn defect behind it never gets reported.

## Steps to reproduce

1. In a project with yaawn installed, take an issue through refine, design, and document, and start an overnight run for it.
2. The review reports a finding whose cause lies in an installed yaawn skill or its script.
3. Wait for the fix stage: the fix session changes the installed yaawn skill to settle the finding.
4. Read the run's result and the pull request: the change shows only in the pull request's file diff.
5. Merge the pull request and run a yaawn update.

## What is the current behavior?

- The fix session changes the installed yaawn skill. No rule in the implement, fix, or verification-fix sessions forbids it, and the repair rules even allow changes to anything inside the project.
- The run's own review and the repair review leave installed yaawn files out, and the run result does not mention the change — only a person reading the pull request diff can spot it.
- Once merged, the next yaawn update overwrites the change without warning: the finding's cause comes back, and the yaawn defect behind it was never reported.

## What is the expected behavior?

- No session of an overnight run that writes code — implement, fix, verification fix, or repair — changes an installed yaawn file.
- When the cause of a finding or failure lies in an installed yaawn file, the session leaves the file as it is and reports the cause as a yaawn defect; a lane the defect blocks stops with that note.
- The run result lists every reported defect under "yaawn defects", each with the file and the symptom.
- The run result flags any installed yaawn file a session changed anyway, in every writing stage.
- The project's own yaawn files stay editable as today: plans, metrics, decision records, roles, settings, definition of done, project glossary, the team's own instructions, and the verification commands.
- In the yaawn repository itself, runs keep off the installed copies and still change yaawn's own source.

## Relevant logs and/or screenshots

```text
Also repaired outside this issue: scripts/sync-self.mjs now ignores a payload node_modules/ (a stray, gitignored vitest cache), which broke the .gitattributes test in scripts/sync-self.test.ts 

I compared the branch against the plan's Files to Change. Besides those two test files, two more files changed outside it, but neither is a repair:
1. packages/workflow/cli/src/metrics/issue-picker.ts:56, :112: changed by the implement step (plan step 10), not by a repair. That's why the result doesn't list it. The progress log says why: putting the new words into the shared row text would have printed no data tokens processed for an issue with no usage. So only totalOf wraps the total in the new message key metricsPickerTokens, which reads {total} tokens processed.
- * total tokens and total duration of its runs ("-" when no run has one). The mark is a red dot when a session of
+ * tokens processed and total duration of its runs ("-" when no run has one). The mark is a red dot when a session of
...
-  return compactCount(split.fresh + split.cached + split.output);
+  return fill(messages.metricsPickerTokens, { total: compactCount(split.fresh + split.cached + split.output) });
```

## Environment

- System: a project with yaawn installed, during an overnight run; also the yaawn repository itself
- App-Version: @yaawn/workflow 1.0.1 (latest release)
- OS: not applicable
- Browser: not applicable
- Browser-Version: not applicable
- Screen Resolution: not applicable

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

**What changes.** Today an overnight run may edit yaawn's own installed files — the skills, scripts and templates under `.yaawn/` and the links install creates for each agent — when one of them seems to cause a problem. The next `yaawn update` overwrites that edit, and the real bug in yaawn is never reported. After this change, every session that writes code gets one shared rule block in its prompt: these files are off-limits, and a problem caused by one of them is reported as a yaawn defect instead of fixed in place. The conflict session gets the rule too, and keeps main's version when an installed yaawn file clashes. The team's own files under `.yaawn/` — plans, metrics, ADRs, roles, settings, definition of done, glossary — stay editable.

**One list drives everything.** The off-limits list `installedPayloadPaths` already exists; today the review uses it to skip the installed copy. It grows to cover every path install writes: `.yaawn/.gitignore`, the yaawn issue templates, and the linker's links. A new matcher answers "is this path on the list?". `AGENTS.md` stays off the list, because it is the project's own file. In the yaawn repo itself, the `.yaawn/` copies are off-limits and the source in `packages/workflow/agents/` stays editable. Every part of the change reads this one list:

```mermaid
flowchart LR
  L["installedPayloadPaths: off-limits list and matcher"]
  subgraph tests["Keep the list complete"]
    T["Install-targets test"]
    K["Linker test"]
  end
  subgraph run["Overnight run"]
    R["Rule block in writing sessions"]
    G["Defect gate"]
    D["Change detection"]
    V["Review exclusion"]
  end
  P["/yaawn-design plan self-check"]
  T -- checks --> L
  K -- checks --> L
  L --> R
  L --> G
  L --> D
  L --> V
  L --> P
```

**How a defect is reported.** A first implement session or a fix pass never decides on its own; it leaves its step unchecked with a note, and the repair session after it decides. The repair session reports with a line `yaawn-defect: <file> — <symptom>` in its verdict. Such a line counts only when its file is on the list, so a session cannot blame yaawn for a project problem:

```mermaid
flowchart TD
  A["Session hits a cause in an installed yaawn file"] --> B{"Repair session?"}
  B -- "no: first implement or fix pass" --> C["Step left unchecked with a 'yaawn defect' note"] --> E
  B -- yes --> E{"Does the step or a blocking finding need the file changed?"}
  E -- no --> F["Finding marked 'not applied — yaawn defect', verdict repaired"] --> G["Lane goes on; defect listed in the result"]
  E -- yes --> H["yaawn-defect line and status 'outside: yaawn defect'"] --> I{"File on the list?"}
  I -- yes --> J["Target fails with cause yaawn-defect; next targets still run"]
  I -- no --> K["Falls back to the blocked-step cause"]
```

**What a defect does to the run.** The new failure cause `yaawn-defect` spends no repair sessions, because the project cannot fix yaawn, and it fails only its own target. The run result gets a `**yaawn defects:**` section with each file and symptom, and the To-unblock line says: report the defects to yaawn, update yaawn once fixed, then relaunch the lane. The metrics CLI learns the new cause id.

**Catching edits that slip through.** The rule is only a prompt, so a session may still ignore it. Each writing session compares the files before and after it ran, reusing the repair guard's snapshot. Every changed path on the list is recorded with the stage that changed it, shown in a second section `**Installed yaawn files changed:**`, and removed from the out-of-issue list. Nothing is reverted; an edit guard that undoes such edits waits until a flag shows the rule is not enough. If a snapshot fails, that session's check is skipped with a note; the lane never fails for it.

**Before a run.** `/yaawn-design`'s plan self-check flags any planned file on the list, so a plan that would change an installed yaawn file is caught before a lane fails on it. A plan step that still asks for such a change is blocked with "rework the plan".

**Verification.** One end-to-end test comes first: a stubbed repair reports a defect in `.yaawn/skills/yaawn-implement/SKILL.md`; the target fails with cause `yaawn-defect`, the next target in the lane still runs, and the result lists the defect and the To-unblock line. Unit tests then cover the list and matcher, the gate and its caps, the rule block in each writing session's prompt, detection, and both result sections.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | `flag: no` from /yaawn-refine: prompt rules and a run-result report only; no risky path to switch off — rollback is a revert |
| 2 | Domain access | agents/lib owns the off-limits list (`installedPayloadPaths`); the yaawn-implement skill owns the rule block, defect reporting, detection, result sections and the `yaawn-defect` cause; cli/metrics adds the cause to its own `FAILURE_CAUSES`; cli/link owns the linker completeness test and imports the list from agents/lib, as other cli tests already do | Matches today's split; the payload ships without the cli, so the cli may read agents/lib, never the reverse |
| 3 | Approach | Prompt rule first, no guard yet: one shared rule block for every writing session of the run; a cause in an installed yaawn file is left as it is and reported as a yaawn defect | Cheapest step; the edit guard waits until a flagged edit shows the rule is not enough (from issue) |
| 4 | Off-limits list | `installedPayloadPaths` gains `.yaawn/.gitignore`, `.github/ISSUE_TEMPLATE/yaawn-*` and the linker's paths `.claude/rules/yaawn`, `.claude/skills/yaawn-*`, `.claude/output-styles/yaawn-*`, `.vibe/skills`, `.agents/skills/yaawn-*`; `AGENTS.md` stays editable | One list for the prompt rule and the review exclusion, so the overnight review and the repair review skip the new paths too; `AGENTS.md` is the project's own file where one exists, and edits through yaawn's link land in the listed `.yaawn/instructions/` target |
| 5 | List completeness | `yaawn-paths.test.ts` fails when an install-tasks target writes a path off the list; `link.test.ts` fails when the linker writes one, `AGENTS.md` file links named as the one exception | Keeps the list in step with what install writes (from issue) |
| 6 | Still editable | `.yaawn/plans/`, `metrics/`, `adr/`, `roles/`, settings, definition of done, project glossary and the team's own instructions stay editable; the verification commands file keeps its existing repair rule | They are the team's own files, not payload (from issue) |
| 7 | Rule block | New asset `installed-payload-block.md`, appended through the prompt appendix to the implement, fix, verify-fix, repair and conflict sessions, with `<installed-paths>` filled from the list as code-span bullets; the summarize session gets none | No include mechanism exists; one text, one fill; summarize writes only plan files |
| 8 | Conflict session | Gets the rule block; a clash in an installed yaawn file keeps main's version — that line lives in `conflict-prompt.md` | It writes code under the repair guard like the other writing sessions |
| 9 | Defect report | Repair verdict only: `yaawn-defect: <file> — <symptom>` lines next to `out-of-issue:` (at most 20, each at most 200 characters, with any status); first implement sessions and fix passes leave the step unchecked with the note `yaawn defect: <file> — <symptom>`, so the repair session after them decides | Reuses the one verdict the run already parses |
| 10 | Defect gate | A `yaawn-defect:` line counts only when its file matches the off-limits list; other lines are dropped; `outside: yaawn defect` without a counted line falls back to the blocked-step cause | A session cannot escape a project problem by blaming yaawn |
| 11 | When a defect stops | Only when it blocks: a plan step or blocking finding that cannot be done without the installed file → `outside: yaawn defect`; a non-blocking finding → checked `not applied — yaawn defect`, verdict `repaired` with the defect line, the lane goes on | A lane the defect blocks stops with that note (from issue) |
| 12 | Failure cause | New cause `yaawn-defect`: outside the project, not tied to the agent, no repair sessions; it fails only its own target — the lane's next targets still run; To-unblock: report the listed yaawn defects to yaawn, update yaawn once fixed, then relaunch the lane | The project cannot fix it, so repairs only burn tokens; the defect is tied to one issue's path |
| 13 | Plan conflict | A plan step that asks to change an installed yaawn file is blocked (blocked-step, "rework the plan"); `/yaawn-design`'s plan self-check also flags installed yaawn files in Files to Change | The run's rule wins; catching it at design saves a failed lane |
| 14 | Detection | Per session: guarded sessions filter the changed list the repair guard already gives them; first implement sessions and fix passes take the same before/after snapshot; each flagged file names its stage; a snapshot error skips the check for that session with a note, never fails the lane; detection reverts nothing | Names the stage whose prompt failed to hold the rule; main merges are no session, so a yaawn update from main is never flagged (from issue: detect only) |
| 15 | Result sections | `**yaawn defects:**` (`<file>` — symptom, deduped) and `**Installed yaawn files changed:**` (`<file>` — stage) after the out-of-issue bullets; flagged files leave the out-of-issue list; file and symptom are escaped | Next to the existing out-of-issue block; the overnight result copies the lane result |
| 16 | Metrics | Result only: the run-metrics line gains only the `yaawn-defect` cause id | Keeps to the issue |
| 17 | yaawn repo | Same list here: the `.yaawn/` copies, `.yaawn/.gitignore` and `.github/ISSUE_TEMPLATE/yaawn-*` are off-limits for runs, the developer keeps mirroring the last two by hand; `packages/workflow/agents/` stays editable; a cause in a `.yaawn/` copy is reported as a yaawn defect | In line with the two-copy ADR (package/yaawn-0001); the copy is what the run executes and is synced only at verify |
| 18 | Migration | None | No file layout changes; verdicts without defect lines parse as before |
| 19 | Out of scope | The edit guard (revert only payload edits, keep the rest, one more repair attempt with an off-limits note); a list of paths the team edits itself (`.yaawn-review-ignore`); warnings in `yaawn update` about local edits; other drift sources (prettier reformatting `.yaawn/` in consumer projects, a release for the review-diff route-group fix, the vitest cache folder in `packages/workflow/agents/`) | Later; the guard is built only once a flag shows up (from issue) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-paths.ts`
- `packages/workflow/agents/lib/yaawn-paths.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/assets/installed-payload-block.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/repair-block.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/conflict-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/session-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/guarded-repair.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/references/plan-review.md`
- `packages/workflow/cli/src/metrics/failure-causes.ts`
- `packages/workflow/cli/src/metrics/failure-causes.test.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/link/linker.ts`
- `packages/workflow/cli/src/link/link.test.ts`
- `packages/workflow/yaawn/metrics/README.md`
- `.yaawn/metrics/README.md`

### LLM Plan

1. **[yaawn-implement]** Vertical slice — a blocking yaawn defect fails its target end to end: `readRepairVerdict` (`session-files.ts`) parses `yaawn-defect: <file> — <symptom>` lines (at most 20, each at most 200 characters, with any status) into `RepairVerdict`, and the status `outside: yaawn defect`; the new cause `yaawn-defect` (`failure-causes.ts`: outside, not agent-tied, its To-unblock template "report the yaawn defects listed above to yaawn, update yaawn once fixed, then relaunch the lane") and its blocker (`unblock.ts`) fail the target without more repair sessions and without skipping the lane's next targets (`target-run.ts`); `targetResult` (`run-result.ts`) writes `**yaawn defects:**` with one `` `<file>` — <symptom> `` bullet per defect after the out-of-issue bullets. Prove it with one test in `target-run.test.ts`: a stubbed implement repair writes `outside: yaawn defect` plus a defect line for `.yaawn/skills/yaawn-implement/SKILL.md`; the target fails with cause `yaawn-defect`, a second target in the lane still runs, and the result lists the defect and the To-unblock line. Once it is green, cover the cause's template in the payload's `failure-causes.test.ts` and its blocker in `unblock.test.ts`.
2. **[agents/lib]** Extend `installedPayloadPaths` (`yaawn-paths.ts`) with `.yaawn/.gitignore`, `.github/ISSUE_TEMPLATE/yaawn-*`, `.claude/rules/yaawn`, `.claude/skills/yaawn-*`, `.claude/output-styles/yaawn-*`, `.vibe/skills` and `.agents/skills/yaawn-*`, and add a matcher that tells whether a repo-relative path matches the list (the same pathspec semantics `outsideInstalledPayload` gives git). Extend `yaawn-paths.test.ts`: every path the agents, yaawn and github install-tasks targets overwrite on every install (`removeFirst` entries, the `gitignore` → `.yaawn/.gitignore` rename) is on the list, and the seed-only files are not; the matcher accepts listed paths and rejects `.yaawn/plans/…`, `.yaawn/metrics/…`, `.yaawn/adr/…`, `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md`, `.yaawn/yaawn-project-glossary.md` and `AGENTS.md`.
3. **[cli/link]** Export the linker's link paths as a read-only list derived from `LAYOUT` (`linker.ts`), with no production caller. In `link.test.ts`, check that every link path but the `AGENTS.md` file links matches `installedPayloadPaths` (imported from agents/lib), naming `AGENTS.md` as the one exception and why.
4. **[yaawn-implement]** Defect gate and non-blocking defects: a `yaawn-defect:` line counts only when the matcher from step 2 accepts its file; other lines are dropped; `outside: yaawn defect` without a counted line falls back to the blocked-step cause. A verdict `repaired` with counted defect lines keeps the lane going and the defects still reach the result. `guarded-repair.ts` and `verify-stage.ts` record the counted defects on the `SessionHandle` (`session-specs.ts`) next to `outOfIssue`. The result section dedupes defects and escapes file and symptom (no backticks, no newlines). Tests in `session-files.test.ts`, `verify-stage.test.ts` and `run-result.test.ts`: caps, dropped off-list lines, the fallback, `repaired` with defects, dedupe, escaping.
5. **[yaawn-implement]** Rule block: add `assets/installed-payload-block.md` — never edit, replace, or delete a file or link on the list `<installed-paths>`; the team's own yaawn files (plans, metrics, ADRs, roles, settings, definition of done, project glossary, the team's own instructions) stay editable, the verification commands file keeps its repair rule; a cause in a listed file is a yaawn defect: a first implement session or fix pass leaves its step unchecked with the note `yaawn defect: <file> — <symptom>`; a repair session writes the `yaawn-defect:` line and `outside: yaawn defect` only when the step or a blocking finding cannot be done without the file, otherwise it checks a non-blocking finding `not applied — yaawn defect` and writes `repaired`; a plan step that asks to change a listed file is blocked (`blocked: …`, rework the plan). `prompts.ts` fills `<installed-paths>` as code-span bullets and `session-specs.ts` appends the block to the implement, fix, verify-fix, repair and conflict sessions — not to summarize or review. In `session-prompt.md` and `fix-prompt.md`, the "never leave your step unchecked" lines name the yaawn-defect exception; `repair-block.md` adds the installed-payload exception to "You may repair anything inside the project", the `outside: yaawn defect` status and the `yaawn-defect:` line format; `conflict-prompt.md` says a clash in an installed yaawn file keeps main's version. `prompts.test.ts`: the block is appended to every writing session with the list filled and missing from summarize and review; the new `outside: yaawn defect` wording is pinned to the `yaawn-defect` cause id.
6. **[yaawn-implement]** Detection: reuse the repair guard's snapshot (`takeRepairSnapshot`, `changedIndexPaths`, `repair-guard.ts`) — export what the unguarded call sites need. First implement sessions (`implement-stage.ts`) and fix passes (`review-stage.ts`) snapshot before and after; guarded sessions (`guarded-repair.ts`, `verify-stage.ts`, `main-sync.ts`) filter the `changed` list they already have. Every changed path the matcher accepts is recorded on the `SessionHandle` with its stage and leaves the out-of-issue list. `run-result.ts` writes `**Installed yaawn files changed:**` with `` `<file>` — <stage> `` bullets (deduped per file and stage) after the yaawn defects; a snapshot error records one note for that session and never fails the lane; nothing is reverted. Tests in `repair-guard.test.ts` and `run-result.test.ts`: a listed path changed by an unguarded session is flagged with its stage, a replaced link is flagged, an unlisted path is not, the out-of-issue list drops flagged files, a snapshot error yields the note.
7. **[cli/metrics]** Add `yaawn-defect` to `FAILURE_CAUSES` (`cli/src/metrics/failure-causes.ts`: outside, not agent-tied) with the message key `metricsCauseYaawnDefect` in `cli/src/config/messages.ts` and `config/wizard.json` ("yaawn defect"); `failure-causes.test.ts` keeps both cause lists equal.
8. **[yaawn-design]** In `references/plan-review.md`'s self-check, flag every Files to Change path that matches `installedPayloadPaths` — an overnight run blocks a step that changes one; plan the change in the payload source or drop it.
9. **[yaawn-implement]** Docs: `yaawn-implement/SKILL.md` describes the rule block, the conflict line, the `yaawn-defect:` verdict lines and gate, the `yaawn-defect` cause that fails only its own target, and the two result sections; `packages/workflow/yaawn/metrics/README.md` and `.yaawn/metrics/README.md` list the `yaawn-defect` cause id.
