Think of planning a change like visiting a doctor. Today, the doctor runs every test before asking what hurts. After this change, the doctor asks what hurts first, then runs only the tests the answers call for.

#### What changes

The `/yaawn-create-plan` skill currently sends two scouts into the codebase upfront — one to map the domain, one to find seams — before the first design question is asked. The new order asks design questions first. Scouts go out only when a question needs their facts:

- **Domain scout** — goes out the first time the discussion asks "which part of the codebase owns this?"
- **Seam scout** — goes out only after you pick a rollout strategy that uses a feature flag. Ship directly, and the seam scout never leaves.

#### The new step order

1. **Load the issue** — read it, check for a previous session
2. **Grill** — discuss the design. Domain boundaries and rollout strategy are part of this discussion, not separate steps. Exploration runs just-in-time inside this step
3. **Write the plan** — build it from the decision log
4. **Review the plan** — self-check against the log
5. **Hand off** — the plan file is ready for `/yaawn-save-plan`

#### What stays the same

- The decision log at `.yaawn/plans/yaawn-<issue>-decisions.md` is still the source of truth
- The plan file at `.yaawn/plans/yaawn-<issue>-plan.md` is still the only handoff to `/yaawn-save-plan`
- Briefs still use end markers (`<!-- end Domain -->`, `<!-- end Seam -->`) so resume knows what's missing
- Skipped explorations get an `n/a` entry so resume does not re-run them

#### Files touched

Five files: the skill itself (working copy + published mirror), the glossary (working copy + published mirror), and the website. The website's Create stage swaps its first two bullets so "discuss the design" comes before "explore the codebase."

#### How it ships

Directly — no feature flag. This is a text change to skill instructions, not runtime code. If it goes wrong, a git revert undoes it.

#### How it's verified

Run `/yaawn-create-plan` on a real issue and watch the order: design questions first, scouts only when needed, no seam scout for ship-directly.
