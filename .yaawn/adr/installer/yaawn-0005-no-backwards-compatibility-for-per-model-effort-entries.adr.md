---
status: accepted
date: 2026-12-23
---

# No backwards compatibility for per-model effort entries

## Context and Problem Statement

The project settings file saves a thinking effort per overnight stage. The setup wizard of v0.11.0–v0.11.1 could write per-model effort entries (`effort.<stage>.models.<model>`) next to the stage-wide `default`; no current release can create them, only preserve them across saves, and effort resolution still honors them (a per-model entry wins over the stage's `default`). The question is whether the settings format and the resolution must keep honoring these entries, and which shape a stage's saved effort keeps once they are gone.

## Considered Options

- Keep honoring per-model entries forever: old files keep their exact behavior, but the dead branch stays in the format, the resolution, and the wizard's save path
- Remove per-model entries and flatten a stage's effort to a plain string (`effort.<stage>`): one literal shape, but files a current release wrote (the `{ default }` object) either stop being read or need a permanent dual-shape reader
- Remove per-model entries and keep the `effort.<stage>.default` object shape, treating leftover `models` keys like any other unknown key

## Decision Outcome

Chosen option: "Remove per-model entries and keep the `effort.<stage>.default` object shape, treating leftover `models` keys like any other unknown key", because no current release can write per-model entries, so honoring them only keeps a dead branch alive, and keeping the object shape lets every settings file a current release can write behave exactly as before with no compat reader.

### Consequences

- Good, because one settings shape and a shorter resolution path remain to maintain and test.
- Good, because files a current release writes keep their saved efforts and launch commands unchanged.
- Bad, because per-model entries left behind in v0.11.x settings files are no longer honored, and the next setup-wizard save drops them from the file.
