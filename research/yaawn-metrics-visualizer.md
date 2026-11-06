# Yaawn run metrics visualizer: research report

Date: 2026-11-06
Method: grilling session (33 decisions) plus a look at the repository and local agent session logs.
Status: shared understanding reached. Nothing has been built yet. Next step: `/yaawn-prepare-plan` for the two issues below.

## Goal

When `/yaawn-implement-plan` finishes a lane, it writes the run's token usage to `.yaawn/metrics/yaawn-runs.jsonl`. We want a tool that turns this log into a terminal report like the installer's. The report should answer three questions:

1. **Is token usage going up or down?**
2. **Which workflow step uses the most tokens?**
3. **Have we hit the ~120k token limit?** Above about 120k tokens of context, agents work less well.

## 1. What the metrics log contains today

- Path: `.yaawn/metrics/yaawn-runs.jsonl` (`metricsLogPath`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts:28`).
- One JSON object per lane, appended by the main copy when the lane ends. Schema: `RunMetric` (`metrics.ts:38`): `timestamp`, `issue`, `state` (`done` | `failed` | `stopped`), optional `stage`, `agent`, `debug`, `prototype`, `worktree`, `branch`, `sessions[]`.
- Each `sessions[]` entry is `{ session, usage }`. `usage` is `null`, `{ mainAgent, subagents }` (Copilot, Claude), or `{ allAgents }` (Vibe). Each holds `{ inputTokens, cachedTokens, outputTokens }`. `inputTokens` includes cached tokens.
- Documented session labels, in run order: `overnight-session-<i>`, `summarize`, `review-<i>`, `fix-session-blocking`, `fix-session-non-blocking`.

What is actually in the log (2026-11-06):

| Fact | Value |
| --- | --- |
| Lines | 13 |
| Lines with token data | 2 (#104 with 7 sessions, #94 with 1 session) |
| Lines with `sessions: []` | 11 (recorded before usage tracking existed) |
| States seen | `done` only |
| Lines with an `agent` field | 0. The interface and the README example have the field, but older lines do not. |
| Undocumented session labels | `run` (#94, older format) |

The reader must handle a missing `agent`, `debug`, or `prototype` field and session labels outside the documented list.

## 2. `inputTokens` is a session total, not a context size

The recorder takes each session's **total** at session end, summed over all turns and models:

- Copilot: `--usage-output-file` → `report.agentMetrics[*].modelMetrics[*].usage` summed (`usage.ts:108`, `usage.ts:121`).
- Claude: the last stream-json `result` event, `usage` + `modelUsage` (`usage.ts:139`).
- Vibe: `export.json` → `usage` (`usage.ts:179`).

So one #104 implement session shows `inputTokens: 560300`, and its review session `755500`. These numbers are far above 120k, but they don't mean the context hit 120k. **The current log can't answer the limit question.** That needs the largest single model call per session (peak context), which is not recorded today.

## 3. Where per-call token counts exist, by agent

Confirmed from real local session logs, not just docs:

| Agent | Per-call source | Per-call input available? | Evidence |
| --- | --- | --- | --- |
| GitHub Copilot CLI | `~/.copilot/session-state/<session-id>/events.jsonl`, `session.usage_record` events, one per model call | **Yes**: `data.usage.inputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `outputTokens`, plus `maxPromptTokens` (the model's context window, e.g. 200000) | Seen in a real session log. Overnight sessions run with `--share <transcript>` and `--usage-output-file` (`agent.ts:164`). The usage file has totals only. |
| Claude Code | stdout stream-json, each `"type":"assistant"` event → `message.usage` | **Yes**: context of the call = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` | Seen in a real transcript. Overnight sessions already run `--output-format stream-json --verbose` (`agent.ts:184`), and stdout is kept as the `.jsonl` transcript. Only the `result` event is parsed today. |
| Mistral Vibe | `~/.vibe/logs/session/<session>/meta.json` and the `export.json` written via `--output-dir` (`agent.ts:199`) | **No true peak.** Only session totals plus the last turn: `last_turn_prompt_tokens`, `last_turn_cached_tokens`, `context_tokens` | Seen in a real `meta.json`. Whether `export.json` has the same `last_turn_*` fields still needs checking when Issue A is built. |

Copilot's events also carry `maxPromptTokens`, so a later version could show each model's own window instead of one fixed limit. That is not part of the current scope.

## 4. Mermaid or terminal charts

[Mermaid](https://mermaid.js.org/intro/#diagram-types) has diagram types that fit the data (`xychart-beta` for trends and bars, `pie` for shares). But it needs a browser or Markdown viewer (VS Code, GitHub) to render. A terminal shows only the source text. To work like the installer (an in-terminal UI), the report draws its charts itself with ANSI characters (bars, sparklines) and adds no dependencies. Mermaid export was considered and rejected.

## 5. Workflow steps and the metrics

yaawn has five user-facing steps (README): **prepare → create → save → implement → verify**. Only **implement** (`/yaawn-implement-plan`) records tokens. Summarize, review, and fix sessions run inside implement (lane stages `implement → summarize → review → fix`, see `yaawn-implement-plan/SKILL.md`). The other four steps run interactively in the user's agent and record nothing.

## 6. CLI shape

The installer CLI (`packages/workflow/cli/src/cli/args.ts`) uses flags only (`--uninstall`, `--agent`) and has no subcommands yet. `npx @yaawn/workflow metrics` would be its first positional subcommand: a new parsing pattern to settle during the design grilling.

The project settings file is `.yaawn/yaawn-settings.json` (today: `{"agent":"copilot","verificationOpensPullRequest":true}`).

## 7. Decisions

### Scope

| # | Decision |
| --- | --- |
| Q15 | Two issues. **Issue A** records peak context per session. **Issue B** builds the metrics view. A comes first. |
| Q2, Q13 | The view ships as a subcommand of the published CLI: `npx @yaawn/workflow metrics`. |
| Q3 | Native ANSI terminal charts with no new dependencies. No Mermaid. |
| Q4 | A one-shot report printed to the terminal. Not an interactive menu. |
| Q14, Q33 | **No flags.** The report always covers all runs (Q24). `--last <n>` was removed. |

### Issue A: record peak context

| # | Decision |
| --- | --- |
| Q1 | "~120k limit" means **peak context per model call**, not session or run totals. |
| Q18 | A session's peak is its largest single call, main agent or subagent. |
| Q16 | For Vibe, record the last-turn context and mark it as "last turn, not peak". |
| — | Size of a call = input tokens including cached tokens (Copilot `inputTokens`; Claude `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`). |

### Issue B: the metrics view

#### Views (Q5)

1. Trend over time (up/down)
2. Tokens per workflow step
3. Limit check

#### Token split (Q6)

Usage is shown as three parts: **fresh input** (`inputTokens − cachedTokens`), **cached input**, and **output**. Main agent and subagents are added together.

#### Trend

| # | Decision |
| --- | --- |
| Q10 | One point per run, in time order. |
| Q11 | Two lines: the **raw total per run** and the **total per plan step** (run total ÷ number of implement sessions, `overnight-session-<i>`). |
| Q23 | Only `done` runs count in the trend. `failed` and `stopped` runs still count in the step and limit views. |
| Q22, Q28 | Verdict: compare the **latest done run** with the **average of all earlier done runs**. |
| Q29 | ↑ / ↓ when it differs by more than ±10%, otherwise →. The % change is shown. |
| Q30 | Each of the two lines gets its own verdict. |

#### Workflow steps

| # | Decision |
| --- | --- |
| Q7, Q9 | Show exactly the five steps: prepare, create, save, implement, verify. Steps with no data show "not recorded". Recording them is a separate future issue. |
| Q21 | Every implement-plan session (implement, summarize, review, fix, and older labels like `run`) counts under **implement**. No breakdown inside it. |
| Q31 | Each step's bar is the **average per run**, split into fresh, cached, and output. |

#### Limit check

| # | Decision |
| --- | --- |
| Q12, Q20 | The limit is the optional key `contextLimitTokens` in `.yaawn/yaawn-settings.json`, default `120000` when missing. The installer wizard doesn't ask for it. |
| Q19 | One bar per session comparing its peak with the limit. Sessions **over** the limit and those **at ≥90%** of it are marked. |
| Q17 | Runs with no recorded peak (everything logged before Issue A) are left out, and the report shows how many were skipped. Session totals are never used in their place. |

#### Robustness and output

| # | Decision |
| --- | --- |
| Q8 | Runs with `sessions: []` or no usage stay out of the token charts but still count in run statistics. |
| Q25 | Lines that won't parse or don't match the schema are skipped. The report prints "N lines skipped" with their line numbers. |
| Q26 | A missing log, or one with no token data, prints a short hint (run `/yaawn-implement-plan` first) and exits 0. |
| Q27 | No colors when `NO_COLOR` is set or output isn't a terminal. Charts fit the terminal width (80 columns when unknown). |

## 8. Open points for the design grilling (`/yaawn-grill-design`)

These are implementation questions, not product decisions:

- **Issue A, Copilot:** how a lane finds the session's `events.jsonl`. It needs the session ID, or a lane-owned copy of the event log. The file sits outside the worktree, so the recorder must read it as untrusted, with bounded reads and no symlinks, as `metrics.ts` already does.
- **Issue A, Vibe:** does `export.json` carry `last_turn_*`, or must `meta.json` be read?
- **Issue A:** the field name and position in `RunMetric.sessions[]` (e.g. `peakContextTokens`, plus a flag or kind for "last turn, not peak"). It must stay backward-compatible with existing lines.
- **Issue B:** how the CLI parses its first positional subcommand next to the existing flags. How the report reads `contextLimitTokens` (validation, bad values).
- **Issue B:** whether the per-plan-step line counts only `overnight-session-<i>` sessions. How it treats runs with no such sessions, such as the old `run` label.
- **Docs:** update `.yaawn/metrics/README.md` (it says "There is no built-in report command") and the website, per ADR [website/yaawn-0002](../.yaawn/adr/website/yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md).
- **Tests:** they belong in the mirror under `packages/workflow/` (Vitest and tsc don't cover `.agents/**`).

## 9. Out of scope

- Recording tokens for prepare, create, save, and verify.
- A per-model context window (Copilot `maxPromptTokens`) instead of one fixed limit.
- Mermaid export, an interactive menu, and filter flags.
