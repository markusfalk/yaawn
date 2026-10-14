# Pruning Skills

> Source: [The Missing Manual: How to Write Great Skills — Matt Pocock](https://www.youtube.com/watch?v=UNzCG3lw6O0)

A massive skill is usually a symptom of one of these failure modes. Pruning is a final pass over the entire skill — `SKILL.md` and reference material alike.

## Single Source of Truth

Every part of the skill — steps, templates, definitions — should exist in exactly one place. Don't restate the same rule or material across multiple sections or files.

## Sediment

Shared skills accumulate sediment: contributors add material but don't feel brave enough to delete or modify anyone else's. Symptoms are stale passages, irrelevant detail, and content that ignores the skill's structure. Fix by checking each addition's branch relevance — move it to the branch it belongs to, or delete it. Stale content gets removed outright.

## No-ops and the Deletion Test

A no-op is content that appears to do something but doesn't change the agent's behavior — e.g., a paragraph telling the agent to "write a long detailed commit message" when it would do that anyway. Apply the **deletion test**: if removing the passage wouldn't change the outcome, remove it. No-ops are especially common in agent-written skills.

## Branch-Only Material

Identify the skill's branches — the distinct ways it can be used. Reference material needed on _every_ branch may stay in `SKILL.md`; material needed on only _one_ branch belongs in a separate file behind a context pointer ("If you need the ADR template, read `references/adr-template.md`"). This keeps the always-loaded core as small as possible.
