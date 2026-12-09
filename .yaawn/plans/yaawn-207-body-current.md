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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Type | Bug report, not story | The core is wrong behavior today (run edits the next update wipes, defects never reported); the report and the flag make the fixed behavior visible |
| 2 | Summary | One problem, for the Developer in a consumer project | They lose the run's change on the next update and the failure returns |
| 3 | Steps to reproduce | Follow the real run: a review finding points at an installed yaawn skill, the fix session changes it, the change shows only in the PR diff | Seen in a real consumer run, caught before merge |
| 4 | Frequency (bulk) | Happens whenever a review finding or a failing check points at an installed yaawn file, not in every run | Depends on where the cause lies |
| 5 | Current behavior | No writing stage forbids it and repair may change anything; the overnight review and the repair review leave these files out; the result is silent | Matches the observed run |
| 6 | Expected behavior | Writing stages leave installed yaawn files alone, report the cause as a yaawn defect, the result lists defects and flags any changed installed file; the team's own yaawn files stay editable | From the approved design |
| 7 | Environment (bulk) | Consumer project on @yaawn/workflow 1.0.1, no coding agent named; OS and browser not applicable | The bug lies in the run's rules, not the platform |
| 8 | Approach | Prompt rule first, no guard yet: one shared rule block in the implement (`session-prompt.md`), fix, verify-fix and repair prompts — never edit installed yaawn files; if the cause of a failure lies in one, name it as a yaawn defect in the verdict and leave the file as it is | Cheapest step; the guard waits until a flag shows the rule is not enough |
| 9 | Repair scope | The "You may repair anything inside the project" line in `packages/workflow/agents/skills/yaawn-implement/assets/repair-block.md` gets the installed-payload exception | The repair rules allow such edits today |
| 10 | Off-limits list | Filled into the prompt from `installedPayloadPaths` (`packages/workflow/agents/lib/yaawn-paths.ts`), plus `.yaawn/.gitignore` and `.github/ISSUE_TEMPLATE/yaawn-*`, which the list misses today | One list for the prompt rule and the review exclusion (`repair-guard.ts` already leaves these paths out of the repair review's diff) |
| 11 | List completeness | A test fails when the installer (`packages/workflow/config/install-tasks.json`, the agent linker) writes a path the off-limits list misses | Keeps the list in step with what install writes |
| 12 | Still editable | `.yaawn/plans/`, `metrics/`, `adr/`, `roles/`, settings, definition of done, project glossary, and the team's own instructions stay editable; the verification commands file keeps its existing repair rule | They are the team's own files, not payload |
| 13 | Payload defect | Reported, never patched; a lane it blocks stops with that note; the overnight result lists reported defects under "yaawn defects", with file and symptom | The defect reaches yaawn instead of being lost on the next update |
| 14 | Measuring | The run result flags any installed yaawn file a session changed, in every writing stage; it only detects and reverts nothing | A flagged edit is the signal to build the guard |
| 15 | yaawn repo | The same rule keeps runs off the `.yaawn/` copies; `packages/workflow/agents/` stays editable | In line with the two-copy ADR (package/yaawn-0001) |
| 16 | Out of scope | The edit guard (revert only payload edits, keep the rest, one more repair attempt with an off-limits note); a list of paths the team edits itself (`.yaawn-review-ignore`); warnings in `yaawn update` about local edits; other drift sources (prettier reformatting `.yaawn/` in consumer projects, a release for the review-diff route-group fix, the vitest cache folder in `packages/workflow/agents/`) | Later; the guard is built only once a flag shows up |
| 17 | Rollout flag | flag: no | Prompt rules and a run-result report only; no risky path to switch off |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
