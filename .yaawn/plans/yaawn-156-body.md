<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner triaging the issue board, I want every state label on an issue to name the pipeline step that comes next, so that I can tell at a glance which step an issue is waiting for without opening the issue.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a newly created yaawn issue
  - [ ] **When** I view its labels
    - [ ] **then** it carries the state label "Yaawn: To Be Refined", naming refinement as the next step
- [ ] **Given** an issue labelled "Yaawn: To Be Refined"
  - [ ] **When** the refine step saves the issue
    - [ ] **then** its state label is "Yaawn: To Be Designed"
- [ ] **Given** an issue labelled "Yaawn: To Be Designed"
  - [ ] **When** the design step completes
    - [ ] **then** its state label is "Yaawn: To Be Documented"
- [ ] **Given** an issue labelled "Yaawn: To Be Documented"
  - [ ] **When** the document step saves the plan
    - [ ] **then** its state label is "Yaawn: To Be Implemented"
- [ ] **Given** an issue labelled "Yaawn: To Be Implemented"
  - [ ] **When** the implement step finishes
    - [ ] **then** its state label is "Yaawn: To Be Verified"
- [ ] **Given** an issue labelled "Yaawn: To Be Verified"
  - [ ] **When** verification completes
    - [ ] **then** its state label is removed
- [ ] **Given** a prototype issue labelled "Yaawn: To Be Implemented"
  - [ ] **When** the implement step finishes
    - [ ] **then** its state label is "Yaawn: To Be Extracted", not "Yaawn: To Be Verified"
- [ ] **Given** a prototype issue labelled "Yaawn: To Be Extracted"
  - [ ] **When** the extract-learnings step finishes
    - [ ] **then** its state label is removed
- [ ] **Given** a spike issue
  - [ ] **When** refinement ends
    - [ ] **then** its state label is still "Yaawn: To Be Refined"
- [ ] **Given** an issue that a step sends back, e.g. verification fails and returns it to implementation
  - [ ] **When** the issue is waiting for that earlier step again
    - [ ] **then** its state label names that step again, e.g. "Yaawn: To Be Implemented"
- [ ] **Given** an open issue in any state at the time the migration runs
  - [ ] **When** the migration runs
    - [ ] **then** it catches all states present at that moment: every open issue ends up with the correct new state label, whether it carried an old label ("Yaawn: Ready To Implement" becomes "Yaawn: To Be Implemented"; "Yaawn: To Be Refined" keeps its name), a new label already, both, or no state label
- [ ] **Given** any yaawn issue
  - [ ] **When** I view its labels
    - [ ] **then** its type label, value labels, and implementation-group labels are unchanged by this story

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today an issue keeps "Yaawn: To Be Refined" until `/yaawn-document` swaps it for "Yaawn: Ready To Implement" — and only when no question is open. After this change, every issue carries exactly one **state label**: a label that names the pipeline step the issue waits for next. Each step moves the label forward when it finishes. When work goes backwards, the label moves back with it. Type, value, and implementation-group labels stay as they are.

```mermaid
stateDiagram-v2
    state "Yaawn: To Be Refined" as Refined
    state "Yaawn: To Be Designed" as Designed
    state "Yaawn: To Be Documented" as Documented
    state "Yaawn: To Be Implemented" as Implemented
    state "Yaawn: To Be Verified" as Verified
    state "Yaawn: To Be Extracted" as Extracted
    [*] --> Refined: issue created
    Refined --> Refined: refine (spike)
    Refined --> Designed: refine
    Designed --> Documented: design
    Documented --> Implemented: document
    Implemented --> Verified: implement
    Implemented --> Extracted: implement (prototype)
    Verified --> Implemented: verify failed or blocked
    Verified --> [*]: verify finish
    Extracted --> [*]: extract-learnings
```

#### How the pieces fit together

One shared label module, `yaawn-labels.ts`, owns every state label and one transition table. The table takes the step that just finished and the issue's type, and returns the next label. Steps that a script runs import the module directly. Steps that the model runs from a SKILL.md call a small command-line tool, `state-label.ts`, with the name of the finished step (or `back <step>` to move backwards). The tool accepts only a digits-only issue number and a step name from a fixed list.

```mermaid
flowchart LR
    subgraph Scripts["Script-driven steps"]
        D["document save"]
        I["implement lane runner"]
        V["verify summary and finish"]
    end
    subgraph Skills["Model-driven steps"]
        R["refine"]
        G["design"]
        E["extract-learnings"]
        C["implement claim, verify gate"]
    end
    CLI["state-label.ts"]
    LIB["yaawn-labels.ts: state labels + transition table"]
    GH[("GitHub issue labels")]
    Scripts --> LIB
    Skills --> CLI --> LIB
    LIB --> GH
```

#### Moving a label safely

A step moves the label as its last action, and only after its save succeeded — a failed or stopped step moves nothing. The new label is added first, then every other state label is removed, so an issue never ends up with none. Running the move twice changes nothing. GitHub cannot save the body and the labels in one transaction, so if the label call fails, the step prints one warning with the exact command to rerun and still counts as done.

#### Readiness and claiming work

`/yaawn-document` now always sets "To Be Implemented", even with open questions; `/yaawn-implement` answers them. `--ready` picks issues labelled "To Be Implemented" and assigned to you. An unassigned one still stops the run, now with a hint to run `/yaawn-implement <issue>`. No code knows the old "Ready To Implement" label any more, and there is no fallback for it.

#### Docs and migration

The glossary, the issue-writing guide, the website's labels table, and every affected SKILL.md switch to the new names; `npm run sync:self` copies the changes into `.yaawn/`. Right after the merge, the developer runs a short list of `gh` commands once: "Ready To Implement" issues move to "To Be Implemented", typed issues with no state label and no open pull request get "To Be Refined", and the old label is deleted. Running them before the merge would let the old `/yaawn-document` add the old label again.

#### Verification

Unit tests cover the transition table, the add-before-remove rule, the command-line tool's input checks and its warning path, the document save, the implement lane runner, and verify. The moves the model makes (refine, design, extract-learnings, a refined spike) and the migration are listed as manual checks.

### Questions

| #   | Questions                                                                                                  | Owner               | Answer                                                                                                                                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | How does each skill swap the state label atomically with its save, so a failed step never moves the label? | /yaawn-grill-design | Each step moves the label as its last action, only after its save succeeded, so a failed save never reaches the label call. The new label is added before every other state label is removed (idempotent, never zero). A label failure prints one warning with the exact rerun command and the step still counts as done — GitHub has no transaction across body and labels. |
| 2   | Which docs and glossary entries (e.g. the Label lifecycle row) must be updated to the new label chain?     | /yaawn-grill-design | `agents/yaawn-glossary.md` (Label lifecycle and Implementation group rows), `agents/yaawn-issue-writing.md` step 5, `index.html` (Repository labels table and every state-label mention), and the SKILL.md of refine, design, document, implement, verify, write-spike and extract-learnings; the project glossary gains "State label". |
| 3   | How is the migration of all open issues executed, script or manually?                                      | /yaawn-grill-design | Manually: the developer runs the gh commands listed under "Post-merge" below, right after the pull request merges. No migration script.                                                                                                                                                                                                  |

### Design Decisions

| #   | Decision               | Choice                                                                                                                                                                                         | Rationale                                                                                                                                                         |
| --- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy       | Ship directly (no flag)                                                                                                                                                                        | `flag: no` recorded in /yaawn-refine: small, safe change — renaming labels carries no runtime risk; rollback is a revert                                         |
| 2   | Domain access          | `packages/workflow/agents/lib/yaawn-labels.ts` public API (state labels, transition table, set/clear helpers): scripts import it, model-driven skills call the `state-label.ts` CLI          | The shared label module already owns `ensureLabel`, value and group labels; one owner for every state label and rule                                              |
| 3   | Transition API         | Skills name the finished step: `state-label.ts <issue> <refine\|design\|document\|implement\|verify\|extract>` or `state-label.ts <issue> back <step>`                                         | One code table decides the next label (spike after refine keeps To Be Refined; prototype after implement → To Be Extracted; verify/extract remove it), unit-tested in one place |
| 4   | Atomicity              | Label moves last, only after the step's save succeeded (before the usage recorder); add new before removing other state labels; idempotent; failure warns with the rerun command               | GitHub has no transaction across body and labels; an issue never has zero state labels; a failed save never moves the label                                      |
| 5   | Readiness              | /yaawn-document always sets To Be Implemented, even with unanswered questions; `--ready` selects To Be Implemented + assigned to @me                                                         | Matches the AC; /yaawn-implement answers open questions and self-assignment stays the claim                                                                      |
| 6   | Unassigned issues      | `--ready` keeps the FAIL for unassigned To Be Implemented issues; its hint points to `/yaawn-implement <issue>`                                                                                | Assigning alone would hit "Not ready" when questions are open                                                                                                     |
| 7   | Send-backs             | /yaawn-verify `Result: failed` and a blocked acceptance-criteria gate → To Be Implemented; implement pre-flight "Not ready" moves no label                                                   | Pre-flight is a read-only check over many issues; rerunning design/document sets the label on completion                                                          |
| 8   | Hooks                  | Implement: `parallel.ts` after `finishLane` marks a lane done. Verify fail: `verify.ts summary`. Design: after the handover check, before the recorder. Refine: after the save and any re-type swap | Deterministic code where a script owns the outcome; failed or stopped lanes keep To Be Implemented                                                                |
| 9   | Label look             | Every state label uses color `febc2e`, description "Waiting for /yaawn-<step>", created on first use by `ensureLabel`                                                                         | One visual family on the board                                                                                                                                    |
| 10  | Legacy label           | No helper or `--ready` query knows "Yaawn: Ready To Implement" after this change                                                                                                               | Manual one-off migration; no compat code (spirit of ADR installer/0003)                                                                                           |
| 11  | Migration              | Manual gh commands run by the developer right after merge; Ready To Implement → To Be Implemented; Yaawn-typed open issues with no state label and no open closing PR → To Be Refined; old label deleted | Running before merge lets main's old /yaawn-document re-add Ready; deleting avoids a dead label in the picker                                                    |
| 12  | Website                | `index.html` is in Files to Change                                                                                                                                                             | Settled by ADR website/yaawn-0002: a concept change updates the website in the same change                                                                        |
| 13  | Label chain            | Yaawn: To Be Refined → To Be Designed → To Be Documented → To Be Implemented → To Be Verified → removed                                                                                        | Each state label names the next pipeline step, always with the "Yaawn: " prefix                                                                                   |
| 14  | Prototype path         | After implement: To Be Extracted, removed when extract-learnings finishes                                                                                                                      | Prototypes never go to verification                                                                                                                               |
| 15  | Spike carve-out        | Keeps To Be Refined after refinement                                                                                                                                                           | A spike is answered by a human, it never moves down the pipeline                                                                                                  |
| 16  | Backwards moves        | Label moves back with the issue                                                                                                                                                                | The label always names the step the issue is actually waiting for                                                                                                 |
| 17  | Unchanged labels       | Type labels, value labels, and implementation-group labels stay                                                                                                                                | Only the state labels are reworked                                                                                                                                |
| 18  | Value type             | Efficiency                                                                                                                                                                                     | Less time spent inferring an issue's state from its body                                                                                                          |

### Files to Change

- `packages/workflow/agents/lib/yaawn-labels.ts`
- `packages/workflow/agents/lib/yaawn-labels.test.ts`
- `packages/workflow/agents/lib/yaawn-worktree-names.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/state-label.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/state-label.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/plan-body.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/plan-body.test.ts`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `packages/workflow/agents/skills/yaawn-refine/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-extract-learnings/SKILL.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-issue-writing.md`
- `.yaawn/lib/yaawn-labels.ts`
- `.yaawn/lib/yaawn-labels.test.ts`
- `.yaawn/lib/yaawn-worktree-names.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/state-label.ts`
- `.yaawn/skills/yaawn-implement/scripts/state-label.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lanes.ts`
- `.yaawn/skills/yaawn-implement/scripts/preflight.ts`
- `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-document/scripts/save-plan.ts`
- `.yaawn/skills/yaawn-document/scripts/save-plan.test.ts`
- `.yaawn/skills/yaawn-document/scripts/plan-body.ts`
- `.yaawn/skills/yaawn-document/scripts/plan-body.test.ts`
- `.yaawn/skills/yaawn-document/SKILL.md`
- `.yaawn/skills/yaawn-verify/scripts/verify.ts`
- `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`
- `.yaawn/skills/yaawn-verify/scripts/pull-request.ts`
- `.yaawn/skills/yaawn-verify/scripts/pull-request.test.ts`
- `.yaawn/skills/yaawn-verify/SKILL.md`
- `.yaawn/skills/yaawn-refine/SKILL.md`
- `.yaawn/skills/yaawn-design/SKILL.md`
- `.yaawn/skills/yaawn-write-spike/SKILL.md`
- `.yaawn/skills/yaawn-extract-learnings/SKILL.md`
- `.yaawn/yaawn-glossary.md`
- `.yaawn/yaawn-issue-writing.md`
- `index.html`

### LLM Plan

1. **[workflow lib → document]** Vertical slice: /yaawn-document's save moves the issue to "Yaawn: To Be Implemented". In `packages/workflow/agents/lib/yaawn-labels.ts` add the state labels (To Be Refined, To Be Designed, To Be Documented, To Be Implemented, To Be Verified, To Be Extracted — all `Yaawn: ` prefixed, color `febc2e`, description `Waiting for /yaawn-<step>`), a pure transition table `nextStateLabel(finishedStep, labels)` and `stateLabelFor(step)` for send-backs, `setStateLabel(issue, label)` (ensure the label exists via `ensureLabel` → add it → then remove every other state label the issue carries; idempotent; touches no type, value or group label) and `clearStateLabels(issue)`. In `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts` `save`, replace `removeRefinementLabel` and `markReady` with one `setStateLabel` call for the finished step `document`, after the body save and before the value-class step; it always sets To Be Implemented (no question gate) and on failure prints one `WARN` line with the rerun command `npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <issue> document`. Prove it first with one test in `save-plan.test.ts`: saving a plan for an issue labelled To Be Documented adds To Be Implemented and removes To Be Documented — green before any other test.
2. **[workflow lib]** Cover the lifecycle rules in `packages/workflow/agents/lib/yaawn-labels.test.ts`: refine → To Be Designed; refine on a `Yaawn: Spike` issue → no change; design → To Be Documented; document → To Be Implemented; implement → To Be Verified; implement on a `Yaawn: Prototype` issue → To Be Extracted; verify and extract → no state label; `back <step>` → that step's label; `setStateLabel` adds before it removes, is a no-op when already set, removes a second stray state label, and never touches type, value or implementation-group labels (AC-12). Replace every `readyLabel` use in `yaawn-labels.test.ts` and `yaawn-worktree-names.test.ts`, then delete `readyLabel` from `yaawn-labels.ts`.
3. **[workflow document]** Remove the now-dead `readyBlocker` from `packages/workflow/agents/skills/yaawn-document/scripts/plan-body.ts` with its tests in `plan-body.test.ts`, and the local `refinementLabel` and ready color/description constants from `save-plan.ts`. Update `save-plan.test.ts` for To Be Refined → To Be Implemented (both labels present before the save → only To Be Implemented after) and for a label failure that warns while the save still succeeds. Update `packages/workflow/agents/skills/yaawn-document/SKILL.md` (step 5 Save): the save moves the state label to To Be Implemented, creating it if missing; drop the "Ready To Implement only without open questions" wording.
4. **[workflow implement]** Add the CLI `packages/workflow/agents/skills/yaawn-implement/scripts/state-label.ts`: `state-label.ts <issue> <refine|design|document|implement|verify|extract>` and `state-label.ts <issue> back <refine|design|document|implement|verify|extract>`. Accept the issue only as digits and the step only from that allowlist; anything else prints the usage and exits 1. Read the issue's labels, apply the table from step 1, run `gh` only through the existing args-array helpers (never a shell string), and print `state label: #<issue> → <label|none>`; any `gh` error prints `WARN state label not moved — <cause>; rerun: <exact command>` and exits 0, so it never blocks a step. Test it in `state-label.test.ts`: valid forward and back calls, rejected issue and step values, and the warn path.
5. **[workflow implement]** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, once `finishLane` has set a lane to `done`, call `setStateLabel` for the finished step `implement` (prototype → To Be Extracted, else To Be Verified), warn-only; a `failed` or stopped lane changes no label. Test both in `parallel.test.ts` (AC-5, AC-7). In `lanes.ts`, `--ready` selects open issues labelled To Be Implemented and assigned to @me; in `preflight.ts` the unassigned FAIL reads `open issues labelled "Yaawn: To Be Implemented" with no assignee: #<n>, … — run /yaawn-implement <issue> for each one first`; update `preflight.test.ts`.
6. **[workflow implement]** Update `packages/workflow/agents/skills/yaawn-implement/SKILL.md`: the argument description and the Lanes bullet name To Be Implemented; "Nothing to implement" and "Unassigned ready issues" name To Be Implemented and the new hint; step 2 replaces the manual `gh label create` / `--add-label "Yaawn: Ready To Implement"` with `npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <target> back implement` plus `gh issue edit "<target>" --add-assignee @me`; the final result says a done lane now carries To Be Verified (prototype: To Be Extracted).
7. **[workflow verify]** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, `summary` calls `setStateLabel` for `back implement` when it prints `Result: failed` (warn-only; the overnight lane's own verify stage stays untouched); `finish` replaces `removeReadyLabel` with `clearStateLabels` next to the group-label removal, and `removeReadyLabel` is deleted from `pull-request.ts`. Update `verify.test.ts` (failed summary → To Be Implemented, AC-10; finish clears every state label, AC-6) and `pull-request.test.ts`. Update `packages/workflow/agents/skills/yaawn-verify/SKILL.md`: when the acceptance-criteria gate blocks, run `npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <issue> back implement` before stopping; `Result: failed` says the label moves back to To Be Implemented; step 6 says `finish` removes the state label.
8. **[workflow refine, design, extract-learnings]** Wire the model-driven steps to the CLI, each as the step's last action after its save succeeded: `packages/workflow/agents/skills/yaawn-refine/SKILL.md` runs `state-label.ts <issue> refine` after the save and any re-type swap (replace "leave To Be Refined"; the spike case keeps To Be Refined through the table; the flag follow-up issue stays To Be Refined); `packages/workflow/agents/skills/yaawn-write-spike/SKILL.md` keeps "a spike keeps To Be Refined" in line with that; `packages/workflow/agents/skills/yaawn-design/SKILL.md` narrows "Out of scope: editing the issue" and the hard rule to allow the state label move only, runs `state-label.ts <issue> design` in step 5 after the handover check and before the usage recorder, and its pipeline summary says `/yaawn-document` moves the label to To Be Implemented; `packages/workflow/agents/skills/yaawn-extract-learnings/SKILL.md` runs `state-label.ts <issue> extract` on every outcome before it ends (rejected and closed issues included).
9. **[docs, website]** Update `packages/workflow/agents/yaawn-glossary.md` (Label lifecycle row to the new chain incl. prototype, spike and send-backs; Implementation group row: "ready issues" → issues labelled To Be Implemented), `packages/workflow/agents/yaawn-issue-writing.md` step 5, and `index.html`: the Repository labels table gets one row per state label with who sets it and when it is removed, and every other "Ready To Implement" mention moves to the new names.
10. **[workflow package]** Run `npm run sync:self` so every `.yaawn/` copy matches `packages/workflow/agents/`. In the progress log's "Manual checks", list: AC-1 (a new issue from a template carries To Be Refined), AC-2 and AC-3 (refine and design move the label through `state-label.ts`), AC-8 (extract-learnings removes it), AC-9 (a refined spike keeps To Be Refined), and AC-11 (the post-merge migration below, done after merge).

Post-merge (the developer, by hand — not a /yaawn-implement step; run it only after the pull request is merged):

1. Move every open Ready To Implement issue to To Be Implemented:

   ```sh
   gh label create "Yaawn: To Be Implemented" --color febc2e --description "Waiting for /yaawn-implement" --force
   gh issue list --state open --label "Yaawn: Ready To Implement" --limit 1000 --json number --jq '.[].number' \
     | xargs -I{} gh issue edit {} --add-label "Yaawn: To Be Implemented" --remove-label "Yaawn: Ready To Implement" --remove-label "Yaawn: To Be Refined"
   ```

2. Give To Be Refined to every open issue that has a Yaawn type label (Story, Refactor, Spike, Bug, Prototype, Other), no state label, and no open pull request that closes it:

   ```sh
   PR_ISSUES=$(gh pr list --state open --limit 1000 --json closingIssuesReferences --jq '[.[].closingIssuesReferences[].number]')
   gh issue list --state open --limit 1000 --json number,labels \
     | jq -r --argjson pr "$PR_ISSUES" '.[] | select([.labels[].name] | any(. == "Yaawn: Story" or . == "Yaawn: Refactor" or . == "Yaawn: Spike" or . == "Yaawn: Bug" or . == "Yaawn: Prototype" or . == "Yaawn: Other")) | select([.labels[].name] | any(startswith("Yaawn: To Be ") or . == "Yaawn: Ready To Implement") | not) | select(.number as $n | $pr | index($n) | not) | .number' \
     | xargs -I{} gh issue edit {} --add-label "Yaawn: To Be Refined"
   ```

3. Check that no open issue still carries the old label — this must print `0`:

   ```sh
   gh issue list --state open --label "Yaawn: Ready To Implement" --json number --jq 'length'
   ```

4. Delete the old label: `gh label delete "Yaawn: Ready To Implement" --yes`.
