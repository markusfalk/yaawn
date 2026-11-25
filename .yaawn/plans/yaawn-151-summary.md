# Summary: #151 — Automatically commit and push issue worktree changes at the end of each pipeline step

A pipeline step that finishes well now saves its work and sends it to the issue's own branch by itself, so you no longer have to do it by hand; a failed step still sends only its run log.
