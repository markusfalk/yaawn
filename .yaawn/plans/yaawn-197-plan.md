### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How is the per-session list laid out in the run result: inside the stage and review perspective tables, under each stage, or as its own table? | /yaawn-grill-design | Inside both tables: a "Peak context (limit <limit>)" column whose cell lists each of the row's sessions, highest first; perspective turn sessions only in the Review perspectives table, every other session in its Stages row; the lane total names the lane's highest peak |
| 2 | Should the project glossary's Stage overview entry, which still says tokens show only with `--debug` although that flag is gone, be updated? | /yaawn-grill-design | Yes — done in the design step: the entry now names the agent, time, tokens processed, and each session's peak context; "Tokens processed" was added as a term |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | flag: no — only the figures in run results and the metrics report change; runs behave the same, so there is nothing to switch back to; rollback is a revert |
| 2 | Domain access | Run result changes in the agent payload (`packages/workflow/agents/`); metrics report changes in the CLI (`packages/workflow/cli/src/metrics/`, `config/wizard.json`); no runtime import across them | The CLI cannot import payload code at build; the payload gets its own copy of the limit rule in `agents/lib/yaawn-context-limit.ts`, and a CLI contract test keeps both copies equal — the pattern `cli/src/config/config.test.ts` already uses for `agents/lib/yaawn-agents.ts` |
| 3 | Run result layout | A "Peak context" column in the Stages and Review perspectives tables; each cell lists every session of its row, highest first | Keeps "every session listed" (criterion 1); a peak cannot be summed into one per-row figure |
| 4 | Session placement | Each session once, where most specific: perspective turn sessions (`review-<id>-c…`, `fix-<id>-c…`) only in the Review perspectives table, every other session in its Stages row; a Stages row whose sessions all sit there reads "per perspective below"; a mixed row lists its own sessions, then "; others per perspective below" | No duplicate entries; every session label the run creates maps to a stage row (`stageOfSession`), so none drops out |
| 5 | Peak cell format and marks | `<label> <peak> (<share>% of limit)` plus ` · near limit` (tokens × 100 ≥ limit × 90), ` · over limit` (> limit), ` · last turn` (stand-in peak); entries joined with `; `; peak in the compact form of the token cells, e.g. `fix-correctness-c1-blocking 110K (92% of limit) · near limit` | Same thresholds as the metrics report's limit check (Design Decision 5 of the story) |
| 6 | Session without a peak | `<label> not recorded`, listed after the sessions with a peak — whether the session reported usage or not (Antigravity always; Claude/Codex when the peak read failed) | The column is about peak context; the session's tokens still count in the sums |
| 7 | Session name | The raw session label the run records, e.g. `review-correctness-c1-2`, `verify-fix-1 retry 1` | Matches the usage files and the metrics log |
| 8 | Limit shown | Column header `Peak context (limit <limit>)`, e.g. `Peak context (limit 120K)`, in both tables | The Maintainer sees which limit every share is measured against (criterion 2) |
| 9 | Share rounding | Round to the nearest whole percent; the marks follow the exact rule | User's choice: 89.6 % reads "90% of limit" without a near mark |
| 10 | Lane total | `highest: <label> <peak> (<share>% of limit)` with its marks, over every session of the lane; `not recorded` when no session of the lane has a peak | The one figure to check first each morning |
| 11 | Lane without a result | `failedLaneResult` shows `—` in the Peak context column like its other cells | The parent holds no session data for that lane |
| 12 | Context limit in a run | Read at result time from the main copy's `.yaawn/yaawn-settings.json` through the payload's lenient settings reader, like `readLaneTimeouts`: missing → 120,000 silently; invalid or unreadable → 120,000 plus one note line right under the last table, naming the setting | A display setting never fails a run |
| 13 | Run result token cells | Header `Tokens processed`, cell `21.8M input, 161.2K output` — no cached part — in both tables, lane total included | Criterion 1: summed figures labeled "tokens processed", input and output only |
| 14 | Metrics issue details | Columns `input \| output \| tokens processed \| share \| duration` (input = fresh + cached, the total column renamed); bars two segments, legend `█ input  ░ output` | Criterion 3: no cached part, totals keep their values |
| 15 | Metrics report wording | Trend title `Tokens processed per finished run`; trend and details legend `█ input  ░ output`; picker row `{total} tokens processed`; outcomes header `tokens processed`; `Tokens processed per resolved issue: …` in every cost-per-resolved variant; perspectives `review … tokens processed, … · fix … tokens processed, …`; effort share keeps `effort` | Every summed figure reads the same; the perspectives view is renamed too by the user's choice (story Design Decision 7) |
| 16 | Internal interfaces | `StageSession` keeps `peakContext` (no longer `Omit<LaneSession, 'peakContext'>`); `usageLine` drops the cached part — its only caller is the stage overview; `stageTable` takes the context limit | Nothing outside the lane changes |
| 17 | Data migration | None — the metrics log and usage files keep their format; old runs render with the new labels | Only labels and the run result change |
| 18 | Persona | Maintainer | Tunes yaawn's stages against the context limit; Developers get the clearer figures too |
| 19 | Context use | Each session's peak context (one request's whole input, cached tokens included), measured against the context limit | Input summed over requests says nothing about the limit; caching saves cost, not context space |
| 20 | Gap | The run result is the place that lacks context use | The metrics report's limit check already lists sessions at 90% of the limit or more |
| 21 | Value type | Customer | Spotting context rot early keeps runs from producing worse work |

### Files to Change

- `packages/workflow/agents/lib/yaawn-context-limit.ts`
- `packages/workflow/agents/lib/yaawn-context-limit.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/metrics/render.ts`
- `packages/workflow/cli/src/metrics/issue-details-render.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/perspectives.test.ts`
- `packages/workflow/cli/src/metrics/outcomes.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-report.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`
- `packages/workflow/README.md`
- `packages/workflow/yaawn/metrics/README.md`

### LLM Plan

1. **[agent payload — run result]** Vertical slice: a target's result shows each implement session's peak context in its Stages row. Add `packages/workflow/agents/lib/yaawn-context-limit.ts` with the default limit (120,000), the setting key `contextLimitTokens`, the near rule (90 %), and a level function (`over` > limit, `near` tokens × 100 ≥ limit × 90, else `ok`) mirroring the CLI's `peakLevel`. Let `StageSession` keep `peakContext`, give `stageTable` the limit and a `Peak context (limit <limit>)` column, and fill a stage row's cell with `<label> <peak> (<share>% of limit)` per session, share rounded to the nearest percent, peak in the token cells' compact form. Prove it with one `run-result.test.ts` test through `targetResult`: an implement session with a 98,000-token peak reads `overnight-session-1 98K (82% of limit)` under `Peak context (limit 120K)`. Green before any further test — `run-result.ts`, `stage-overview.ts`, `agents/lib/yaawn-context-limit.ts`
2. **[agent payload — run result]** Marks and order: ` · near limit`, ` · over limit`, ` · last turn` (kind `lastTurn`), combinable; entries highest first joined with `; `; a session without a peak reads `<label> not recorded` and comes last, whether it reported usage or not. Unit-test the level function at 89.9 %, 90 %, 100 %, 100.1 % in `yaawn-context-limit.test.ts`, and the cell in `stage-overview.test.ts` (marks, order, not recorded, rounding 89.6 % → `90% of limit` without a mark) — `stage-overview.ts`
3. **[agent payload — run result]** Session placement: perspective turn sessions (`perspectiveOfSession` defined) fill only their Review perspectives row's Peak context cell (new column, same header); a Stages row lists only its sessions without a perspective, reading `per perspective below` when all its sessions have one and appending `; others per perspective below` when some do. Test a run with review, fix, and a `fix-conflict-1` session in `stage-overview.test.ts` — `stage-overview.ts`
4. **[agent payload — run result]** Lane total: the lane-total row's Peak context cell reads `highest: <label> <peak> (<share>% of limit)` with its marks over every session of the lane (`laneSessions`), or `not recorded` when none has a peak. Test single- and multi-target lanes and a lane without peaks — `stage-overview.ts`, `stage-overview.test.ts`
5. **[agent payload — run result]** Context limit from the settings: add `readContextLimit()` to `agent.ts` next to `readLaneTimeouts`, reading `contextLimitTokens` from the main copy's settings through `readSettings` and validating it with the lib module — missing → default without a warning; not a positive whole number, or settings unreadable → default plus a warning naming the setting and `settingsPath`. `reportFinalResult`/`finalResult` read it once and pass the limit and the warning to every `targetResult`; the warning becomes one note line right under the target's last table. Test in `agent.test.ts` (valid, missing, invalid, unreadable) and in `run-result.test.ts` (a 200,000 limit changes header, shares, and marks — criterion 2; an invalid value shows the note and the 120K header) — `agent.ts`, `run-result.ts`
6. **[agent payload — run result]** Tokens processed: `usageLine`/`formatTokens` in `usage.ts` drop the cached part (`21.8M input, 161.2K output`); the Stages and Review perspectives headers read `Tokens processed`; the partial-tokens note keeps working. Remove the "No per-session token list" and "never a per-session list" comments in `run-result.ts` and `usage.ts`. Update `usage.test.ts` and the existing `stage-overview.test.ts`/`run-result.test.ts` expectations — `usage.ts`, `stage-overview.ts`, `run-result.ts`
7. **[agent payload — run result]** A lane without a result: `failedLaneResult` in `lane-results.ts` passes the limit (read with `readContextLimit`) to `stageTable` and shows `—` in the Peak context column like its other cells. Test in `parallel.test.ts` — `lane-results.ts`
8. **[CLI — config]** Contract test in `config.test.ts`: import the payload's `yaawn-context-limit.ts` and assert its default, setting key, near percent, and level function agree with the CLI's `DEFAULT_CONTEXT_LIMIT_TOKENS`, `SETTING_CONTEXT_LIMIT_TOKENS`, `NEAR_LIMIT_PERCENT`, and `peakLevel` at the boundary values; the CLI's own files stay unchanged — `config.test.ts`
9. **[CLI — metrics report]** Issue details and bars: replace the fresh and cached columns with one `input` column (fresh + cached), rename `total` to `tokens processed`; `bar()` in `render.ts` draws two segments (input █, output ░) for the trend view and the issue details; legend `█ input  ░ output`. Rename the message keys in `messages.ts` (`metricsColumnFresh`/`metricsColumnCached` → `metricsColumnInput`) and `config/wizard.json`. Totals keep their values. Update `run-metrics-report.test.ts` and `index.test.ts` — `render.ts`, `issue-details-render.ts`, `messages.ts`, `wizard.json`
10. **[CLI — metrics report]** Wording of every summed figure in `config/wizard.json`: trend title `Tokens processed per finished run`; picker row `{total} tokens processed`; outcomes header `tokens processed`; `Tokens processed per resolved issue: …` in `metricsAggregatesCostPerResolved`, `…Partial`, `…NoUsage`, `…NoResolved`; perspectives `review {reviewTokens} tokens processed, {reviewDuration} · fix {fixTokens} tokens processed, {fixDuration}`; `effort` stays. The limit check stays as it is. Update `run-metrics-picker.test.ts`, `outcomes.test.ts`, `perspectives.test.ts`, and any other test asserting the old labels — `wizard.json`
11. **[docs]** `agents/skills/yaawn-implement/SKILL.md`: the Tokens cell example without the cached part and under `Tokens processed`, plus one line describing the Peak context column, its marks, `not recorded`, and the lane total. `packages/workflow/README.md` and `packages/workflow/yaawn/metrics/README.md`: fresh/cached columns and bars become input/output, sums read "tokens processed" — `SKILL.md`, `README.md`, `yaawn/metrics/README.md`
