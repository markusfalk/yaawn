Think of the overnight run as a foreman with a crew. The foreman is the **parent** process (`overnight.ts run`). It hires one worker per issue, the **lane** (`overnight.ts lane <issue>`). Each worker uses tools one after another: the agent **sessions** for implement, review, and fix.

Today the foreman only says "started" and "finished". When the job is cut short, nobody writes anything down. The fix changes four things.

**1. Workers call out their stage.** Before each session, the lane prints one fixed line: `yaawn-stage: <issue> implement|review|fix`. The parent listens for that exact line from its own lane only. It prints the stage in the terminal and writes it into the lane's result file. A session can't fake the line, because session output never reaches that stream.

**2. The result file is always current.** The result file (`.yaawn/plans/yaawn-<issue>-overnight-result.md`) works like a whiteboard. It says `running — stage review` while the work goes on. When the run is stopped (Ctrl+C, terminal closed, killed), the parent writes `stopped in review` and prints the summary before it exits. If it is killed so hard it can't react, the whiteboard still shows the last stage.

**3. Nothing is left running.** Each session gets its own process group, a bundle of the session and everything it started. The bundle is cleared as a whole, so stray helpers can't keep the run "open" and delay the end notice. A forgotten 5-second timer is also cancelled. If the parent dies, each lane notices (its input pipe closes) and stops its session.

**4. The skill text explains the new endings.** `SKILL.md` tells the agent how to report done, failed, and stopped runs. A leftover `running` after the process is gone means the run was killed in that stage.

```mermaid
flowchart LR
  A[Agent session] -->|launches| P[Parent: overnight.ts run]
  P -->|stdin pipe| L[Lane per issue]
  L -->|own process group| S[Sessions: implement → review → fix]
  L -->|stage line| P
  P -->|live result file| R[(yaawn-issue-overnight-result.md)]
  P -->|exits promptly| A
```

The new helpers live in two small modules with unit tests (`stages.ts`, `processes.ts`). Every change is copied to the package mirror. No feature flag: rolling back means reverting the change.
