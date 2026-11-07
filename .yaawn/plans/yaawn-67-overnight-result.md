--- summary

#67 done
# Summary: #67 — Start planning with the design discussion; delay seam and domain exploration until needed

Think of a doctor's visit. Before, the doctor ran every test before asking what hurts. Now the doctor asks first and runs only the tests the answers call for.

## What changed

- **`/yaawn-create-plan` skill** (`.agents/skills/yaawn-create-plan/SKILL.md` and its published copy `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`). The steps now run in this order: Load the issue, Grill (the design discussion), Write the plan, Review the plan, Hand off.
  - Domain boundaries and the rollout strategy are now part of the Grill step.
  - A "scout" is a helper agent (subagent) that reads the codebase and writes what it finds to the decision log. The domain scout goes out the first time the discussion needs to know which part of the code owns the change. The seam scout goes out only if the chosen rollout strategy uses a feature flag. If you ship directly, the seam scout never goes out.
  - A scout that never went out gets an `n/a` entry in the decision log. That way, when you resume a session, the skill re-runs only the scouts that are actually missing.
  - The checks that look for outdated facts and the self-check now handle briefs that were never written.
  - The rule that "## Decisions must come after both briefs" is gone. Each brief is now added to the end of the log, as a `## Facts: Domain` or `## Facts: Seam` block, at the moment it arrives.
- **Glossary** (`.agents/yaawn-glossary.md` and its published copy). The "Decision log" entry now says that scouts add their facts just-in-time.
- **Website** (`index.html`). The Create stage now lists "decide how it's built" before "explore the codebase". The `/yaawn-create-plan` card now says "discuss the design first, explore the codebase when needed".
- Both published copies match their working copies exactly (checked with `diff`).

## Manual checks for you

1. **Manual walkthrough:** run `/yaawn-create-plan` on a real issue and check that:
   1. the first design questions come without waiting for any exploration;
   2. domain exploration runs once the discussion asks which part of the code owns the change;
   3. when you ship without a feature flag, the session never explores for seams;
   4. when you use a feature flag, the plan uses the project's existing flag checking, and the seam proposal names candidates and call sites;
   5. on resume, only missing explorations run.
2. **Manual UI test (Definition of Done):** open `index.html`. Check the Create-stage bullets and the `/yaawn-create-plan` skill card.
### Review

# Review: #67

## Verdict

blocking: 0

The working-tree changes match the plan scope and implement the intended reorder to design-first, just-in-time exploration in both mirrored skill files, glossary copies, and `index.html`. I found no blocking or non-blocking issues against the implementation plan, the applicable clean-code/instruction rules, or the OWASP security lens.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-67-start-planning-with-the-design-discussio

branch: yaawn/67
