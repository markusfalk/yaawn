# Summary: #203 — Workflow steps lose an issue's worktree after the issue is renamed

After an issue is renamed, every step now finds the issue's existing work by its number, so it keeps using the old branch and folder instead of starting an empty copy or stopping; if two copies exist, the step stops and names both.
