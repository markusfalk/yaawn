---
status: accepted
date: 2026-10-31
---

# Changelog shows only the latest release expanded

## Context and Problem Statement

The yaawn website (`index.html` at the repository root) lists every release of `@yaawn/workflow` in its Changelog section. The list grows with each release, and showing all entries expanded pushes the newest — the only entry most visitors care about — further down the page. The question is how much of the changelog the page shows by default.

## Considered Options

- Show all releases expanded: the full history is always visible without any interaction
- Show only the latest release expanded, all older releases behind a "Show older releases" toggle: the newest entry is the first thing a visitor sees
- Show the latest N releases expanded: a compromise, but N is arbitrary and still grows the visible section over time

## Decision Outcome

Chosen option: "Show only the latest release expanded, all older releases behind a 'Show older releases' toggle", because the latest release is the only one relevant to someone deciding whether to install or upgrade; keeping exactly one entry visible keeps the section at a stable size no matter how many releases ship, and the older history stays one click away.

### Consequences

- Good, because visitors land on the current release without scrolling past history.
- Good, because the changelog section stays a fixed, small size as releases accumulate.
- Bad, because older releases require one click to see.
- Bad, because each release must remember to move the previous latest entry into the collapsible; forgetting it leaves two entries expanded.
