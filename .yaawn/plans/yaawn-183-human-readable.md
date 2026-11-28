#### What changes

Today, a run's result summary shows only which stages ran and how they ended. Timing and token details appear only when the run was launched with `--debug`. After this change, every run that ends done or failed always shows them, and the `--debug` option disappears from the launch options and the docs.

#### How it works

Every session of a run already writes a usage record to the run-metrics log — the file where a run records what happened. This change adds two optional fields to that record, the wall-clock start and end of the session, captured in one shared spot so every agent gets them automatically. When the run ends, the summary builder reads the session records and fills in two tables: the Stages table (one row per stage, plus a lane-total row) and the Review perspectives table. Both gain Agent, Time, and Tokens columns. A Time cell shows the local start, an arrow, the end, and the summed total in parentheses — for example `02:14:05 → 03:01:47 (47m 42s)`. A stage that never ran, or whose sessions carry no timing data yet, shows a dash instead. Every cell passes through the existing table-cell sanitizer, so nothing unsafe reaches the output.

#### The run flow

```mermaid
flowchart LR
    A[Run launched, no debug flag] --> B[Lanes run their stages]
    B --> C[Each session logs usage plus start and end time]
    C --> D{Run result}
    D -->|done or failed| E[Full tables: agent, time, tokens per stage and perspective, plus token totals]
    D -->|stopped| F[Minimal result, unchanged]
    E --> G[Same tables in the terminal and the issue comment]
```

#### From today to the new state

- Done and failed runs always print the per-target token list and the lane token total — no flag needed.
- `--debug` is still accepted on the command line but silently ignored, so old scripts keep working. New log lines record `debug: false`; the field stays in the log so historical records keep their meaning.
- Stopped runs keep their minimal result — no new columns or lists there.

#### Verification

Each step lands with a green test in its matching test file. The first test renders the full Stages table straight from session records; the others cover timing capture, the always-on result, the perspective columns, and removing the flag. The skill instructions and the metrics README drop every `--debug` mention.
