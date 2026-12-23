## Summary

The pre-flight check of an overnight run refuses to launch when a stage's agent is Vibe, reporting Vibe as not signed in — even on a machine where Vibe is signed in through the Desktop app's subscription login and every Vibe session works. The website's Vibe sign-in instructions describe only the API-key setup and never mention the subscription login.

## Steps to reproduce

1. Update Vibe to a current version on a Mac.
2. Sign in to Vibe through the Vibe Desktop app with a subscription login, so that no API key is stored on the machine.
3. Open a Vibe session in any project and let it answer a prompt, to confirm that Vibe works.
4. In a yaawn project, set one overnight stage (for example the summary stage) to run on the Vibe agent.
5. Start an overnight implementation run for a planned issue in that project.
6. Watch the checks that run before the launch.

## What is the current behavior?

The launch stops before any work starts, on every attempt. The pre-flight output carries one failure line naming the stage that runs on Vibe, saying the Vibe agent is not signed in and pointing to the Vibe setup as the remedy — on a machine where Vibe sessions start, authenticate, and answer prompts. The website's Vibe sign-in instructions offer only the API-key setup, so a user who signed in through the Desktop app's subscription login finds no guidance that covers how they signed in.

## What is the expected behavior?

Pre-flight accepts any sign-in state in which the Vibe CLI actually works — whether an API key or a subscription login — and lets the launch proceed. A machine on which Vibe sessions work is never told to sign in to Vibe again, and no workaround outside the project is needed to start a run. The website's Vibe sign-in instructions cover both sign-in flows.

## Relevant logs and/or screenshots

Pre-flight output observed on the reporter's machine:

FAIL summarize stage: agent vibe — vibe not signed in: no MISTRAL_API_KEY, no readable /Users/markusfalk/.vibe/.env and no keychain key (run vibe --setup)

## Environment

- System: Mac (Apple Silicon, arm64)
- App-Version: Vibe 3.2.7; yaawn workflow v1.0.2 (main at da0eb1c)
- OS: macOS 27.2.1 (build 26B131)
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the sign-in check looks only for API-key signals: an environment variable, a `.env` file, or a keychain entry. A machine signed in through the Vibe Desktop subscription login has none of these, so an overnight run refuses to start even though Vibe works. The check now also accepts the two places a subscription login stores its credential: a keychain entry named `ai.mistral.vibe.oidc`, and a small JSON file in the Vibe home (`auth_mechanism.json`) that states the sign-in method is `oidc`. Any one signal is enough.

#### One check, two moments

The same check runs at launch (the pre-flight) and before every stage. Both call the shared `vibeSignInFailure` function, so widening it once covers both moments.

```mermaid
flowchart TD
    A[Launch pre-flight and every stage start] --> B{Check each sign-in signal}
    B -->|API key: env var, config, .env file| C[Signed in — run proceeds]
    B -->|Subscription: keychain entry or auth_mechanism.json| C
    B -->|No signal found| D[Stop with a failure line listing every checked signal]
```

#### When the check finds nothing

The failure message now lists every signal it checked and ends with a method-agnostic remedy: sign in to Vibe — any sign-in method works — and rerun. It no longer points only at `vibe --setup`.

#### Safety details

A malformed or unreadable `auth_mechanism.json` counts as no signal — the check fails closed and never crashes. The file path honors `VIBE_HOME`. The keychain lookup only checks that an entry exists; no credential value is ever read or logged. The keychain lookup works on macOS and Linux, the file signal on every OS.

#### Verification

New tests prove that each subscription signal alone is enough, that no signal still fails, and that the stage-start check accepts a subscription-only machine — covering both the launch pre-flight and every stage start.

#### Website

The Vibe sign-in instructions now state only that you must be logged in to Vibe and that yaawn accepts any sign-in method. The install instructions stay unchanged.

### Questions

| #   | Questions                                                                                                                                        | Owner               | Answer                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Does the failure also occur on machines signed in with an API key?                                                                               | developer           | Don't know — unverified on an API-key machine                                                                                                             |
| 2   | Which Vibe version was installed before the update that introduced the failure?                                                                  | developer           | Don't remember                                                                                                                                             |
| 3   | What exactly did the Vibe update change in where the subscription login stores its credential?                                                   | /yaawn-grill-design | Current storage verified on the reporter's machine: keychain service `ai.mistral.vibe.oidc` (account `cli-oidc:v1:tokens`) and `~/.vibe/auth_mechanism.json` with `"mechanism": "oidc"`; the previous location is unknown (see question 7) |
| 4   | Does the fix need to cover the sign-in check that runs at each stage start, not only the launch pre-flight?                                      | /yaawn-grill-design | Yes — covered automatically: both checks share `vibeSignInFailure` in `agent.ts`; a stage-start regression test is planned                                 |
| 5   | Must the check recognize the subscription credential on operating systems other than macOS?                                                     | /yaawn-grill-design | Yes — the keychain service is looked up via the existing cross-platform `keyringHas` (macOS, Linux); the `auth_mechanism.json` file signal works on all OSes |
| 6   | What should the website's Vibe sign-in instructions say about the subscription login?                                                            | /yaawn-grill-design | Method-agnostic: state only that the user must be logged in to Vibe; yaawn accepts any sign-in method                                                      |
| 7   | What did the Vibe update change the subscription credential storage from (its previous location)?                                                | developer           | Don't know — the previous location is unknown; the fix accepts the current signals regardless |

### Design Decisions

| #   | Decision              | Choice                                                                                                                                        | Rationale                                                                                                                                                          |
| --- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy      | Ship directly (no flag)                                                                                                                         | Recorded `flag: no` in /yaawn-refine: the change only widens what the check accepts; rollback is a plain revert                                                    |
| 2   | Domain access         | None — each change stays in its owning domain                                                                                                   | Workflow owns the sign-in check (`packages/workflow/agents/` scripts + tests); website owns `index.html`; no cross-domain call; payload edited only in `packages/` per ADR yaawn-0001, website synced per ADR yaawn-0002 |
| 3   | Detection strategy    | Add local presence signals in `vibeSignInFailure`                                                                                              | A CLI auth probe was rejected: the stage-start check runs without authSmoke and would still fail; local signals fix both checks with no process spawn               |
| 4   | Subscription signals  | Keychain service `ai.mistral.vibe.oidc` and `auth_mechanism.json` with `"mechanism": "oidc"` — both accepted                                     | Defense in depth: the keychain entry is the real credential; the file signal covers OSes without keychain support; both verified on the reporter's machine         |
| 5   | Stage-start coverage  | Automatic via the shared `vibeSignInFailure`, plus a regression test                                                                            | `target-run.ts` runs the same check before every stage                                                                                                              |
| 6   | OS coverage           | macOS + Linux via the existing `keyringHas`; file signal on all OSes                                                                            | No new OS-specific code                                                                                                                                            |
| 7   | Failure message       | Enumerates every checked signal; method-agnostic remedy                                                                                         | Consistent with the website decision; the remedy no longer points only at `vibe --setup`                                                                            |
| 8   | Website wording       | Method-agnostic: the user must be logged in to Vibe; any sign-in method is accepted                                                             | Developer decision; refines the issue's "cover both sign-in flows" expectation                                                                                      |
| 9   | Edge cases            | Malformed or unreadable `auth_mechanism.json` fails closed; the path honors VIBE_HOME; the keychain lookup stays presence-only                  | Bulk-accepted defaults; security lens A04/A07/A10 — no credential value is ever read or logged                                                                      |
| 10  | Expected behavior     | Pre-flight accepts any sign-in state in which the Vibe CLI works                                                                                | Settled in /yaawn-refine (from issue); the fix widens the accepted signals to match                                                                                 |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `index.html`

### LLM Plan

1. **[workflow] Vertical slice — subscription file signal** — `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`: extend `vibeSignInFailure` so a readable `auth_mechanism.json` in the Vibe home (VIBE_HOME or `~/.vibe`) whose JSON parses with `"mechanism": "oidc"` counts as signed in; an unreadable or malformed file counts as no signal (fail closed, no throw). Prove with one new test in `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts` at the pre-flight boundary: a lane whose stage agent is vibe, with no API-key signal but the subscription file present, produces no FAIL line. Green before any further test is written.
2. **[workflow] Keychain signal and unit tests** — `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` and `agent.test.ts`: add the keychain service `ai.mistral.vibe.oidc` to the `anySignal` list in `vibeSignInFailure` via the existing presence-only `keyringHas` helper; add unit tests in `agent.test.ts` at the `agentToolFailure` boundary covering each subscription signal alone and neither.
3. **[workflow] Failure message** — `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` and `agent.test.ts`: reword the not-signed-in text to enumerate every checked signal (MISTRAL_API_KEY, config.toml key env, `.env` file, keychain services including `ai.mistral.vibe.oidc`, subscription file) and end with a method-agnostic remedy (sign in to Vibe — any sign-in method works — and rerun); update the affected signed-out-message assertion in `agent.test.ts`.
4. **[workflow] Stage-start regression test** — `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`: add a test proving the stage-start check (`stageAgentFailure` before every stage) accepts a machine with only a subscription signal, so both the launch pre-flight and every stage start are covered.
5. **[website] Method-agnostic sign-in instructions** — `index.html`: in Prerequisites → Sign in to your agent → the Mistral Vibe block, reword the sign-in guidance to state that the user must be logged in to Vibe and that yaawn accepts any sign-in method; keep the install instructions unchanged.
