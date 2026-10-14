---
name: skill-review
description: 'Review and improve SKILL.md files using agentskills.io best practices and the trigger/structure/steering/pruning checklist. Use when: creating a new skill, reviewing a skill draft, improving skill quality, checking skill completeness, skill review checklist, skill best practices, definition of done for skills, skill quality gate, skill trigger design, leading words, pruning skills, turn and token economy, cost-efficient skills.'
context: fork
---

# Skill Review

Review SKILL.md files for quality and completeness using best practices from [agentskills.io](https://agentskills.io/skill-creation/best-practices) and [The Missing Manual: How to Write Great Skills](https://www.youtube.com/watch?v=UNzCG3lw6O0). This skill acts as a quality gate for skill creation.

## When to Use

- Before finalizing a new SKILL.md
- When reviewing an existing skill for improvements
- When a skill is not being discovered or invoked as expected

## Procedure

### Step 1: Load the Best Practice References

Read the reference files that apply to the skill under review. Not every reference is needed for every review — load the ones relevant to the issues you find.

- [Start from Real Expertise](./references/start-from-real-expertise.md) — Is the skill grounded in domain-specific knowledge?
- [Spending Context Wisely](./references/spending-context-wisely.md) — Coherent scope, moderate detail, progressive disclosure
- [Calibrating Control](./references/calibrating-control.md) — Matching specificity to fragility, defaults over menus
- [Patterns for Effective Instructions](./references/patterns-for-effective-instructions.md) — Gotchas, templates, checklists, validation loops
- [Refine with Real Execution](./references/refine-with-real-execution.md) — Execute-then-revise iteration loop
- [Using Scripts](./references/using-scripts.md) — One-off commands, self-contained scripts, designing scripts for agentic use
- [Choosing the Trigger](./references/choosing-the-trigger.md) — User- vs model-invocation, context load vs cognitive load
- [Steering with Leading Words](./references/steering-with-leading-words.md) — Leading words, leg work, hiding future steps
- [Pruning Skills](./references/pruning-skills.md) — Deletion test, sediment, single source of truth, branch-only material

### Step 2: Apply the Skill Review Checklist

Evaluate the skill against these criteria, organized by the core best practice areas:

#### Trigger & Discovery

| #   | Criterion                      | Question to Ask                                                                                                                                                                                           |
| --- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **Deliberate invocation mode** | Has user- vs model-invocation been consciously chosen? Model-invoked descriptions add context load on the agent (tokens + trigger unpredictability); user-invoked skills add cognitive load on the user.  |
| D1  | **Keyword-rich description**   | For model-invoked skills: does the `description` field contain specific trigger words that match how users would phrase their request? (User-invoked skills write the description for the human instead.) |
| D2  | **Clear purpose**              | Can someone understand what the skill produces within 10 seconds of reading the header?                                                                                                                   |
| D3  | **Honest scope**               | Does the skill clearly state what it does NOT do, to avoid false matches?                                                                                                                                 |
| D4  | **Name-folder match**          | Does the `name` field exactly match the folder name?                                                                                                                                                      |
| D5  | **Frontmatter validity**       | Is the YAML frontmatter syntactically correct (no unescaped colons, no tabs, description under 1024 chars)?                                                                                               |

#### Content Quality

| #   | Criterion                        | Question to Ask                                                                                                                              |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **Adds what the agent lacks**    | Does every instruction pass the deletion test — would the agent get it wrong if the instruction were removed? If not, cut it (it's a no-op). |
| C2  | **Coherent unit**                | Does the skill cover one focused workflow, not too narrow (forcing multi-skill loads) or too broad (hard to activate)?                       |
| C3  | **Moderate detail**              | Does the skill use concise stepwise guidance rather than exhaustive documentation covering every edge case?                                  |
| C4  | **Procedures over declarations** | Does the skill teach a reusable method, not a one-time specific answer?                                                                      |

#### Control Calibration

| #   | Criterion                         | Question to Ask                                                                                                                                                                            |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| K1  | **Specificity matches fragility** | Are fragile operations prescriptive and flexible operations loose? Is each part calibrated independently?                                                                                  |
| K2  | **Defaults, not menus**           | When multiple tools or approaches work, does the skill pick a clear default with brief alternatives?                                                                                       |
| K3  | **Gotchas captured**              | Are environment-specific facts that defy reasonable assumptions listed explicitly?                                                                                                         |
| K4  | **Validation included**           | Does the skill instruct the agent to validate its own work before finalizing?                                                                                                              |
| K5  | **Progressive loading**           | Is `SKILL.md` as small as possible (hard cap: 500 lines / 5,000 tokens), with material needed on only one branch of the skill moved behind context pointers in `references/` or `assets/`? |

#### Structure & Patterns

| #   | Criterion                         | Question to Ask                                                                                                     |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| S1  | **Visible procedure**             | Are the steps explicit and numbered so progress can be inspected at any point?                                      |
| S2  | **Referenced resources**          | Are all supporting files (scripts, templates, references) linked with relative paths and conditional load triggers? |
| S3  | **Output format templated**       | If the skill produces structured output, is a concrete template provided rather than prose description?             |
| S4  | **Checklist for multi-step work** | If the workflow has dependencies or gates, is there an explicit checklist?                                          |
| S5  | **Testable outcome**              | Does the skill define what "done" looks like — a concrete deliverable or state?                                     |

#### Steering

| #   | Criterion             | Question to Ask                                                                                                                                                              |
| --- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | **Leading words**     | Does the skill compress key behaviors into consistent, meaning-dense terms (e.g., "vertical slice") repeated throughout, instead of long prose?                              |
| L2  | **Leg work per step** | If the agent under-invests in a step (rushing it to reach a visible end goal), is the skill split so the agent sees only the current step, with future steps hidden from it? |

#### Pruning

| #   | Criterion                  | Question to Ask                                                                                                         |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| P1  | **Single source of truth** | Is every piece of guidance — steps, templates, definitions — stated exactly once across `SKILL.md` and reference files? |
| P2  | **No sediment**            | Is the skill free of stale, irrelevant, or branch-misplaced material accumulated over time?                             |

#### Turn & Token Economy

Agent sessions are stateless: the full transcript is re-sent on every model turn, so cost grows with context size × turn count. Skills should minimize both.

| #   | Criterion                 | Question to Ask                                                                                                                                                                                                                                                         |
| --- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | **No rediscovery**        | Does the skill state environment-static facts it already knows (file paths, commands, config locations) instead of having the agent rediscover them hop by hop each session? If task-specific input is needed, does it say to collect it from the user before starting? |
| E2  | **Combined verification** | Where multiple checks are needed (build, lint, test), does the skill prefer one combined command with a compact summary over separate sequential steps?                                                                                                                 |
| E3  | **Loops in scripts**      | If the workflow involves iteration (retry, poll, tweak-and-rerun), does the skill have the agent write a script that runs the loop, rather than driving it turn-by-turn?                                                                                                |
| E4  | **Sub-agents for noise**  | Is verbose multi-step work (test logs, build output, browser snapshots) routed through sub-agents that return only a short summary to the main transcript?                                                                                                              |
| E5  | **Phase handoffs**        | For long multi-phase workflows, does the skill define phase boundaries with handoff artifacts (e.g., plan.md) so work can resume in a fresh session with small context?                                                                                                 |
| E6  | **Lean context loading**  | During execution, does the skill avoid loading unneeded material into the conversation (e.g., targeted reads instead of entire files, suppressed or filtered command output)?                                                                                           |

### Step 3: Generate the Review Report

Produce a structured review with:

1. **Summary**: One-sentence assessment of the skill's readiness
2. **Passed criteria**: List criteria IDs that pass (e.g., D1, C2, K3)
3. **Failed criteria**: For each failure, state the criterion ID, what's wrong, and a concrete fix
4. **Highest-impact fix**: Identify the single change that would improve the skill the most
5. **Recommendation**: One of: **Ready**, **Needs minor changes**, **Needs rework**

### Step 4: Iterate

If the recommendation is not "Ready":

1. Apply the suggested fixes
2. Re-run the checklist on the changed areas only
3. Repeat until "Ready"

When iterating, read agent execution traces (not just final outputs) to identify vague instructions, inapplicable instructions, or too many options without a clear default — per [Refine with Real Execution](./references/refine-with-real-execution.md). Also check whether the skill's leading words are echoed in the traces; if not, strengthen them — per [Steering with Leading Words](./references/steering-with-leading-words.md).

## Definition of Done for Skills

A skill is "Done" when:

- [ ] All 30 checklist criteria pass (T1, D1-D5, C1-C4, K1-K5, S1-S5, L1-L2, P1-P2, E1-E6)
- [ ] The `description` field is under 1024 characters and, for model-invoked skills, keyword-rich
- [ ] The `name` field matches the folder name
- [ ] `SKILL.md` is under 500 lines
- [ ] All referenced files exist and are reachable via relative paths
- [ ] The skill has been invoked at least once and produced the expected output
