# Review: #181 — API & contract design, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The parts' contracts fit: registry ids, link statuses with readers/outdated, the unlink selection, linkedAgents' claimed stage agents, and the result-event helpers line up. One gap across parts: the linker does not honour part 1's promise that the Antigravity bridge serves Codex too. Good enough to ship.

## Findings

### 1. With Codex checked alone, an own AGENTS.md that names the Antigravity bridge is told to add the Codex line, though part 1's bridge already serves Codex

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:458`
- **What is wrong:** Part 1 defines `yaawn-antigravity.instructions.md` as a bridge for "OpenAI Codex or Google Antigravity", and the README tells users to add the line ``Codex or Antigravity only: read `.yaawn/instructions/yaawn-antigravity.instructions.md` …``. Part 3's `recordOwnFile` matches each group only against its own pointer and against files that group supersedes. `supersededPointers` only looks one way: from Antigravity's group to the Codex file. Take a project whose own `AGENTS.md` already holds the Antigravity line, and where the user then unchecks Antigravity and keeps Codex. The Codex group reports `LINK_KEPT`. The `linkKept` text says "So that Codex can load the yaawn instructions, add this line: Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` …". That claim is false, because the existing line already loads them for Codex. A user who follows it ends up with both bridge lines, so Codex loads every instruction twice. That is the double load that `LINK_SUPERSEDED` exists to prevent in the other direction. `link.test.ts` covers only the Antigravity-selected cases.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, make `recordOwnFile` report `LINK_REFERENCED` for the Codex group when the own file names the pointer of the group it `yieldsTo`, i.e. the Antigravity bridge. That bridge serves both readers. Add a case to `packages/workflow/cli/src/link/link.test.ts`: with Codex selected alone and an own AGENTS.md that holds the Antigravity line, expect `LINK_REFERENCED`. In `packages/workflow/README.md`, add a sentence to the Codex bullet saying that an own AGENTS.md naming the Antigravity file also counts as pointing Codex to yaawn.
