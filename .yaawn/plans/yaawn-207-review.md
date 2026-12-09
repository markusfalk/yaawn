# Review: #207

## Verdict

blocking: 6
findings: 7

- Correctness & robustness, cycle 1, part 1 of 2: The defect gate and reporting have correctness gaps, and two new test cases contradict the gate and will fail.
- Correctness & robustness, cycle 1, part 2 of 2: The changes in this part are consistent with the implementation plan; I found no correctness or robustness problems in their diff.
- Correctness & robustness, cycle 1, whole-change pass: The shared matcher, defect reporting, verification handling, and lane blocker fit across the two parts. I found no additional cross-part correctness problems. The earlier combined review report does not yet exist.
- Security & privacy, cycle 1, part 1 of 2: The installed-file watcher can persist ignored sensitive files in the repository's object database. This privacy issue should be fixed before merging.
- Security & privacy, cycle 1, part 2 of 2: No security or privacy problems found in this part; it is good enough to ship from this perspective.
- Security & privacy, cycle 1, whole-change pass: The session integration and installed-payload reporting reveal no additional cross-part security or privacy findings. The privacy issue identified in part 1 remains relevant to the overall change.
- API & contract design, cycle 1, part 1 of 2: The new failure cause, repair verdict fields, and result sections are coherent from the API and contract design perspective.
- API & contract design, cycle 1, part 2 of 2: The interface changes in this part are good enough to ship from the API and contract design perspective.
- API & contract design, cycle 1, whole-change pass: The verdict format, installed-path contract, target results, and metrics align across the parts. The change is good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 2: The installed-file watcher can repeatedly block all lanes on work proportional to unrelated files in a project-owned skills directory.
- Performance & scalability, cycle 1, part 2 of 2: The changes in this part are good enough to ship from the performance and scalability perspective.
- Performance & scalability, cycle 1, whole-change pass: The watcher and its stage integrations reveal no additional cross-part performance findings. The snapshot cost is already reported in part 1.
- Accessibility, cycle 1, part 1 of 2: The changed run-result output is readable and conveys its status in text. This part is good enough to ship from the accessibility perspective.
- Accessibility, cycle 1, part 2 of 2: The user-facing failure label and unblock guidance are accessible within this perspective; this part is good enough to ship.
- Accessibility, cycle 1, whole-change pass: The result output, unblock guidance, and metrics label are consistent across the parts. The change is good enough to ship from the accessibility perspective.
- Maintainability & clean code, cycle 1, part 1 of 2: The installed-file detection and prompt changes are generally understandable, but the new prompt tests mock a project module against the repository's test rules. The detection documentation also describes an obsolete implementation.
- Maintainability & clean code, cycle 1, part 2 of 2: The changes in this part are clear and maintainable and are good enough to ship from this perspective.
- Maintainability & clean code, cycle 1, whole-change pass: The shared detection, session integration, and reporting fit together without additional cross-part maintainability findings. The issues identified in the part reports remain for the combined review.

## Blocking findings

### 1. Update the outside-defect tests to supply a counted defect

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts:535`
- **What is wrong:** This case expects `outside: yaawn defect` without a defect line to remain an outside verdict, while the new gate correctly turns it into `blocked`. The cause-id case at line 569 has the same contradiction and expects `yaawn-defect` instead of `blocked-step`. Both cases fail, preventing the verification suite from passing.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`, provide a valid installed-file defect line in both outside-defect cases and retain the separate test for the no-line fallback.
- **Action:** fixed — both outside-defect cases now carry an installed-file `yaawn-defect:` line; no-line fallback test kept, `session-files.test.ts`

### 2. Detect changes to ignored installed files

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.ts:65`
- **What is wrong:** The reused repair snapshot enumerates untracked files with `git ls-files --others --exclude-standard`. If a project ignores its installed `.yaawn/` payload or agent links, an edit to an ignored, untracked installed file is absent from both snapshots, so the session reports no change and no skipped check. Plan step 6 requires every changed listed path to be recorded.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.ts`, include ignored installed paths in the detection snapshot and compare them as well, with coverage for an ignored installed file or link.
- **Action:** fixed — detection snapshots its own tree of every installed path, ignored files included (`installedPayloadTree`), at every writing session incl. guarded and undone ones; tests for an ignored file, link and conflict, `installed-changes.ts`, `repair-guard.ts`, `guarded-repair.ts`, `verify-stage.ts`, `main-sync.ts`, `installed-changes.test.ts`

### 3. Remove installed-file verdict lines from out-of-issue reporting

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:128`
- **What is wrong:** Only the automatically generated file list filters installed paths; every agent-written `out-of-issue:` line is retained. A repair that edits an installed file and describes that edit in its verdict therefore lists it both as an out-of-issue repair and as an installed-file change, contrary to plan step 6 and design decision 15.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, filter or separate verdict descriptions that name changed installed paths before building the out-of-issue block, and cover that case in the result tests.
- **Action:** fixed — `outOfIssueLines` drops verdict lines naming a changed installed path, keeping co-named out-of-scope files via the auto line; tests added, `run-result.ts`, `run-result.test.ts`

### 4. Avoid storing ignored installed files in Git objects

- **Perspective:** Security & privacy
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:640`
- **What is wrong:** The new watcher enumerates ignored files beneath installed paths and passes them to `treeOf`, whose `git update-index` writes their contents as blobs into the repository's shared object database. Removing the temporary index does not remove those blobs. For example, an ignored credentials file inside an installed skill directory is retained in `.git/objects` even after the file is deleted, exposing it to anyone who can read or copy the repository database. This violates the security lens's protection of sensitive data.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, compare installed paths using hashes and metadata without writing their contents into the repository object database, or isolate any temporary object storage and remove it after the comparison.
- **Action:** fixed — installed-file snapshot is now an in-memory path → mode/hash map built with `git hash-object` without `-w` (no object written), replacing `treeOf` for installed paths, with a regression test, repair-guard.ts / installed-changes.ts / installed-changes.test.ts

### 5. Synchronous snapshots repeatedly hash unrelated skill dependencies

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:744`
- **What is wrong:** The path list includes all of `.vibe/skills`, including a pre-existing real directory, and `filesAt` includes ignored files. Each writing session snapshots it twice and `snapshotOf` synchronously hashes every regular file. A project with large skill dependencies or caches there therefore rereads all their contents for every session. Because the Git calls and file operations are synchronous, this also stalls the event loop and other concurrently running lanes, so the cost grows with both directory size and session count.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, avoid recursively hashing a pre-existing project-owned `.vibe/skills` directory when watching the installed link, and perform any remaining potentially large snapshot work asynchronously so other lanes can progress while preserving detection of installed-file changes.
- **Action:** fixed — `installedPayloadSnapshot` skips a wildcard-free installed path that is a real directory (a project-owned `.vibe/skills`), so its files are never hashed; a link replaced by a real directory is still detected; async conversion not needed since every lane runs in its own process (`parallel.ts`), `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`

### 6. Use real agent settings in the prompt tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts:45`
- **What is wrong:** The new suite mocks the project's own `agent.js` module to replace `sessionAgent`. The TypeScript clean-code instructions and unit-test rules explicitly permit mocks only at system boundaries, never for project modules: this couples the prompt tests to that internal import and hides integration problems with session configuration.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`, remove the module mock and set up the temporary settings needed by the real session builders, using the filesystem boundary.
- **Action:** fixed — removed the `agent.js` module mock; the suite now sets up a temp main copy (`git init -b main`) with a real settings file assigning an agent to every stage, `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`

## Non-blocking findings

### 7. Describe the installed-file watcher accurately

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:79`
- **What is wrong:** The detection paragraph says guarded sessions filter the repair guard's change list and other sessions take the same snapshot. They now use a separate installed-payload watcher, including ignored files that the guard snapshot omits. A maintainer following this description will misunderstand which changes detection can see and where to update it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, describe the separate before/after installed-payload watcher used by writing sessions and its relationship to the repair guard.
- **Action:** fixed — `**Detection**` bullet describes the separate before/after installed-payload watcher of every writing session (own in-memory snapshot, ignored files included) and that it is apart from the repair guard's snapshot; `**Repair guard**` bullet points to it, packages/workflow/agents/skills/yaawn-implement/SKILL.md
