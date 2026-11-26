# Review: #164 — chunk 6 of 17

## Verdict

blocking: 2
findings: 2

The session failure handling has two gaps that can prevent the overnight run from recovering safely.

## Findings

### 1. Timed-out session descendants can continue running

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.ts:345`
- **What is wrong:** Plan step 10 and design decision 29 require the timed-out session's process group to be killed. If the leader exits on SIGTERM while a descendant ignores it, the exit handler cancels the scheduled SIGKILL and sends only another SIGTERM. The descendant can continue editing the worktree while the stage starts a repair or review, defeating the timeout and potentially interfering with subsequent work.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.ts`, ensure timed-out process groups receive the escalation even when their leader exits, and wait for cleanup before allowing the stage to continue.

### 2. Failure evidence is truncated before classification

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.ts:114`
- **What is wrong:** Plan steps 9 and 10 require known outside causes and usage limits to be detected before a repair. `keepTail` retains only 20 lines, so an authentication, disk, rate-limit, or outage message followed by more than 20 lines of diagnostics is discarded before the classifier sees it. The lane then treats the failure as an internal problem and may spend repair sessions or fail instead of waiting or stopping for the actual cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.ts`, retain or classify failure evidence independently of the 20-line display tail so relevant signals survive subsequent diagnostic output.
