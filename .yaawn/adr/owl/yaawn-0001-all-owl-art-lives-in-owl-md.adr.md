---
status: accepted
date: 2026-10-31
---

# All owl art lives in owl.md

## Context and Problem Statement

The owl mascot appears in several places — the installer terminal and the website — and each appearance may need a different emotion. The rule in `AGENTS.md`: `owl.md` at the repository root is the single source of truth for all owl ASCII art; whenever the owl needs to be rendered, animated, or given a new emotion, `owl.md` is read first, and owl art is never invented from scratch — new emotions are added to `owl.md` following the existing format.

## Considered Options

- Owl art inline at each usage site: no shared file, but the art drifts between installer and website
- Programmatic generation of the owl: flexible, but hard to keep the hand-drawn character consistent
- One canonical file, `owl.md`, that every renderer reads and every new emotion is added to

## Decision Outcome

Chosen option: "One canonical file, `owl.md` at the repository root, as the single source of truth for all owl ASCII art", because every surface then shows the same owl, and adding an emotion means editing exactly one file in one known format.

### Consequences

- Good, because the mascot stays consistent across the installer terminal and the website.
- Good, because new emotions accumulate in one documented place instead of being reinvented per surface.
- Bad, because every render must read `owl.md` first — inlining art elsewhere is forbidden, so the file is a mandatory stop.
