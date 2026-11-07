Think of each architecture decision record (ADR) as a single whiteboard per topic in a team room. Today, when a decision changes, a new sheet is pinned over the old one and every old sheet stays readable — the pile grows with every reversal, so each session reads more text. After this change, the team instead erases the board and rewrites it in place: still exactly one board per topic, the rewrite carries the new date and `accepted` status, and the earlier wording lives on in the room's recording (git version history).

#### How the change rolls out

This is a docs-and-convention change, applied in one pass across four places:

1. **The rulebook** — `.agents/yaawn-adr.md` gets its "Superseding" section replaced by "Reversing": on a reversal, the existing record is edited in place after the user confirms, keeping the same file and number. The status vocabulary loses `superseded by …`, and the never-overwrite / next-number rule is scoped to brand-new topics only.
2. **The grilling skills** — the seven `yaawn-grill-*` SKILL.md files change "ask whether to supersede" to "ask whether to reverse / update in place"; `yaawn-grill-design`, the only skill allowed to reverse, learns that updating in place is the reversal path.
3. **The published mirror** — every edit above is mirrored identically under `packages/workflow/agents/`, the copy the installer ships to consumer projects, and verified with `diff -r`.
4. **The website** — `index.html` describes the lifecycle the same way: a contradicting answer now asks whether to reverse the record in place instead of superseding.

#### The flow at a glance

```mermaid
flowchart LR
    A[Grill session finds a contradiction] --> B{Reverse the existing record?}
    B -- yes --> C[Edit the ADR in place: same file and number, fresh date, accepted]
    B -- no --> D[A new topic gets a new ADR number]
    C --> E[One record per topic; earlier wording recoverable from git history]
```

#### How we know it worked

Verification is grep plus `diff -r`: no ADR-related "supersede" wording remains in either payload tree (the decision-log `(superseded)` marker in `yaawn-create-plan` is a different mechanism and stays), and `.agents/` and `packages/workflow/agents/` are byte-identical.
