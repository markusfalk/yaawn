Think of a parent waiting for a pizza. Today they go to sleep and hope the doorbell wakes them. Sometimes the bell never rings, so nobody hears the pizza has arrived. After the fix, the parent stays up and checks the door every few minutes. They also say how far along the pizza is.

#### What changes

- **The run ends cleanly.** When the overnight run has written its result, the launcher process (the program the agent started) now quits on purpose. Before, a leftover open connection could keep it alive. Then the agent never got its "it's finished" signal. That may be what went wrong in #60.
- **New `wait` command.** `overnight.ts wait <args>` takes the same arguments as `run`. It checks whether the run's process is still alive. It returns once the run has ended, or after at most 9 minutes (Claude Code stops any single command after 10). Each time it prints one line per lane, for example `#57 — stage implement, 3/7 steps done`. It lists processes without a shell and accepts issue numbers only. An error is never mistaken for "the run ended".
- **The agent keeps waiting instead of going idle.** After the start message, the agent no longer ends its turn. It calls `wait` again and again and posts each progress line. If you write a message while it waits, it answers you and keeps waiting. When `wait` says the run ended, it posts the final result without being asked.
- Every change is also copied to the published package copy (`packages/agent-skills/`).

```mermaid
flowchart LR
  A[Agent session] -->|starts| R[overnight.ts run]
  R --> L[lanes + agent sessions]
  L -->|write| F[result + progress files]
  R -->|exits explicitly when done| X((ended))
  A -->|loops, max 9 min per call| W[overnight.ts wait]
  W -->|reads| F
  W -->|progress lines / run ended| A
  A -->|posts the result unasked| U[Developer]
```

#### How we check it

Unit tests cover `wait`: which processes it matches, how it decides the run ended, the 9-minute limit, errors, and the progress lines. One manual test run in Copilot CLI checks that the result appears without being asked. Claude Code and Vibe are covered only by the design and the unit tests. `/yaawn-verify-executed-plan` stays in #52.
