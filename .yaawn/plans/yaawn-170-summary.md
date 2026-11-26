# Summary: #170 — Every workflow step brings the issue's worktree up to date with the latest main first

Every workflow step now first brings the issue's work up to date with the latest main, so no step works on old code and nobody has to merge main by hand; when main's changes clash with the issue's own work, a helper session settles the clash and the step reports how each clashing file was settled.
