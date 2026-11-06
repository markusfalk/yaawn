# What to grill: design

A calling skill may add topics the session must resolve — raise them as questions too, never decide them silently. When a calling skill's topic covers a branch here, ask only the calling skill's version.

## Scope

- Does every part of the design trace back to the story or an acceptance criterion?
- Is anything in the design not needed by the story?

## Approach

- Were real alternatives considered, and why does this one win?
- Does the design reuse the codebase's existing abstractions and patterns, or invent new ones without need?

## Data flow and interfaces

- Where does data enter, change, and leave, and which interface carries it (API, function signature, file format, event)?
- Does any interface change break an existing caller?

## Domain

- Which bounded context owns each change?
- Does any change reach across a domain boundary?

## Failure and edge cases

- What happens on errors, empty data, concurrent access, and missing permissions?

## Rollout

- Can the change ship incrementally and be switched off or rolled back?
- Does it need a data migration, and is that migration reversible?

## Verification

- How will each acceptance criterion be proven, and at which test level?
- Which test seams — existing public boundaries such as a module's public API, a route, or a CLI command — should the tests live at? Propose the candidates and ask the human to confirm each one explicitly; only confirmed seams go into the plan's `Test seams` row, and a plan that adds no tests records `n/a — <reason>`.
