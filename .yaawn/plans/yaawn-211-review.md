# Review: #211

## Verdict

blocking: 0
findings: 8

- Correctness & robustness, cycle 1, part 1 of 1: The change follows LLM Plan steps 1–5 and Design Decisions 3–9. Both subscription signals are accepted, a malformed or unreadable file counts as no signal, VIBE_HOME is honoured, and the tests cover each signal alone, neither signal, pre-flight and stage start without touching a real keychain. Good enough to ship.
- Security & privacy, cycle 1, part 1 of 1: The new Vibe subscription sign-in signals are presence-only and fail closed: a malformed file counts as no signal, keychain lookups go through spawned argument lists with output discarded, and no credential value is read or logged. The tests fake the keychain. Good enough to ship.
- API & contract design, cycle 1, part 1 of 1: The changed pre-flight error contract follows Design Decisions 4, 7 and 8. It names every signal checked, gives a remedy that works for any sign-in method, and matches what SKILL.md documents. The consumed `auth_mechanism.json` format is read defensively. Good enough to ship. One non-blocking note covers a remedy that is now inconsistent.
- Performance & scalability, cycle 1, part 1 of 1: The vibe sign-in check runs once in pre-flight and again at each stage start. It adds one small file read and one more keychain probe, and that probe runs in parallel with the existing ones under the same 10-second limit, so the cost is negligible. The new test fakes stop real keychain lookups in the pre-flight and run tests. Good enough to ship.
- Accessibility, cycle 1, part 1 of 1: The website markup reuses the existing accessible pattern: a native `<button>` with an `aria-hidden` icon and a plain paragraph, so focus order and labels are unaffected. The terminal output follows Design Decisions 7 and 8. Two non-blocking plain-language nits remain. Good enough to ship.
- Maintainability & clean code, cycle 1, part 1 of 1: The change is small, well named and follows LLM Plan steps 1–5. Five non-blocking clean-code notes remain: a test fake duplicated in two files, a redundant test, a remedy string kept in two places, a long failure message built inline, and a comment that restates the code. Good enough to ship.

## Blocking findings

No findings.

## Non-blocking findings

### 1. Expired-login remedy for vibe still points only at `vibe --setup`

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`
- **What is wrong:** The change makes the documented not-signed-in remedy for vibe method-agnostic at `SKILL.md:187` ("sign in to Vibe — any sign-in method works"), following Design Decisions 7 and 8. The same file's documented expired-login contract at line 217 still tells the user to run `vibe --setup`, and `failure-causes.ts` (outside this part) prints the same thing. A user signed in through the subscription login, the case #211 is about, now gets two different remedies: a method-agnostic one when pre-flight finds no login, and an API-key-setup one when their login expires mid-run. This is outside the plan's listed scope (Files to Change names neither line), so it is no plan deviation. It is a user-facing error contract that now disagrees with itself.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`, change the vibe remedy `(`vibe --setup`)` to method-agnostic wording that matches line 187, e.g. "vibe (sign in to Vibe again — any sign-in method works)". Do this together with the matching `vibe` entry in `failure-causes.ts` in a follow-up, or leave it for a separate issue if the human prefers to keep #211 narrow.
- **Action:** fixed — vibe's expired-login remedy now reads "sign in to Vibe again (any sign-in method works)" in `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts` (loginCommands) and `packages/workflow/agents/skills/yaawn-implement/SKILL.md` (expired-login sentence), matching the not-signed-in remedy

### 2. Not-signed-in line uses the jargon "oidc" for the subscription login

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** The pre-flight `FAIL` line tells the user there is "no …/auth_mechanism.json naming the oidc sign-in". "oidc" is a protocol name; the person who used Vibe Desktop's subscription login (the case #211 is about) knows it as signing in with their Mistral account, not as OIDC. In an already long line (about 300 characters before the remedy), an unexplained acronym makes the line harder to understand, especially for screen-reader users who hear it read out in full. This is a plain-language and clarity issue only; the check itself is correct.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`, describe the signal by its user-facing name, keeping the literal value in parentheses. For example: `no subscription login (${authMechanismPath} naming ${vibeSubscriptionMechanism})`. Update the matching assertion in `agent.test.ts` to the new wording.
- **Action:** fixed — the vibe not-signed-in line now names the signal "no subscription login (<path>/auth_mechanism.json naming oidc)", keeping the file path and literal value in parentheses; exact-text assertion updated, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` and `agent.test.ts`

### 3. Vibe sign-in text mixes "log in" and "sign-in" under a "Sign in" heading

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `index.html:2260`
- **What is wrong:** The new paragraph reads "Install Vibe, then log in to it once — yaawn accepts any sign-in method Vibe offers." It sits under the "Sign in to your agent" heading (`index.html:2215`), and the run's own remedy text says "sign in to Vibe". Switching between "log in" and "sign in" within one sentence is a small inconsistency. Readers with cognitive disabilities, and people reading in a second language, may take the two terms for two different actions.
- **Suggested change:** In `index.html:2260`, change "then log in to it once" to "then sign in to it once", so the paragraph matches the section heading and the terminal remedy.
- **Action:** fixed — "then log in to it once" now reads "then sign in to it once", `index.html`

### 4. Fake keychain lookup duplicated across two test files

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:132`
- **What is wrong:** `keyringLookup` and its routing check `command === '/usr/bin/security' || command === 'secret-tool'` were added almost word for word to `preflight.test.ts:132-140` and `target-run.test.ts:159-176`, with the same explanatory comment and exit code 44. `agent.test.ts:1133` repeats the same predicate a third time. This breaks DRY (clean-code instructions §3). When a keychain backend changes, for example a new binary or a new argument order, all three copies must change together.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, move the fake keychain lookup and the `isKeychainLookup(command)` predicate into one shared test-support module next to the tests. Load it inside the `vi.mock` factory with `await import(...)`, the way the factory already loads `node:util`. Use that module from `target-run.test.ts` and from `keychainHolds` in `agent.test.ts` as well.
- **Action:** fixed — the fake keychain lookup and `isKeychainLookup` now live once in the unshipped `packages/workflow/agents/skills/yaawn-implement/scripts/fake-keychain.fixture.ts`, used by `preflight.test.ts`, `target-run.test.ts` (via `await import` in their `vi.mock` factories) and `keychainHolds` in `agent.test.ts`

### 5. Redundant signed-out vibe test

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:1174`
- **What is wrong:** "fails vibe with neither the subscription file nor a keychain entry" runs with the describe's default setup: no files, and every probe exits 1. That setup is identical to "fails a signed-out vibe naming every signal it checked…" at line 1116, but this test makes the weaker `toMatch(/^vibe not signed in: /)` assertion. It adds no behaviour, and a reader has to compare the two tests to see that they are the same. This is dead test code (simple-design / test readability).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, delete the test at line 1174. The exact-message test at line 1116 already covers the "neither signal" case.
- **Action:** fixed — deleted the redundant "fails vibe with neither the subscription file nor a keychain entry" test, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`

### 6. Vibe sign-in remedy text lives in two places

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** The method-agnostic vibe remedy is written by hand twice. `agent.ts:311` has "sign in to Vibe — any sign-in method works — then rerun", and `failure-causes.ts:90` has "sign in to Vibe again (any sign-in method works)". This cycle already had to fix the two drifting apart (earlier finding #1 was about the expired-login copy), and the copies still differ in punctuation. Keeping one fact in two literals breaks DRY (clean-code instructions §3).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, take the remedy wording from one named constant. For example, export `vibeSignInRemedy = 'sign in to Vibe (any sign-in method works)'` from one module and use it in both the not-signed-in message and `loginCommands.vibe` in `failure-causes.ts`. Update the expected literal in `agent.test.ts`.
- **Action:** fixed — one exported constant `vibeSignInRemedy` ('sign in to Vibe with any sign-in method') in `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts` now feeds both `loginCommands.vibe` and the not-signed-in message in `agent.ts`; SKILL.md and the test literals in `agent.test.ts` and `failure-causes.test.ts` updated

### 7. Not-signed-in message built inline as one 300-character template literal

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** `vibeSignInFailure` now gathers paths, runs the signals, formats the keyring list and builds a five-part message in a single template literal of about 300 characters. The function grows to about 30 lines and does more than one thing (clean-code instructions §3: small functions that do one thing). `keyringServiceList` is also computed on the success path, where it is never used. A reader has to scan the long literal to find which signal each clause describes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extract a `vibeNotSignedInMessage({ configPath, envFilePath, authMechanismPath })` helper. Build the message there from a list of the missing-signal phrases, joined, and include the keyring list. Call the helper only in the failure branch. `vibeSignInFailure` then only gathers the signals and decides.
- **Action:** fixed — extracted `vibeNotSignedInMessage({ configPath, envFilePath, authMechanismPath })`, which joins the missing-signal phrases and the keyring list and runs only on failure, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 8. Comment restates what the message already says

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:307`
- **What is wrong:** The new comment "Names every signal checked, so a vibe signed in some other way shows which one is missing; the remedy fits any sign-in method." describes what the template literal directly below it plainly shows. `comments.md` treats a comment that repeats the code as never allowed (redundant comment), and the default there is no comment. The comment at line 182, about the format of `auth_mechanism.json`, records an outside fact the code cannot express, so it is fine.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, delete the two-line comment at lines 307-308. If finding 4 is applied, the helper's name already carries its intent.
- **Action:** fixed — removed the redundant two-line comment, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
