---
name: grill
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round, then wait for the user's answers before the next round.

Ask every round through your structured question tool (`ask_user` in GitHub Copilot CLI, `AskUserQuestion` in Claude Code, `ask_user_question` in Mistral Vibe), never as plain text, so the user picks answers instead of typing them:

- One field per frontier question. Title it `Q<n> - <question title>`; put the question body in the description.
- Offer the concrete choices as options, your recommended answer first and marked `(Recommended)`, and preselect it as the default where the tool supports defaults.
- Use a yes/no field when the decision is binary; word it so "yes" accepts your recommendation.
- Use a multi-select field when several choices can apply together.
- If the tool caps questions or options per call, split the round over as few consecutive calls as it allows.

Only if no question tool is available, fall back to plain text, formatted like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent with a fresh context window to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.
