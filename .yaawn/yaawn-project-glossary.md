# Project Glossary

The project's own settled terms. Technical grilling (`/yaawn-grill-design`) adds each term here the moment it settles, as `- **Term** — definition`, in alphabetical order — terms and short definitions only, no implementation details.
- **ADR** — an Architecture Decision Record: a permanent document capturing one significant architectural decision with its context, rationale, and consequences. Stored in `.yaawn/adr/<domain>/` and written by design grills when a decision passes all three ADR gates.
- **Context limit** — the context size, in tokens, above which a session is considered at risk of working less well; 120,000 unless the project settings set another value.
- **Declarative code** — code that states the desired outcome (the what) instead of the step-by-step control flow (the how)
- **Duration** — the wall-clock time a run or a session took, from its start to its end, recorded for every run state (done, failed, stopped). Runs logged before durations were recorded have none and show "-".
- **GitHub project** — a GitHub Projects board. Issue templates name the boards their issues are added to in the frontmatter `projects` field.
- **Installer** — the `@yaawn/workflow` command (`npx @yaawn/workflow`) that syncs yaawn's agent files into a consumer project and runs the setup wizard.
- **Issue details** — the metrics report view of one picked issue: a header with the issue, the dates of its first and latest run, its runs by state, and the agents used, then token usage per stage with its sessions underneath, each added up over all runs of the issue, drawn as a stacked bar and with its share of the issue total and its duration; the totals row shows the issue's total duration. Picking an issue clears the screen, so only its issue details show.
- **Issue picker** — the list below the metrics report of every logged issue, newest latest run first, each with its total tokens and total duration, from which the Maintainer picks one issue to see its issue details; an issue with a session near or over the context limit is marked with an orange or red dot.
- **Issue template** — a markdown template that pre-fills a new issue from its YAML frontmatter. yaawn ships six `yaawn-*` templates.
- **Issue worktree** — the git worktree an issue's implementation runs in, on the issue's own branch, next to the main copy; removed after its pull request opens when the developer agrees.
- **Language-tagged instruction** — an instruction file named yaawn-<topic>.<language>.instructions.md whose language tag gates installation on the consumer's selected languages.
- **Leftover agent session** — a coding-agent process (copilot, claude, vibe) from a previous overnight run that is still running in a worktree after the run's orchestrator was killed without a graceful shutdown. Detected by the pre-flight check, which asks the developer to stop them or refuse to start.
- **Limit check** — the metrics report view that compares each session's peak context with the context limit and lists only the sessions at or above 90 % of it or over it, each with its issue, run date and time, and session name.
- **Main copy** — the registered git worktree on the default branch in the bare-repo layout (`<project>/main`); the working copy where plan, grill, and launch sessions run, and the HEAD from which issue worktrees branch.
- **Main copy sync** — the one fast-forward of the main copy from its upstream at launch, before any lane's worktree is created, so every lane starts from the latest main. A diverged or unreachable upstream, or uncommitted changes while the main copy is behind, stops the launch.
- **Metrics report** — the terminal report printed by `npx @yaawn/workflow metrics` from the project's run-metrics log, with run statistics listing every run and its duration, a trend view and a limit check, followed by the issue picker; it needs a terminal.
- **Owl mascot** — the yaawn brand mascot, a small ASCII-art owl; the installer terminal shows it at five moments and the website uses it as its logo
- **Peak context** — the input of a session's largest single model call, cached tokens included, from the main agent or a subagent. Where an agent exposes no per-call data, the last turn's context stands in and is marked as such.
- **Projects field** — the `projects` key of an issue template's frontmatter; a list of GitHub project names.
- **Prototype** — a throwaway build of a feature idea to test with customers and learn what works, before committing to a full implementation. Runs on a `prototype/` branch that is never merged; learnings are extracted into a story.
- **Role file** — one file per user role in `.yaawn/roles/`, named `<slug>.role.md`, with the role name as its `#` heading, a description paragraph, and a `## Goals` section. Story skills read these files; with none, they write for the Developer.
- **Stage** — the step of the overnight run a lane is currently in for its issue: implement, summarize, review, or fix. Each stage runs as one or more small sessions — one implement session per plan step, one summarize session, one review session per diff chunk, and a blocking then a non-blocking fix session.
- **Stopped lane** — a lane whose run was ended from outside (Ctrl+C, terminal closed, killed) before it reached done or failed.
- **Timeline** — the series of events during a scrum sprint.
- **Trend view** — the metrics report view that shows token usage per done run over time, as a total per run and a total per plan step, each with the duration of the issue's runs, with a verdict on the latest run.
- **Workflow step** — one of the five plan workflow skills run for an issue: prepare, create, save, implement, or verify. Each run of a step that finishes its job has its token usage recorded in the run-metrics log.
