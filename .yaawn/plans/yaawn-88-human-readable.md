Think of it like a team meeting where someone keeps a notebook of every big decision the team has already made. Today, yaawn's grill sessions walk in without that notebook. After this change, every grill session first checks the notebook, reminds you of decisions that are already settled, and — in design grills — adds new pages for decisions big enough to matter later.

#### How the pieces fit together

**A shared rulebook, written once.** A new file `.agents/yaawn-adr.md` becomes the single reference for everything ADR-related: how to find ADR files, how to read them, when to bring one up, which decisions are big enough to record, how to write a new one, and how to retire an old one without deleting it. All seven grill skills load this one file, so the rules exist in exactly one place.

**Grill sessions become ADR-aware.** Every grill skill — the six concept grills and the design grill — learns the same opening routine: figure out which domain the work belongs to, look for ADR files under `.yaawn/adr/<domain>/`, and read the relevant ones before the first question. If a question touches a topic an ADR already covers, the session surfaces that ADR instead of re-arguing a settled decision. If an answer contradicts an existing ADR, the session asks whether the old ADR should be superseded.

**Concept grills mark, design grills write.** The six concept grills never write ADRs. They only tag decisions that look ADR-worthy with an inline `[ADR]` marker in their results, so a later design grill or the plan pipeline can promote them. The design grill goes one step further: when a decision passes all three gates — hard to reverse, surprising without context, a real trade-off — the agent proposes writing an ADR and waits for your confirmation. On yes, it writes `.yaawn/adr/<domain>/yaawn-<number>-<title>.adr.md` in the standard MADR 4.x format. Superseding never edits an old ADR: the old file's status changes and both files link to each other.

**Silence when there is nothing to say.** If a repository keeps no ADRs, grill sessions behave exactly as today. The feature stays invisible — no mentions, no prompts.

**Same rules everywhere.** Everything above is mirrored into `packages/workflow/agents/`, the payload the published `@yaawn/workflow` package installs into consumer projects, so installed skills behave identically. The website's grill-skills section documents the new behaviour, and the project glossary gains the ADR term.

#### Flow at a glance

```mermaid
flowchart TD
    A[Grill session starts] --> B{ADR files in .yaawn/adr/domain?}
    B -- none --> C[Grill runs as today, ADRs stay invisible]
    B -- found --> D[Read relevant ADRs before round one]
    D --> E[Questions surface matching ADRs]
    E --> F{Answer contradicts an ADR?}
    F -- yes --> G[Ask: supersede the old ADR?]
    F -- no --> H[Grill continues]
    G --> H
    H --> I{Design grill: decision passes all three gates?}
    I -- yes, user confirms --> J[Write new ADR, link superseded one]
    I -- no --> K[Done]
```

#### What changes from today to the new state

- Today: grill sessions start with no memory of past decisions. New: they detect and read the project's ADRs before the first round and surface them when relevant.
- Today: a settled decision can be re-argued in every session. New: the session shows the ADR that settled it and asks before contradicting it.
- Today: significant decisions made during a design grill vanish with the session. New: decisions that pass the three gates are written to permanent ADR files, and concept grills tag candidates with `[ADR]` for later promotion.
- Today: ADR rules would need to live in every skill. New: one shared reference file holds all ADR logic; skills just load it.

#### How it is verified

Manual tests in a scratch repo: one run with ADRs present (detection, surfacing, superseding prompts, `[ADR]` marking, ADR writing), one run without ADRs (the feature stays invisible), and one run checking that decisions failing any gate produce no ADR while gated decisions produce ADRs only after confirmation.
