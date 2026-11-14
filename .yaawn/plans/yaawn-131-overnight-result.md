--- summary

#131 done
# Summary: #131 — Make thinking effort configurable per session stage during setup

Setup now asks how much thinking effort each overnight session stage — and, if you like, each model within a stage — should use, so Copilot and Claude sessions no longer run on one hardcoded effort; Vibe sessions run unchanged.

## Failures

- None of the new tests ran green overnight: the session rules allowed only the first failing run per step. Steps 2 and 6 had no such run at all, because Step 2 only added tests and Step 6 only changed docs.
- `npm ci` had to be run once at the repo root, because the installed packages were missing.
- The type check (`tsc`), lint, and the sync guard test were not run.

## Manual checks

- Manual UI test: the setup wizard now has a thinking-effort section (Definition of Done).
- Run the repo's verification commands: tests (including the `sync:self` guard test), `tsc`, and lint. They were not run overnight because of the session rules (plan Step 7).
review: 1 blocking, 1 finding(s)
verification: 5/5 passed

run result: all 1 targets done
