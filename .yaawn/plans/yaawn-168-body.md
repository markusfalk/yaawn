<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want each acceptance criterion of a story to be ticked in its issue once the final verification has proven it, so that every closed story remains a record of which requirements were proven, ready for an audit, without anyone digging through the pull request.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a story whose acceptance criteria are each proven by a test or a manual check
  - [ ] **When** verify passes
    - [ ] **then** every criterion is ticked in the issue, whether a test or a confirmed manual check proved it
    - [ ] **then** every Given and When box above the criteria is ticked too
    - [ ] **then** the criteria are ticked whether or not verify opens a pull request
  - [ ] **When** verify ends without passing, because the criteria gate blocks, a verification command fails, or the developer declines a manual check
    - [ ] **then** no box in the Acceptance Criteria section is ticked, including boxes ticked earlier by a person or by a previous run
  - [ ] **When** the developer stops verify midway
    - [ ] **then** every box stays exactly as it was
- [ ] **Given** the ticks cannot be saved to the issue
  - [ ] **When** verify passes
    - [ ] **then** verify still passes and the pull request still opens
    - [ ] **then** the developer sees a warning that says how to set the ticks later
- [ ] **Given** an issue without acceptance criteria (refactor, bug report, spike, prototype, or other change)
  - [ ] **When** verify ends
    - [ ] **then** the issue body is unchanged

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today `/yaawn-verify` never touches the checkboxes in an issue's `## Acceptance Criteria` section. After this change, verify owns those boxes. A new script, `criteria-ticks.ts`, lives inside the verify skill. It has two pure functions: `tickCriteria` turns every `- [ ]` box in that section into `[x]`, and `clearCriteria` turns every box back into `[ ]`. "Pure" means they only take text and return text — they never call GitHub. A third function, `saveCriteriaTicks`, reads the issue body from GitHub, runs one of the two functions, and writes the body back. Only the marks change; every other character stays as it was. Boxes in code blocks, in HTML comments, and in other sections are left alone. An issue with no boxes in that section, such as a refactor or a bug report, is never written.

#### Which verify ending does what

```mermaid
flowchart TD
    V["/yaawn-verify run"] --> P{"Pre-flight"}
    P -- "failed matching overnight record" --> C["Clear every box"]
    P -- "any other pre-flight failure" --> N["No box changes"]
    P -- ok --> R{"Result"}
    R -- "verification command failed" --> C
    R -- "criteria gate blocked" --> C
    R -- "developer says a manual check fails" --> C
    R -- "developer stops for now" --> N
    R -- "everything passes" --> T["finish: tick every box"]
    C --> L["Move label back to implement"]
    T --> PR["Pull request step"]
```

Where a script already knows the run failed, the script clears the boxes itself: `summary` on a failed result, and `preflight` on a failed overnight record. Where only the agent knows — the criteria gate blocked, or the developer says a manual check fails — the skill runs a new command, `verify.ts clear-criteria <n>`. Clearing always happens before the label moves back to implement. Ticking happens in one place: `verify.ts finish`, after its checks pass and before the pull request step. It ticks even when verify may not open pull requests.

#### How a save stays safe

```mermaid
flowchart TD
    A["Read the body fresh"] --> B{"Any mark to change?"}
    B -- no --> D["Print 'already ticked' or 'already clear', no write"]
    B -- yes --> W["Write the body"]
    W --> RB{"Read back: marks match?"}
    RB -- yes --> OK["Print how many boxes changed"]
    RB -- "no, first time" --> A
    RB -- "no, second time" --> WARN["Return a WARN line"]
```

GitHub has no way to say "only save if nobody changed the issue since I read it". So the save reads the body right before writing, and reads it back after. If someone else's save wiped the new marks, it tries once more, then gives up with a warning. The body goes through a temporary file that is deleted afterwards, never through a shell. A failed save never fails verify: the pull request still opens, and the warning names the command to run again. After a failed tick, verify keeps the worktree and does not offer to remove it, because the rerun needs it.

#### Skill and website

The `/yaawn-verify` skill text gets the new `clear-criteria` command at the gate-block ending. Its manual-check question gets three clear answers: all checks hold, a check fails, or stop for now. Only "a check fails" clears the boxes. The verify card on the website gets one sentence about ticking.

#### Verification

Unit tests cover the pure functions on the story template, `[X]`, CRLF line endings, code blocks, comments, and other sections. Tests with a mocked `gh` cover the save: no write when nothing changes, exactly one retry, the warning text, and the temp file being removed. Tests on `verify.ts` check that each ending ticks, clears, or leaves the boxes alone as shown above.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does verify write the ticks without losing an edit someone makes to the issue at the same moment? | /yaawn-grill-design | Fetch the body right before writing, change only the `[ ]`/`[x]` marks inside the Acceptance Criteria section, skip the write when no mark changes, then read the body back and redo once from the fresh body if a stale save wiped the marks, else WARN. GitHub's issue edit has no compare-and-swap; an edit is lost only if it lands in the ~1 s between read and write, and GitHub keeps it in the issue's edit history. |
| 2 | After a failed save, what does the warning tell the developer to do to set the ticks later? | /yaawn-grill-design | `WARN acceptance criteria not ticked — <reason>; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts finish <n>`. The rerun re-checks the passed result and the pushed branch before ticking and finds the open pull request instead of opening a second; finish withholds the worktree-removal offer until the ticks are set. |
| 3 | Does a verify that reuses a matching overnight verification count as passing for ticking? | /yaawn-grill-design | Yes. A passed matching record ticks at finish like a live pass; a failed matching record counts as a failed verification command and clears every box. |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | `flag: no` from /yaawn-refine: low risk, easy to undo — a bad tick is visible and the next verify run fixes it; rollback is a revert |
| 2 | Domain access | The verify context owns ticking: new `skills/yaawn-verify/scripts/criteria-ticks.ts`, built on `lib/yaawn-gh` `gh()` and `lib/yaawn-markdown` section finding through their public exports | Only verify ever ticks, so the rule stays in its context; the implement and document contexts do not change |
| 3 | Pass hook | `verify.ts finish` ticks every box after its guards pass (summary passed or no commands configured, branch pushed and clean) and before the pull request step | finish is the single place every pass goes through, with or without a pull request; ticking is idempotent, so a rerun of finish is harmless |
| 4 | Fail hook | `verify.ts summary` clears on `Result: failed` before moving the label back; preflight clears on a failed matching overnight record; new `verify.ts clear-criteria <n>` runs at the gate-block ending and when the developer says a manual check fails | Scripted where a script already decides the failure; one command where only the model knows |
| 5 | Concurrency | Fresh read right before the write; only marks change; no write when nothing changes; read back and redo once, else WARN | GitHub has no compare-and-swap for issue edits; the window is about a second and the edit history keeps an overwritten edit |
| 6 | Boxes | Every `- [ ]` / `- [x]` / `- [X]` item, at any indentation, in the first level-2 `## Acceptance Criteria` section up to the next level-2 heading; fenced code and HTML comments skipped; `*`, `+` and numbered task items left as they are; tick writes `[x]`, clear writes `[ ]`; every other byte kept as read, CRLF and trailing whitespace included | Matches the story template and implement's parser; the issue's edit history shows only the marks that moved |
| 7 | Scope detection | Tick or clear only when that section holds at least one `- [ ]` box; any other body gets no write | Works for every issue type without a label lookup and never edits a body with nothing to tick |
| 8 | Save failure | Warn-only, never fails verify or blocks the pull request; tick failure: `WARN acceptance criteria not ticked — <reason>; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts finish <n>` and no worktree-removal offer; clear failure: `WARN acceptance criteria not cleared — <reason>; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts clear-criteria <n>` | Same shape as the state-label warning; the tick rerun stays guarded by the proof and needs the worktree; workflow ADR-0001: the warning points at a rerun command, never at a standalone skill |
| 9 | Manual-check answer | Step 5 asks with three explicit answers: all checks hold → finish; a check fails → `verify.ts clear-criteria <n>`, `--outcome failed`; stop for now → no script, `--outcome failed`; an unclear answer is asked again | Only an explicit failing check clears; a pause never wipes ticks |
| 10 | Pre-flight failures | A pre-flight failure (prototype, unreadable labels, active run, any FAIL other than a failed matching overnight record) changes no box | No verification ran, so there is no result — like a stop midway |
| 11 | Overnight reuse | A passed matching overnight record ticks at finish; a failed one clears | The commands ran on byte-identical code; the gate and manual checks still run live |
| 12 | Interfaces | `criteria-ticks.ts` exports pure `tickCriteria(body)` / `clearCriteria(body)` returning the new body and the number of marks changed, and `saveCriteriaTicks(issue, "tick" \| "clear")` returning a warning line or null, never throwing; `finish` and `summary` keep their signatures and return values | Pure transform is unit-testable; no existing caller breaks |
| 13 | Write path | Read with `gh issue view <n> --json body --jq .body`; write with `gh issue edit <n> --body-file <file>` through `gh()` (execFile, no shell); the file sits in a fresh `mkdtemp` folder under the OS temp dir and is removed in `finally`; issue numbers digits-only | Security (A05): the body never passes through a shell or a string-built command, and no body file is left behind |
| 14 | Output lines | One line per outcome: `acceptance criteria: ticked <k> boxes in #<n>`, `… cleared <k> boxes in #<n>`, `… already ticked in #<n>`, `… already clear in #<n>`, or `no acceptance criteria in #<n> — issue unchanged`; never body content | Security (A09): visible in the session log without leaking content |
| 15 | Order on fail | Boxes clear before the label moves back | The issue never shows "back to implement" with unproven ticks |
| 16 | Website | Only the `/yaawn-verify` skill card in `index.html` changes | User's choice; website ADR-0002 puts `index.html` in the plan when a concept changes |
| 17 | Payload edits | Every skill, script, and test change is made in `packages/workflow/agents/`, then `npm run sync:self` updates `.yaawn/` | `AGENTS.md` and package ADR-0001; `npm test` fails while the copies differ |
| 18 | Pass means | Ticks are set only when the whole verify passes, never per criterion on a partly failing run | A tick must mean proven on the final code |
| 19 | Moment | Ticks appear in one go when verify passes, after the manual checks are confirmed; the overnight verification never touches the issue | All proof is in by then |
| 20 | Manual criteria | Ticked once the developer confirms the manual check during verify | A fully proven story ends fully ticked |
| 21 | Given and When boxes | Ticked once every criterion beneath them is ticked | The section reads as complete |
| 22 | Proof form | Ticks only, no proof comment | Smallest version; the merged pull request holds the test details |
| 23 | Re-runs | The latest verify run wins; a blocked criteria gate, a failed verification command, or a declined manual check clears every box | The merged issue reflects the final code |
| 24 | Hand ticks | Yaawn owns every box in the Acceptance Criteria section and clears hand ticks on a failing run | A tick in the audit trail always means proven |
| 25 | Stop midway | Stopping verify midway changes no box | A stopped run has no result |
| 26 | No pull request | Criteria are ticked when verify passes, even when setup does not let verify open pull requests | The proof exists either way |
| 27 | Save fails | Verify still passes and the pull request still opens, with a warning that says how to set the ticks later | Same as a failed label move; a GitHub hiccup must not hold up a green pull request |
| 28 | Scope | Only issues with acceptance criteria (stories) are ticked; refactor, bug report, spike, prototype, and other issues stay unchanged | Only the story template has criteria checkboxes |
| 29 | Value type | Customer | Makes yaawn more useful to teams already using it who face audits |

### Files to Change

- `packages/workflow/agents/skills/yaawn-verify/scripts/criteria-ticks.ts`
- `.yaawn/skills/yaawn-verify/scripts/criteria-ticks.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/criteria-ticks.test.ts`
- `.yaawn/skills/yaawn-verify/scripts/criteria-ticks.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`
- `.yaawn/skills/yaawn-verify/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`
- `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `.yaawn/skills/yaawn-verify/SKILL.md`
- `index.html`

### LLM Plan

1. **[verify]** Vertical slice: a passing verify ticks the story's boxes. Add `packages/workflow/agents/skills/yaawn-verify/scripts/criteria-ticks.ts` with a pure `tickCriteria(body)` (returns `{ body, changed }`; ticks every `- [ ]` box in the first level-2 `## Acceptance Criteria` section up to the next level-2 heading, using the section finding of `packages/workflow/agents/lib/yaawn-markdown.ts`, unchanged) and `saveCriteriaTicks(issue, "tick")`, which reads the body with `gh issue view <n> --json body --jq .body` through `gh()` from `packages/workflow/agents/lib/yaawn-gh.ts` (unchanged) and writes it with `gh issue edit <n> --body-file <file>` (file in a fresh `mkdtemp` folder under `os.tmpdir()`, removed in `finally`). In `verify.ts` `finish()`, call it after the summary and branch guards pass and before the pull request step. Prove it with one test in `verify.test.ts` (gh mocked with the existing `vi.mock` of `lib/yaawn-gh`): `finish` on a story body with unticked Given/When/then boxes writes the body with every box ticked. Green before any further test.

2. **[verify]** Complete the pure transform in `criteria-ticks.ts`: add `clearCriteria(body)` (writes `[ ]`) next to `tickCriteria` (writes `[x]`); both count only `- [ ]` / `- [x]` / `- [X]` list items at any indentation; skip lines inside fenced code blocks and HTML comments; leave `*`, `+` and numbered task items as they are; touch nothing after the section's end, including a second `## Acceptance Criteria` heading; keep every other byte as read, CRLF line endings and trailing whitespace included; return the number of marks changed. Tests in `criteria-ticks.test.ts`: the story template's nested tree ticks fully and clears fully; `[X]` counts as ticked; already ticked → `changed: 0`; no section and a section without boxes → `changed: 0` and the body unchanged; `* [ ]`, `+ [ ]`, `1. [ ]` untouched; boxes in fences and comments untouched; CRLF body keeps CRLF; boxes in other sections untouched.

3. **[verify]** Make `saveCriteriaTicks(issue, mode)` safe and warn-only in `criteria-ticks.ts`: validate the issue number as digits only; fetch the body right before writing; with no box in the section print `no acceptance criteria in #<n> — issue unchanged` and write nothing; with nothing to change print `acceptance criteria: already ticked in #<n>` / `already clear in #<n>` and write nothing; otherwise write, then read back — if the section's marks do not all match the target, redo once from the fresh body, and if they still differ return the warning. On success print `acceptance criteria: ticked <k> boxes in #<n>` / `cleared <k> boxes in #<n>`. Any gh error (network, auth, permission) returns the warning, never throws: tick → `WARN acceptance criteria not ticked — <first line of the error>; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts finish <n>`; clear → `WARN acceptance criteria not cleared — <first line of the error>; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts clear-criteria <n>`. Never print body content. Tests in `criteria-ticks.test.ts` with gh mocked: no-box and unchanged bodies make no `issue edit` call; a stale read-back triggers exactly one redo; a second stale read-back returns the warning; a failing `gh` returns the right warning per mode; the temp file is removed after success and after failure.

4. **[verify]** Finish the pass path in `verify.ts` `finish()`: print a returned tick warning, still run the pull request step (or its not-enabled notice) and the label removal, withhold the worktree-removal offer and print one line that the worktree stays until the rerun sets the ticks, and still return `true`. Tests in `verify.test.ts`: ticks with pull requests enabled and with the not-enabled notice; ticks when no verification commands are configured; a failed save keeps the pull request and label removal, prints the warning with the `finish` rerun command, and prints no removal offer; a second `finish` on an already ticked body makes no `issue edit` call; a failing summary or branch guard makes no tick call.

5. **[verify]** Clear on every failing ending in `verify.ts`: in `summary()`, on a failed result call `saveCriteriaTicks(issue, "clear")` and print a returned warning before `moveStateLabel(issue, { back: "implement" })`; in `preflight()`, when `overnightVerificationFailures()` returns its failure (the failed matching record, "relaunch /yaawn-implement"), clear before printing the FAIL; add the subcommand `clear-criteria <n>` to `parseInvocation()` and `main()` — it runs the clear, prints a warning, exits 0 when gh fails and 1 on missing or non-digit arguments. Tests in `verify.test.ts`: summary failed clears before the label moves back; summary passed makes no body call; a failed matching overnight record clears; a passed matching record makes no body call; other pre-flight failures make no body call; `clear-criteria` parses `<digits>` and rejects missing, `#12`, and non-digit arguments.

6. **[verify]** Update `packages/workflow/agents/skills/yaawn-verify/SKILL.md`: step 2's gate-block ending runs `verify.ts clear-criteria <issue>` and then `state-label.ts <issue> back implement`; step 5 asks with three explicit answers — all checks hold (go to step 6), a check fails (run `verify.ts clear-criteria <issue>`, record `--outcome failed`), stop for now (no script, record `--outcome failed`) — and asks again on an unclear answer, never guessing; step 6 relays a `WARN acceptance criteria not ticked` line with its rerun command in one line and says the worktree stays until the rerun sets the ticks; state that a passing verify ticks every box in the story's Acceptance Criteria section, that pre-flight failures and a stop change no box, and that issues without the section stay unchanged; adjust "Record the usage" for the step-5 answers. Then run `npm run sync:self` so the `.yaawn/` copies of every changed payload file match `packages/workflow/agents/`.

7. **[website]** In `index.html`, extend the `/yaawn-verify` skill card (`#skill-yaawn-verify`) by one sentence: a passing verify ticks the story's acceptance criteria in the issue, and a failing one clears them. Leave the verify flow template unchanged.
