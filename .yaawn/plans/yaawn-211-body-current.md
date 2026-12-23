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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Does the failure also occur on machines signed in with an API key? | developer |  |
| 2   | Which Vibe version was installed before the update that introduced the failure? | developer |  |
| 3   | What exactly did the Vibe update change in where the subscription login stores its credential? | /yaawn-grill-design |  |
| 4   | Does the fix need to cover the sign-in check that runs at each stage start, not only the launch pre-flight? | /yaawn-grill-design |  |
| 5   | Must the check recognize the subscription credential on operating systems other than macOS? | /yaawn-grill-design |  |
| 6   | What should the website's Vibe sign-in instructions say about the subscription login? | /yaawn-grill-design |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Summary | One problem — the API-key-only assumption — with two symptoms | The product owner chose to include the website in this issue |
| 2   | Steps to reproduce | Start from a known state and name the Vibe update explicitly | The failure appeared only after a Vibe update changed where the subscription login stores its credential |
| 3   | Current behavior | Trimmed to the observable symptom | A bug report describes the problem, never internals, causes, or fixes |
| 4   | Expected behavior | Pre-flight accepts any sign-in state in which the Vibe CLI works | The stated prerequisite is a working, signed-in CLI, not an API-key-shaped sign-in |
| 5   | Reproducibility | The failure appears on every launch attempt | Deterministic on the reporter's machine |
| 6   | Rollout flag | flag: no | The change only widens what the check accepts; rollback is a plain revert |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
