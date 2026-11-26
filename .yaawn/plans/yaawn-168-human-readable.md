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
