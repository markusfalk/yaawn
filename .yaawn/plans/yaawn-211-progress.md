# Progress: #211 — Overnight pre-flight reports Vibe as not signed in on a machine where Vibe works

## Steps

- [x] Step 1 — `hasVibeSubscriptionLogin` in agent.ts: `$VIBE_HOME/auth_mechanism.json` (else `~/.vibe`) with `"mechanism": "oidc"` signs vibe in; unreadable/malformed/non-object JSON → no signal (fail closed, never logged)
  - preflight.test.ts gained a `fakeKeyring` hoisted fake: its spawn mock now answers `/usr/bin/security` and `secret-tool` lookups (exit 0 if the service is in `fakeKeyring.services`, else 44, reset in the top-level beforeEach) — before, keychain probes reached the real system, so a test without an API key depended on the host's keychain. Step 4/2 tests can add services to it.
  - the new test stubs `MISTRAL_API_KEY` to '' (hasEnvValue treats '' as unset) and points `VIBE_HOME` at a temp dir so the host's `~/.vibe` is never read
  - the worktree had no node_modules; ran `npm ci` (gitignored) to run the red-first test
  - red confirmed: preflight.test.ts#launches with no API-key signal when the sign-in file names the oidc mechanism failed with the FAIL line "vibe not signed in: no MISTRAL_API_KEY, … (run vibe --setup)"
- [x] Step 2 — `vibeSignInFailure` also asks the presence-only `keyringHas('ai.mistral.vibe.oidc')` (const `vibeSubscriptionKeyringService`); agent.test.ts "claude and vibe sign-in" gained tests: keychain entry alone, oidc file alone, file read from VIBE_HOME, file with other mechanism/malformed/non-object/null fails, neither fails
  - the keychain test is `it.skipIf` off macOS/Linux (keyringHas returns false elsewhere) and asserts the probe args carry no `-w`, so the secret is never read; the fail tests match only `/^vibe not signed in: /` so step 3's rewording does not break them
  - helper `keychainHolds(service)` in that describe makes the spawn mock exit 0 only for the security/secret-tool lookup of that service — reuse it in step 3/4
  - red confirmed: agent.test.ts#passes vibe with only the subscription login in the keychain failed with "expected 'vibe not signed in: no MISTRAL_API_KEY…' to be null"
- [x] Step 3 — vibe not-signed-in text now names MISTRAL_API_KEY/config.toml key variable, .env, auth_mechanism.json (oidc) and the ai.mistral.vibe.oidc, ai.mistral.vibe, vibe keychain items, ending "(sign in to Vibe — any sign-in method works — then rerun)"; exact-text assertion updated in agent.test.ts
  - keychain services moved into one list `vibeKeyringServices` that drives both the probes and the message (Intl.ListFormat disjunction → "a, b, or c"); hasConfiguredVibeKeyEnv/hasVibeSubscriptionLogin now take the file path so check and message share it
  - also updated SKILL.md's pre-flight sign-in sentence (vibe signals + method-agnostic remedy), since it documents this check; left failure-causes.ts's expired-login fix `vibe --setup` and the session-retry pattern alone — those cover an expired login, not this message
  - security: the message carries only paths and service names, no credential value
  - red confirmed: agent.test.ts#fails a signed-out vibe naming every signal it checked and a remedy for any sign-in method failed with the old text "… and no keychain key (run vibe --setup)"
- [x] Step 4 — target-run.test.ts "run > a vibe signed in only through its subscription login > starts every stage when the sign-in file names the oidc mechanism": MISTRAL_API_KEY '' + VIBE_HOME temp dir holding auth_mechanism.json (oidc) → run(97) succeeds with no FAIL line, so the stage-start check (stageAgentFailure) accepts a subscription-only vibe
  - target-run.test.ts's child_process mock gained a fake keychain (`boundary.keyringServices`, reset in the run beforeEach): `/usr/bin/security` and `secret-tool` lookups exit 0 only for listed services, else 44. Before this, keychain probes reached the real system, so on a host with the ai.mistral.vibe.oidc item the test would pass without the file signal
  - one test covers the file signal only, because it works on every OS. The keychain signal is already unit-tested in agent.test.ts (step 2)
  - this is a regression test for behaviour steps 1–3 already built, so it passes at once with the oidc fixture. To show it can fail, it was run once with the fixture's mechanism set to 'apikey' and then restored
  - red confirmed: target-run.test.ts#starts every stage when the sign-in file names the oidc mechanism (fixture mechanism 'apikey') failed with "FAIL implement stage not started: agent vibe not ready — vibe not signed in: …"
- [x] Step 5 — index.html Prerequisites → Sign in to your agent → Mistral Vibe: new line "Install Vibe, then log in to it once — yaawn accepts any sign-in method Vibe offers."; the `vibe --setup` copy button is gone, the install (curl) button is unchanged
  - removed the `vibe --setup` button because it named one sign-in flow, and the plan wants only "be logged in, any method works"; the new paragraph reuses the block's existing `prereq-desc` markup, so no new CSS or JS
  - no test checks this text (shipped-surfaces.test.ts scans index.html for agent-doc terms only), so the step writes no test and has no red-first line
- [x] Fix 1 — Expired-login remedy for vibe still points only at `vibe --setup` — vibe's expired-login fix now reads "sign in to Vibe again (any sign-in method works)" in failure-causes.ts loginCommands and in SKILL.md's expired-login sentence, matching the method-agnostic not-signed-in remedy; session-retry.ts keeps `vibe --setup` as a pattern it detects in vibe's own output; no test pinned the old text [api c1]
- [x] Fix 2 — Not-signed-in line uses the jargon "oidc" for the subscription login — agent.ts's vibe not-signed-in line now says "no subscription login (<path>/auth_mechanism.json naming oidc)", keeping the file path and literal value in parentheses; exact-text assertion in agent.test.ts updated [accessibility c1]
- [x] Fix 3 — Vibe sign-in text mixes "log in" and "sign-in" under a "Sign in" heading — index.html's Mistral Vibe paragraph now says "then sign in to it once", matching the section heading and the terminal remedy [accessibility c1]
- [x] Fix 4 — Fake keychain lookup duplicated across two test files — new unshipped `fake-keychain.fixture.ts` (isKeychainLookup, lookedUpService, fakeKeychainLookup) now backs the keychain fakes in preflight.test.ts and target-run.test.ts (loaded via `await import` in their vi.mock factories) and `keychainHolds` in agent.test.ts; the `.fixture.ts` suffix keeps it out of the package and the `.yaawn/` sync [maintainability c1]
- [x] Fix 5 — Redundant signed-out vibe test — deleted "fails vibe with neither the subscription file nor a keychain entry" from agent.test.ts; its setup equalled the exact-message signed-out test's [maintainability c1]
- [x] Fix 6 — Vibe sign-in remedy text lives in two places — failure-causes.ts exports `vibeSignInRemedy` ('sign in to Vibe with any sign-in method'), used by `loginCommands.vibe` and agent.ts's not-signed-in message ("(…, then rerun)"); "with any sign-in method" instead of a parenthesis avoids nested brackets; SKILL.md's two quoted remedies updated; failure-causes.test.ts's login-command test no longer expects a `run` command for vibe and a new test pins vibe's exact expired-login line [maintainability c1]
- [x] Fix 7 — Not-signed-in message built inline as one 300-character template literal — new `vibeNotSignedInMessage({ configPath, envFilePath, authMechanismPath })` joins the missing-signal phrases with Intl.ListFormat (adds a comma before the final "and") and is called only on failure; `vibeSignInFailure` only gathers signals and decides; exact-text assertion in agent.test.ts updated [maintainability c1]
- [x] Fix 8 — Comment restates what the message already says — removed the two-line comment above the message in agent.ts [maintainability c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — applies to the `index.html` Vibe sign-in wording changed in step 5
