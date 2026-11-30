#### From today to the new state

Today an overnight run prints one bare line per stage — `#185 implement`, `#185 review` — so the developer cannot tell which agent is working or what it is doing without interrupting the agent or opening log files. After this change every stage line carries a tag naming the agent, model, and effort, like `[claude / opus / high]`; the implement, summarize, and verify stages print one bullet per step as it starts; a review's fix phase prints how many findings it found (and how many block) plus one bullet per finding; and a mid-run failure prints the cause and how to unblock. The final summary, the keep-awake box, and the metrics report stay exactly as they are.

#### How the pieces fit together

Each lane — one issue's work session — reports progress by writing small marked lines (`yaawn-step:`, `yaawn-fix:`, `yaawn-finding:`) to its own output, next to the existing stage markers. The launcher, the process that watches all lanes, reads those lines, checks every field against a strict bounded shape, and rebuilds each line from the checked fields before printing. The agent tag does not come from the lane at all: the launcher reads it from the trusted settings and adds it to every stage line. The work is built in slices — tag first, then the marker grammar, then step bullets, fix lines, and the failure note — with the tests for each slice green before the next starts.

```mermaid
flowchart LR
  lane["lane session"] -->|"bounded markers on its output"| parser["launcher parser"]
  settings["trusted main-copy settings"] -->|"agent, model, effort"| tag["agent tag"]
  parser -->|"checked and rebuilt fields"| render["render templates"]
  tag --> render
  render --> terminal["developer's terminal"]
```

#### How the lines nest on the terminal

Stage lines stay at the top level with the issue-number prefix. Under an implement or verify stage line, one bullet appears per step as it starts — `Step N — …` for implement, the test command for verify. A fix line sits indented under its review line, with the finding and blocking counts and the agent tag, and one bullet per finding sits one level deeper, naming the finding and what the fix changes.

```mermaid
flowchart TD
  impl["#185 implement [agent / model / effort]"] --> s1["* Step 3 — …"]
  impl --> s2["* Step 4 — …"]
  review["#185 review — perspective (cycle 1 of 1) [tag]"] --> fix["fix (8 finding(s), 1 blocking) [tag]"]
  fix --> f1["* finding title — fix: what changes"]
  fix --> f2["* …"]
```

#### Why lane text is treated as untrusted

Lane output is not trusted, so every new marker field is checked against a strict pattern — numbers capped at nine digits, text limited to printable characters and capped in length — and the line is rebuilt from the checked fields and compared again before anything is printed. Control characters, escape sequences, and over-long text never match, so a hostile line is dropped, never displayed. Failure causes and unblock hints come from yaawn's own run results, not from the agent, and are capped to one line.

#### How it is verified

Every marker gets accept-and-reject tests, including control-character and over-length rejection. Rendering tests pin the tag on each stage line, the step bullets, the nested fix line with its full uncapped finding list, and the fallback when no counts arrive. The existing suites that pin the untouched surfaces — the walk-away banner, the final summary, the metrics report — must stay green without changes.
