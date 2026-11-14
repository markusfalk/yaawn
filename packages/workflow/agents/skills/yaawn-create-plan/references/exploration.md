# Just-in-time exploration

How `/yaawn-create-plan` runs its two read-only exploration subagents. Read it the first time the grill needs domain facts, or when the rollout strategy is settled with a feature flag (the issue's `Rollout flag` row reads `flag: yes`) — and before logging a skipped exploration as `n/a`.

Two read-only exploration subagents serve the grill. Each goes out only when its trigger fires — never upfront, and never twice:

- **Domain exploration** goes out the first time the discussion needs domain facts — for example "which part of the codebase owns this?". If the grill ends without needing them, log `- Domain exploration: n/a — <reason>`.
- **Seam exploration** goes out if and only if the decision is `flag: yes`, after the user picks branch by abstraction + feature flag or feature flag only. With `flag: no` or no `Rollout flag` row, the rollout strategy is ship directly and it never runs: log `- Seam exploration: n/a — <rollout strategy> uses no flag`.

Pass each subagent the issue number and the `<worktree>` path — it reads the issue with `gh issue view` itself. It appends its facts (at most ~40 lines — file paths and facts, no file dumps) to the end of the decision log under its own heading, `## Facts: Domain` or `## Facts: Seam`, ending the brief with an end-marker line, `<!-- end Domain -->` or `<!-- end Seam -->`, and returns one line. It must append through the shell (`cat >> <worktree>/.yaawn/plans/yaawn-<issue>-decisions.md <<'EOF'`) and never rewrite the file with an edit tool.

A brief without its end marker was cut off by an interruption. It is incomplete: ignore it and use the newly appended brief instead.

- **Domain brief:** The bounded contexts this issue likely touches, the owning module for each, the public API each target domain exposes to other domains and what it offers, and any cross-domain access the change would need.
- **Seam brief:** The code paths that implement the behaviour this issue changes. Candidate seams (existing interfaces, injection tokens, facades, service methods) with file paths and the call sites each covers, plus the project's existing feature-flag mechanism — where flag keys are defined and how frontend, route, and backend code check them — and any flag checks near the seams. The chosen rollout strategy uses the seam candidates only for branch by abstraction, and the flag mechanism for every strategy with a flag.

In chat, report only the one-line summary each subagent returned.

The briefs inform the grill; they decide nothing. When a grill question needs more detail, do a targeted read in the main session.
