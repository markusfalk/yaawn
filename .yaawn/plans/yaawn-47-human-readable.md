Think of yaawn skills as a receptionist that greets you, then does a bunch of paperwork before you can talk to anyone. This plan makes the receptionist ask you the first real question right away, instead of making you wait while the paperwork piles up.

**What changes**

#### 1. A quick question before the paperwork (`/yaawn-prepare-plan`)

When you start preparing a story, the skill currently sends the story to a helper that reads it carefully and suggests how to split it — that takes time. The plan adds one quick question first: **"Does this story fit in one sprint?"**

- You say **"fits"** → the helper is skipped. You go straight to the story conversation.
- You say **"too big"** or **"not sure"** → the helper runs, exactly as before.

It's like a triage nurse asking "Is this a quick fix or something bigger?" before sending you to a specialist.

#### 2. Open questions show up first (`/yaawn-implement-plan`)

When you start an overnight run, the skill currently runs every safety check first — checking tools, reading issues, looking for conflicts — and only then shows you any unanswered questions. That can take a while.

The plan adds a fast `questions` command that does only one thing: fetches the issues and prints the unanswered questions. It runs in seconds. You answer them, then the full safety checks run exactly as before — nothing is skipped.

It's like a waiter taking your drink order before checking if the kitchen is open, instead of making you wait at the door.

#### 3. Safety checks run side by side (`/yaawn-implement-plan`)

The full safety checks are like a checklist where each item waits for the previous one to finish — even when they have nothing to do with each other. The plan runs the independent checks at the same time, like opening several browser tabs instead of loading pages one after another.

The order of the results stays the same. If a check goes wrong, you still see every problem at once. Nothing launches until every check passes.

#### How it ships

The change goes directly into the skill files and helper scripts. There is no on/off switch — it's a workflow improvement, not a new feature that needs a kill switch. If something goes wrong, you revert the change.

Every edit is made twice: once in the working copy (`.agents/skills/`) and once in the published package (`packages/agent-skills/agents/skills/`), so they never drift apart.

```mermaid
flowchart TD
    subgraph prepare["/yaawn-prepare-plan — Story path"]
        A[Draft the story] --> B{Fits in one sprint?}
        B -->|Yes| D[Grill the story]
        B -->|No / Not sure| C[Split assessment]
        C --> D
    end

    subgraph implement["/yaawn-implement-plan"]
        E[questions command<br/>fetch + print fast] --> F[You answer]
        F --> G[Preflight — all checks in parallel]
        G --> H{All checks pass?}
        H -->|Yes| I[Launch overnight]
        H -->|No| J[Show every failure]
    end
```
