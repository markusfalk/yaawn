--- summary

#151 done
# Summary: #151 — Automatically commit and push issue worktree changes at the end of each pipeline step

A pipeline step that finishes well now saves its work and sends it to the issue's own branch by itself, so you no longer have to do it by hand; a failed step still sends only its run log.

## Stages

| Stage     | State                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| implement | passed                                                                                                                                                                                                                                                                                                                                                              |
| summarize | passed                                                                                                                                                                                                                                                                                                                                                              |
| review    | failed — 8 finding(s), 8 blocking; unresolved: The website still describes every metrics commit as metrics-only (not applied — the passage at `index.html:2604` is the released v0.12.0 changelog entry and true for that release; the current behaviour is already described at `index.html:1045`, `:1387` and `:1854`, and /publish adds the new changelog entry) |
| fix       | failed — 1 unresolved                                                                                                                                                                                                                                                                                                                                               |
| verify    | passed — 5/5 commands passed                                                                                                                                                                                                                                                                                                                                        |

run result: all 1 targets done
