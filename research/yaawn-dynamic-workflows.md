# Yaawn Workflow — Dynamic Workflows (Claude Code): Research & Improvement Potential

Date: 2026-11-06
Source: Anthropic, "Introducing dynamic workflows in Claude Code" — https://claude.com/de/resources/articles/introducing-dynamic-workflows-in-claude-code (now GA), plus Claude Code docs and hands-on coverage of `ultracode` / orchestration scripts.

## 1. What dynamic workflows are

- Claude **writes a JavaScript orchestration script** that runs in a background runtime while the chat stays free, fanning out **tens to hundreds of parallel subagents** (primitives: `agent()`, `parallel()`, `pipeline()`, `phase()`). The orchestrator script itself costs **zero tokens** — all token cost is in the `agent()` calls. The runtime handles concurrency caps, schema validation, progress reporting, and **resume on interruption**.
- Agents address the problem from **independent angles**, other agents **try to refute** what they found, and the run **iterates until the answers converge**.
- Named use cases: (a) codebase-wide bug hunts / security audits with independent verification of every finding, (b) large migrations spanning thousands of files, (c) **critical work that needs adversarial checking** before a human sees the result.
- Triggers: ask for a workflow explicitly, or the **`ultracode`** setting (effort xhigh; Claude auto-decides when to fan out; requires Claude Code v2.1.154+; on by default for Max/Ultra/Team/Enterprise, Pro enables in `/config`). The **first run shows what will run and asks for confirmation**; org admins can disable workflows in managed settings.
- Caveat from the article: workflows consume **substantially more usage** than a typical session — start scoped.

## 2. Where this maps onto the yaawn workflow

Pipeline for reference: `/yaawn-prepare-plan` → `/yaawn-write-*` → `/yaawn-grill-*` → `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan` (or `/yaawn-extract-learnings` for prototypes). Each skill starts in a new session and works only from files.

### 2.1 Parallel adversarial grilling (`/yaawn-grill-design`, concept grills)

- Today a grill is **one persona in serial rounds** over the "frontier" (`.yaawn/yaawn-grilling.md`): every open decision whose prerequisites are settled, asked via the interactive ask tool, with pushback from the persona.
- Dynamic workflows map to the article's core pattern: fan out **several persona agents in parallel** (security, performance, maintainability, UX) attacking the design at once, plus **refuting agents**, then a convergence pass that reconciles disagreements into the decision log `.yaawn/plans/yaawn-<issue>-decisions.md`.
- **Boundary:** decisions stay the user's ("never answer your own decision questions"). Workflows fit the *attack and fact-finding* phase; the human still settles each branch in rounds. Grill rounds themselves should stay serial and interactive.

### 2.2 Just-in-time exploration in `/yaawn-create-plan`

- Today exploration goes to **one subagent at a time**, only when the discussion first needs its facts, and writes facts into the decision log.
- A workflow could fan out **parallel codebase probes** — all callers of X, all similar patterns, test-coverage gaps, an OWASP pattern sweep (the `yaawn-owasp-security` lens is already loaded silently during planning) — with **each finding independently verified** before it enters the log. This is the article's "search in parallel, verify every finding" shape.

### 2.3 The verification gate (`/yaawn-verify-executed-plan`)

- Article use case (c): "when the cost of a wrong answer is high, adversarial agents work to break the result before you see it" — exactly the pre-PR gate.
- Today one Reviewer persona runs the Definition of Done checklist and `.yaawn/yaawn-verification-commands.md` one command at a time. A workflow could run **independent verification attempts in parallel** (acceptance criteria, DoD, security re-audit, clean-code review of the diff) plus **refutation agents against the diff**, converging before the PR opens.

### 2.4 Overnight implementation at scale (`/yaawn-implement-plan`)

- yaawn already has its own orchestrator (`scripts/overnight.ts`): lanes per issue in git worktrees, implement → summarize → review → fix as small sessions, token metrics in `.yaawn/metrics` — a hand-rolled dynamic workflow.
- For **large migrations** (article's Bun port: hundreds of agents, two reviewers per file, fix loop until build+tests clean), the per-file fan-out inside a lane is where a native dynamic workflow would beat the current small-session loop.

### 2.5 Resumability compounds with yaawn's file-based handoff

- Workflows checkpoint and resume mid-run; yaawn already resumes across *sessions* via files under `.yaawn/plans/` ("never from an earlier conversation").
- If workflow progress is written into the plans directory, an interrupted run's findings survive into the next skill's session — a direct fit with the existing architecture.

## 3. Tensions to design around

- **Token economy.** yaawn treats tokens as a first-class constraint (decision log instead of transcript, compaction allowed, just-in-time exploration); the article warns workflows consume substantially more usage. But the **zero-token orchestrator cuts the other way**: coordination logic moves out of the transcript into the script, so only the `agent()` calls cost. yaawn already records per-session tokens in `.yaawn/metrics` — extend that to workflow runs and cap concurrency/scope (the article itself recommends starting scoped).
- **Human-in-the-loop vs. autonomy.** Workflows are autonomous; yaawn's grills are deliberately interactive. Clean split: **workflows for the autonomous spans** (exploration, verification, large-scale implementation, refutation), **serial grills for decisions**.
- **Governance.** Adopt the article's model: the first workflow run per project shows the orchestration plan and asks to confirm (mirrors yaawn's "nothing without approval" culture), and make it disable-able via `.yaawn/yaawn-settings.json` — the natural home for a yaawn analog of `ultracode`, e.g. auto-fan-out when a plan's `### Files to Change` exceeds N files.

## 4. Bottom line

Biggest wins, in order: (1) parallel verified exploration during `/yaawn-create-plan`, (2) adversarial parallel verification in `/yaawn-verify-executed-plan` before the PR opens — both preserving yaawn's "user decides, files persist" model — and (3) native fan-out for large migrations inside `/yaawn-implement-plan`. Grill rounds stay serial and interactive; that is where yaawn's value already is.

Possible next step: a spike issue — "Can a dynamic workflow replace the just-in-time exploration subagents in `/yaawn-create-plan` without blowing the token budget?" — measuring `.yaawn/metrics` token usage with and without fan-out on a real plan.

## 5. Transfer to Copilot and Vibe

Don't port the *vendor feature* — port the *pattern* as agent-neutral instructions with a per-agent adapter table, exactly how yaawn already abstracts the ask tool in `.yaawn/yaawn-grilling.md` (Vibe `ask_user_question`, Claude Code `AskUserQuestion`, Copilot CLI `ask_user`, VS Code `vscode_askQuestions`). The skills are plain markdown, so the fan-out pattern is written once and only the "how to spawn parallel subagents" line differs per agent.

Parallel orchestration available per agent (as of 2026-11):

| Agent | Fan-out primitive |
| --- | --- |
| Claude Code | Native dynamic workflows / `ultracode` (JS orchestration script, background runtime, resume on interruption); fallback: parallel Task-tool subagents |
| Copilot in VS Code | Agent teams (coordinator delegates to teammates), multiple sessions in Agent HQ, custom agents/subagents |
| Copilot CLI | `/tasks` background tasks, `/fleet` for dispatching many, `/research` as a built-in workflow, session resume; cloud Copilot coding agent on github.com for async long runs |
| Mistral Vibe | Concurrent subagent spawns (task tool / `tools.agents.spawn` with named configs), reconciled by the main agent; long runs via background `tools.process` |

The transferable design has three parts:

1. **Agent-neutral instruction + adapter table.** Write the pattern once — "fan out N persona subagents on the design/diff, each writes findings to its own file under `.yaawn/plans/`, a refutation agent attacks each finding, the main agent reconciles disagreements into the decision log" — with a per-agent row: Claude Code → dynamic workflow or parallel Task subagents; Copilot VS Code → agent team; Copilot CLI → `/tasks` + `/fleet`; Vibe → concurrent subagent spawns. Every agent can express "parallel subagents writing results to files"; only the syntax differs.
2. **Files are the real portability mechanism.** yaawn's rule "each skill works only from files, never from an earlier conversation" makes results agent-agnostic: whatever ran the fan-out, the next skill in any agent reads `.yaawn/plans/yaawn-<issue>-*.md`. Convergence and refutation also become agent-neutral: every finding verified by a second agent; unresolved disagreements recorded as open questions in the decision log.
3. **Governance and metrics stay in yaawn's own layer.** Confirmation-before-run maps onto each agent's existing permission model (Vibe permission flow, Copilot approval modes) plus yaawn's "nothing without approval" culture; the on/off switch and thresholds (e.g. auto-fan-out when `### Files to Change` exceeds N files) live in `.yaawn/yaawn-settings.json`, read identically by every agent. Token metrics keep the existing `.yaawn/metrics` format regardless of which agent ran the fan-out — that is how cost is compared across agents.

Applied to the three use cases: parallel verified exploration in `/yaawn-create-plan` (any agent: 3–5 explorer subagents + 1 verifier); adversarial verification in `/yaawn-verify-executed-plan` (Copilot: agent team with reviewer teammates; Vibe: reviewer + refuter subagents; Claude Code: workflow); large-migration fan-out in `/yaawn-implement-plan` (Claude Code: native workflow; Copilot: cloud coding agent per file batch; Vibe: subagents per file with a fix loop — yaawn's existing `overnight.ts` already does this agent-side, so this is where the adapters diverge most).

Caveat: native dynamic workflows are Claude-Code-only, so on Copilot/Vibe the same pattern costs more main-transcript tokens (no zero-token orchestrator). Keep fan-out scoped to verification and exploration rather than the whole pipeline, and record per-agent token deltas in `.yaawn/metrics` to prove it.
