---
status: accepted
date: 2026-10-31
---

# The plan skill is the only contact point

## Context and Problem Statement

yaawn ships many skills — for refining, grilling, writing, splitting, designing, implementing and verifying work — but users should meet the workflow through a single entry point. The rule in `AGENTS.md`: the contact point for users of this workflow is always only the yaawn pipeline, entered at its first step; all other skills are used by the pipeline steps under the hood. Pointing users at other skills directly is not intended, but not forbidden.

## Considered Options

- Every skill is a documented entry point users can invoke directly: flexible, but the yaawn pipeline, from its first step to its final gate, loses coherence
- One menu of entry skills, one per task type: more discoverable, but still fragments the flow
- Only the yaawn pipeline, entered at its first step, is the contact point; all other skills run under the hood: a single door into the workflow

## Decision Outcome

Chosen option: "Only the yaawn pipeline, entered at its first step, is the contact point; all other skills are used under the hood", because one entry point keeps what users need to learn and document small, and the yaawn pipeline stays the single coherent path from idea or issue to verified change.

### Consequences

- Good, because users only ever need to know one skill — the first pipeline step — to start, and the under-the-hood skills can change freely.
- Bad, because users cannot be pointed at a specialized skill for a one-off need — it is not intended, though not forbidden.
