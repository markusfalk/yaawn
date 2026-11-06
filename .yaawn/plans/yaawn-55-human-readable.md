Think of the save-plan script as a mail carrier that used to only look in one mailbox — the one you're standing next to. Now it knows how to walk to the right mailbox on its own.

## What changes

The script (`save-plan.ts`) learns a new trick: before it looks for a plan file, it asks git "which worktrees exist?" — like asking the post office for a list of all the offices. Then it checks three places, in order:

1. **The worktree you're standing in** — if the plan is here, it uses it. No walking needed.
2. **The issue's own worktree** — the one on the branch named `yaawn/<issue>`. This is the worktree named after the issue, like `yaawn-55-save-plan-finds-the...`.
3. **The main copy** — the default checkout at `<project>/main`.

This order matters. If you're standing in a worktree that has the plan, that one wins. If not, the script walks to the issue's own worktree or the main copy — whichever has it.

## What happens when things go sideways

- **Several worktrees have the plan, and you're in none of them** — the script stops and lists the worktrees, so you can pick one. It never silently picks.
- **No worktree has the plan** — the script stops and tells you to run `/yaawn-create-plan` first. It never makes up a plan from a conversation.
- **Git doesn't answer** (not a worktree project, git missing) — the script falls back to the old behavior: look only where you're standing. Nothing breaks for projects that haven't switched to the worktree layout.

## Where files land

- **Plan file and its plain-language summary** — they stay together. If the plan lives in another worktree, the summary is written next to it, in that worktree's `.yaawn/plans/` folder.
- **Temporary files** (the before/after snapshots of the issue body) — they stay in the worktree you're standing in. They're scratch paper, not keepsakes.

## How it's built

```mermaid
flowchart TD
    A[Run save-plan] --> B{Is the plan in the current worktree?}
    B -- yes --> F[Use it]
    B -- no --> C{Is the plan in the issue's own worktree<br/>branch yaawn/&lt;issue&gt;?}
    C -- yes --> F
    C -- no --> D{Is the plan in the main copy?}
    D -- yes --> F
    D -- no --> E[Git worktree list failed?]
    E -- yes --> G[Fall back: check only current directory]
    E -- no --> H[Stop: no plan found — run /yaawn-create-plan first]
    F --> I{Several worktrees have it<br/>and current is not one of them?}
    I -- yes --> J[Stop: name the worktrees]
    I -- no --> K[Read plan + write summary next to it<br/>Temp files stay in current worktree<br/>Save to GitHub issue]
```

## The moving parts

- **`worktrees.ts`** (shared helper, lives in the implement-plan skill) — one function goes from private to public: `currentToplevel()`. It answers "which worktree am I standing in?"
- **`save-plan.ts`** — learns the three-stop search. The old functions that built file paths from the current directory (`planPath`, `humanReadablePath`) now ask the search where the plan lives first.
- **`SKILL.md`** — the instructions are rewritten to describe the new search, so the user knows the script handles it.
- **Tests** — a new `save-plan.test.ts` covers every path the search can take: found here, found there, found nowhere, found in two places, git is grumpy.
- **Package mirror** — every changed file is copied identically to `packages/agent-skills/agents/skills/` so the published npm package stays in sync.
- **Website** — the `/yaawn-save-plan` card and the Save stage bullets mention the worktree search.

## Shipping

No feature flag, no gradual rollout. The script is a tool you run by hand — you get the new behavior the next time you run it. If something's wrong, reverting the commit puts the old behavior back.
