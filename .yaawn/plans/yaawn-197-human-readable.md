#### What changes

Today a run result sums each stage's tokens as input, cached, and output. It never says how full a session's context got. The context is everything one request sends to the model, cached tokens included. The context limit (setting `contextLimitTokens`, default 120,000) is how much fits before the work gets worse.

After the change, the Stages and Review perspectives tables get a new column, `Peak context (limit 120K)`. A session's peak is its largest single request. Each cell lists every session of its row with that peak and its share of the limit, highest first, for example `fix-correctness-c1-blocking 110K (92% of limit) · near limit`. Marks flag `near limit` (90 % or more), `over limit`, and `last turn` (the last request stands in for the peak). Shares round to the nearest percent; the marks use the exact value. A session without a peak reads `not recorded` and comes last. The lane-total row names the one highest peak of the lane.

#### How the pieces fit together

The limit rule — default, setting key, 90 % threshold, near and over levels — already lives in the CLI for the metrics report. The agent payload cannot import CLI code, so it gets its own copy in `agents/lib/yaawn-context-limit.ts`. A CLI test compares both copies and fails when they drift apart.

```mermaid
flowchart LR
  subgraph Payload["Agent payload — run result"]
    Rule["Limit rule copy"]
    Reader["Settings reader"]
    Tables["Stages and Review perspectives tables"]
  end
  subgraph CLI["CLI — metrics report"]
    CliRule["Limit rule (existing)"]
    Report["Metrics report"]
  end
  Reader --> Tables
  Rule --> Tables
  CliRule --> Report
  Test["Contract test"] -. compares .-> Rule
  Test -. compares .-> CliRule
```

The run reads the limit from the main copy's settings when it writes the result. Missing: 120,000, no note. Invalid or unreadable: 120,000 plus one note line under the last table that names the setting. A display setting never fails a run. A lane that ended without a result shows `—` in the new column, like its other cells.

#### Where each session shows up

Each session is listed once, in its most specific place:

```mermaid
flowchart TD
  S["Session of the lane"] --> Q{"Review or fix turn of a perspective?"}
  Q -- yes --> P["Row of that perspective in Review perspectives"]
  Q -- no --> St["Row of its stage in Stages"]
  P --> L["Lane total: highest peak"]
  St --> L
```

A Stages row whose sessions all moved to the perspectives table reads `per perspective below`; a row with both kinds adds `; others per perspective below`.

#### Clearer token labels

Summed figures now read "tokens processed" and show input and output only, for example `21.8M input, 161.2K output`. The metrics report follows: issue details merge the fresh and cached columns into one `input` column, the total column becomes `tokens processed`, and bars draw two parts — input and output. Every summed label in the trend, picker, outcomes, cost-per-resolved, and perspectives views says "tokens processed". Totals keep their values. The metrics log and usage files keep their format, so old runs show with the new labels.

#### Verification

Unit tests cover the levels at 89.9 %, 90 %, 100 %, and 100.1 %, the rounding (89.6 % reads `90% of limit` without a mark), cell order and marks, session placement, lane totals, a lane without a result, and the settings reader (valid, missing, invalid, unreadable). One test shows a 200,000 limit changing the header, shares, and marks. The metrics report tests check the new columns and labels. The implement skill and both READMEs are updated to match.
