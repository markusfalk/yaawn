# Review: #211 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 0
findings: 5
judged: yes
reviewed: all

The change is small, well named and follows LLM Plan steps 1–5. Five non-blocking clean-code notes remain: a test fake duplicated in two files, a redundant test, a remedy string kept in two places, a long failure message built inline, and a comment that restates the code. Good enough to ship.

## Findings

### 1. Fake keychain lookup duplicated across two test files

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:132`
- **What is wrong:** `keyringLookup` and its routing check `command === '/usr/bin/security' || command === 'secret-tool'` were added almost word for word to `preflight.test.ts:132-140` and `target-run.test.ts:159-176`, with the same explanatory comment and exit code 44. `agent.test.ts:1133` repeats the same predicate a third time. This breaks DRY (clean-code instructions §3). When a keychain backend changes, for example a new binary or a new argument order, all three copies must change together.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, move the fake keychain lookup and the `isKeychainLookup(command)` predicate into one shared test-support module next to the tests. Load it inside the `vi.mock` factory with `await import(...)`, the way the factory already loads `node:util`. Use that module from `target-run.test.ts` and from `keychainHolds` in `agent.test.ts` as well.

### 2. Redundant signed-out vibe test

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:1174`
- **What is wrong:** "fails vibe with neither the subscription file nor a keychain entry" runs with the describe's default setup: no files, and every probe exits 1. That setup is identical to "fails a signed-out vibe naming every signal it checked…" at line 1116, but this test makes the weaker `toMatch(/^vibe not signed in: /)` assertion. It adds no behaviour, and a reader has to compare the two tests to see that they are the same. This is dead test code (simple-design / test readability).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, delete the test at line 1174. The exact-message test at line 1116 already covers the "neither signal" case.

### 3. Vibe sign-in remedy text lives in two places

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** The method-agnostic vibe remedy is written by hand twice. `agent.ts:311` has "sign in to Vibe — any sign-in method works — then rerun", and `failure-causes.ts:90` has "sign in to Vibe again (any sign-in method works)". This cycle already had to fix the two drifting apart (earlier finding #1 was about the expired-login copy), and the copies still differ in punctuation. Keeping one fact in two literals breaks DRY (clean-code instructions §3).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, take the remedy wording from one named constant. For example, export `vibeSignInRemedy = 'sign in to Vibe (any sign-in method works)'` from one module and use it in both the not-signed-in message and `loginCommands.vibe` in `failure-causes.ts`. Update the expected literal in `agent.test.ts`.

### 4. Not-signed-in message built inline as one 300-character template literal

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** `vibeSignInFailure` now gathers paths, runs the signals, formats the keyring list and builds a five-part message in a single template literal of about 300 characters. The function grows to about 30 lines and does more than one thing (clean-code instructions §3: small functions that do one thing). `keyringServiceList` is also computed on the success path, where it is never used. A reader has to scan the long literal to find which signal each clause describes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extract a `vibeNotSignedInMessage({ configPath, envFilePath, authMechanismPath })` helper. Build the message there from a list of the missing-signal phrases, joined, and include the keyring list. Call the helper only in the failure branch. `vibeSignInFailure` then only gathers the signals and decides.

### 5. Comment restates what the message already says

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:307`
- **What is wrong:** The new comment "Names every signal checked, so a vibe signed in some other way shows which one is missing; the remedy fits any sign-in method." describes what the template literal directly below it plainly shows. `comments.md` treats a comment that repeats the code as never allowed (redundant comment), and the default there is no comment. The comment at line 182, about the format of `auth_mechanism.json`, records an outside fact the code cannot express, so it is fine.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, delete the two-line comment at lines 307-308. If finding 4 is applied, the helper's name already carries its intent.
