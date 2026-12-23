# Review: #211 — API & contract design, part 1 of 1

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The changed pre-flight error contract follows Design Decisions 4, 7 and 8. It names every signal checked, gives a remedy that works for any sign-in method, and matches what SKILL.md documents. The consumed `auth_mechanism.json` format is read defensively. Good enough to ship. One non-blocking note covers a remedy that is now inconsistent.

## Findings

### 1. Expired-login remedy for vibe still points only at `vibe --setup`

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`
- **What is wrong:** The change makes the documented not-signed-in remedy for vibe method-agnostic at `SKILL.md:187` ("sign in to Vibe — any sign-in method works"), following Design Decisions 7 and 8. The same file's documented expired-login contract at line 217 still tells the user to run `vibe --setup`, and `failure-causes.ts` (outside this part) prints the same thing. A user signed in through the subscription login, the case #211 is about, now gets two different remedies: a method-agnostic one when pre-flight finds no login, and an API-key-setup one when their login expires mid-run. This is outside the plan's listed scope (Files to Change names neither line), so it is no plan deviation. It is a user-facing error contract that now disagrees with itself.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`, change the vibe remedy `(`vibe --setup`)` to method-agnostic wording that matches line 187, e.g. "vibe (sign in to Vibe again — any sign-in method works)". Do this together with the matching `vibe` entry in `failure-causes.ts` in a follow-up, or leave it for a separate issue if the human prefers to keep #211 narrow.
