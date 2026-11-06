Think of the metrics report as a receipt for every run. Today it only shows the totals. This change adds a menu below the receipt. You pick one run from the menu and see its line items: which session used how many tokens.

#### From today to the new state

Today, `yaawn metrics` prints the all-runs report and stops. It also works in pipes and CI. After the change, it first checks for a terminal (an interactive window where you can type). Without one it stops at once with an error and exit code 1. With one, it prints the report as before. Then it shows a run picker: a scrollable list that shows 10 runs at a time. The picker reuses the existing `Prompts.select` seam that the install wizard already uses. Picking a run prints its details below and shows the picker again, with the cursor on that run. "Quit", Escape, and Ctrl+C all end the command with exit code 0. An empty log still shows today's hint and no picker.

```mermaid
flowchart TD
  A["yaawn metrics"] --> B{"Terminal?"}
  B -- no --> E["Error, exit 1"]
  B -- yes --> C{"Any token data?"}
  C -- no --> H["Today's hint, exit 0"]
  C -- yes --> R["All-runs report"]
  R --> P["Run picker"]
  P -- "pick a run" --> D["Print run details"]
  D --> P
  P -- "Quit / Escape / Ctrl+C" --> Q["Exit 0"]
  P -- "other error" --> X["One error line, exit 1"]
```

#### How the pieces fit together

The log reader also reads the `agent` field now. A new `run-details.ts` sorts the sessions of one run into five stages: implement, summarize, review, fix, and other. It reuses the report's existing maths for fresh, cached, and output tokens. Each session row shows its numbers and its share of the run total. A session without usage shows "no data" and counts toward no total. On top sits a header with issue, date and time, state, and agent. Long names are cut with "…" so every row fits the terminal width. Every text from the log is cleaned before printing, so a log line cannot inject terminal control codes.

#### Docs and verification

The help text, both metrics READMEs, the package README, and the website explain the picker, the details, and the new terminal requirement. The raw log stays readable with `jq`. Tests drive `run()` with a fake terminal and a scripted picker. Tests on `runMetrics()` cover stages, shares, "no data", and narrow widths.
