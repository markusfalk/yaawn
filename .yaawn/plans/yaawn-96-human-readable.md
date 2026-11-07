Think of today's overnight run as one person trying to do the whole hike in a single day. The plan turns it into a relay race: each runner takes one leg, writes down where they got to, and the next runner picks up from there.

#### The implement stage becomes a loop of small sessions

Today the orchestrator starts one long implement session and hopes it finishes everything. After the change, it reads the progress log (a checklist of plan steps) and runs one short session per unchecked step. Before every session it rewrites the LLM plan, so each session sees the current state. If a session ends without checking off a single new step, the run fails instead of looping forever. An interruption just resumes from the checklist — the stage never restarts.

#### A dedicated summarize session closes the implement stage

Instead of growing the last implement session, a fresh small session runs afterwards. It reads the progress log and the diff, and writes the final summary file, including a list of things a human should still check manually.

#### Review works on the real diff, in chunks

Review no longer trusts the plan's file list, which drifts from reality. It measures the actual diff with git, packs the changed files into chunks of about 100 KB, and runs one read-only review session per chunk. The per-chunk reports are merged into one file: findings are renumbered, counts are summed, and if any chunk report is missing or unreadable, the review fails closed. If nothing changed, a zero-findings report is written without starting a session.

#### Fixes run in two passes

Fixing splits into a blocking pass first and a non-blocking pass second, each in its own session. Blocking problems get fixed even if the second session is interrupted.

#### Token usage is reported per session

The usage report lists one token entry per session (each chunk and each pass) plus a summed total, so the 150,000-tokens-per-session limit can be checked directly from the result.

#### Everything is mirrored and documented

Every change is applied identically to the published copy under `packages/workflow/agents/`, the skill docs, the project glossary, and the website are updated, and tests cover the new chunking, merging, and reporting logic.

#### Pipeline at a glance

```mermaid
flowchart LR
    A[Progress log] --> B[Implement chunk loop<br>one step per session]
    B --> C[Summarize session]
    C --> D[Review chunks<br>by actual diff size]
    D --> E[Fix: blocking pass]
    E --> F[Fix: non-blocking pass]
    F --> G[Per-session token report]
```
