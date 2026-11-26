#### What changes

This change touches only skill instructions, the shared grill guide, and the website. No program code changes. Today `/yaawn-refine` sends every story to a subagent that decides whether to split it and how. After the change, the decision moves to the product owner. The agent gives a one-line hint first. The subagent runs only after the product owner chose to split, and it only proposes how to cut.

#### How the pieces fit together

`/yaawn-split-story` gets two roles. Its step 2 becomes the **split hint**: four quick size checks that give one line, `split — <reason>` or `no split — <reason>`. The refine session runs it itself, right after the draft, with no subagent. Steps 1 and 3–6 become the **split assessor**: a read-only subagent that returns slices, or `no cut: <reason>` when no sensible vertical cut exists. It never creates issues or posts comments. `/yaawn-refine` owns the flow around them: it shows the hint, asks the questions, and creates issues only after the product owner approves the slices.

```mermaid
flowchart TD
  D["Story draft"] --> H["Split hint (refine runs it itself)"]
  H -->|"no split"| G["Grill and quality check"]
  H -->|"split"| Q{"Product owner: split?"}
  Q -->|"Don't split + reason"| G
  Q -->|"Split"| A["Split assessor subagent"]
  A -->|"slices"| S{"Product owner reviews slices"}
  S -->|"Create these issues"| C["Create slice issues"]
  S -->|"Re-cut + feedback"| A
  S -->|"Drop the split"| G
  A -->|"no cut or failure"| N{"Continue unsplit or stop?"}
  N -->|"Continue"| G
  N -->|"Stop"| X["End without saving"]
  G -->|"Product owner asks to split"| A
  G --> V["Save issue, then decline comment if the hint said split"]
```

#### From today to the new state

A small story no longer waits for a subagent: the product owner sees "No split recommended" and the grill starts. A re-cut sends the previous slices and the product owner's feedback to a fresh assessor run, as often as needed. Because the split question is settled before the grill, `/yaawn-grill-story` and the sprint-size checks in the quality check never bring it up again. The product owner can still ask to split at any point before the save; the grill then stops and its answers so far are dropped. When the hint said "split" but the story is saved unsplit, refine posts a comment with the product owner's reason right after the save. The comment goes through a temporary file, so the free-text reason never runs as part of a shell command. A direct run of `/yaawn-split-story` skips the hint, because running it already means "split".

#### Verification

There are no new tests, since no test reads skill prose. Each behaviour is checked by walking through the new instructions scenario by scenario. Then `npm run sync:self` copies the changed skills into `.yaawn/`, and `npm run lint` and `npm test` confirm the two copies match.
