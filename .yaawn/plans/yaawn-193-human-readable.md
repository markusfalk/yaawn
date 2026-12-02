#### What changes

Today the code-quality scanner (SonarCloud) reports 27 open findings of its two most severe kinds (CRITICAL and MAJOR) in the yaawn code. This change rewrites the flagged code so every one of those findings disappears. What the code does for users stays exactly the same — the existing tests already describe that behavior, so if they still pass, nothing user-visible changed.

#### How the fixes fit together

The 27 findings fall into a handful of repeated patterns, and each pattern gets one fix that is applied everywhere it appears:

- Sorting without a comparator: every `sort()` call gets a small shared helper that compares strings with `localeCompare` (compares the way the reader's language expects). The helper lives once in the agent payload and once in the cli, because the cli is not allowed to import from the agent payload; the root sync script uses the comparison inline.
- A loop whose stop condition and counter disagree: rewritten as a `while` loop, so the counter being tested is the one the loop body advances. This is cosmetic — the behavior is unchanged.
- Function references passed straight into iterator methods like `map` or `filter`: wrapped in small arrow functions so the binding stays explicit.
- Five functions too tangled to read at a glance: each is split into named helper functions, one per group of branches, so every function reads as a short list of steps.
- One timer that starts inside its own constructor: moved into an explicit `start()` step called right after construction.
- The website's inline script: the deeply nested callbacks around the owl animation are flattened into named functions, and attribute reads switch to `.dataset`. The script stays inline.

#### From today to the new state

Today every scan re-reports the same 27 findings, so genuinely new ones get buried. After this change the same scan reports zero open CRITICAL and MAJOR findings. The generated `.yaawn/` copy is never edited — fixes land only in the source-of-truth files, and the sync script copies them over from there.

#### How we check it

Re-run the SonarCloud scan through the connected MCP and confirm zero open CRITICAL and MAJOR issues remain, then run the existing test, lint, and build suite unchanged. That pair is the done-ness check for this issue.

#### The shape of the change

```mermaid
flowchart LR
    F["27 open CRITICAL/MAJOR findings"] --> P["One fix per repeated pattern"]
    P --> W["website inline script"]
    P --> R["root sync script"]
    P --> A["agent payload"]
    P --> C["cli"]
    W --> V["SonarCloud rescan + existing suite: zero open CRITICAL/MAJOR"]
    R --> V
    A --> V
    C --> V
```
