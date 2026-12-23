# Review: #211 — Accessibility, part 1 of 1

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The website markup reuses the existing accessible pattern: a native `<button>` with an `aria-hidden` icon and a plain paragraph, so focus order and labels are unaffected. The terminal output follows Design Decisions 7 and 8. Two non-blocking plain-language nits remain. Good enough to ship.

## Findings

### 1. Not-signed-in line uses the jargon "oidc" for the subscription login

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`
- **What is wrong:** The pre-flight `FAIL` line tells the user there is "no …/auth_mechanism.json naming the oidc sign-in". "oidc" is a protocol name; the person who used Vibe Desktop's subscription login (the case #211 is about) knows it as signing in with their Mistral account, not as OIDC. In an already long line (about 300 characters before the remedy), an unexplained acronym makes the line harder to understand, especially for screen-reader users who hear it read out in full. This is a plain-language and clarity issue only; the check itself is correct.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:311`, describe the signal by its user-facing name, keeping the literal value in parentheses. For example: `no subscription login (${authMechanismPath} naming ${vibeSubscriptionMechanism})`. Update the matching assertion in `agent.test.ts` to the new wording.

### 2. Vibe sign-in text mixes "log in" and "sign-in" under a "Sign in" heading

- **Severity:** non-blocking
- **Location:** `index.html:2260`
- **What is wrong:** The new paragraph reads "Install Vibe, then log in to it once — yaawn accepts any sign-in method Vibe offers." It sits under the "Sign in to your agent" heading (`index.html:2215`), and the run's own remedy text says "sign in to Vibe". Switching between "log in" and "sign in" within one sentence is a small inconsistency. Readers with cognitive disabilities, and people reading in a second language, may take the two terms for two different actions.
- **Suggested change:** In `index.html:2260`, change "then log in to it once" to "then sign in to it once", so the paragraph matches the section heading and the terminal remedy.
