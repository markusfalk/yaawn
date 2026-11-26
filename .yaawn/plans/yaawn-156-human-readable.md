#### What changes

Today an issue keeps "Yaawn: To Be Refined" until `/yaawn-document` swaps it for "Yaawn: Ready To Implement" — and only when no question is open. After this change, every issue carries exactly one **state label**: a label that names the pipeline step the issue waits for next. Each step moves the label forward when it finishes. When work goes backwards, the label moves back with it. Type, value, and implementation-group labels stay as they are.

```mermaid
stateDiagram-v2
    state "Yaawn: To Be Refined" as Refined
    state "Yaawn: To Be Designed" as Designed
    state "Yaawn: To Be Documented" as Documented
    state "Yaawn: To Be Implemented" as Implemented
    state "Yaawn: To Be Verified" as Verified
    state "Yaawn: To Be Extracted" as Extracted
    [*] --> Refined: issue created
    Refined --> Refined: refine (spike)
    Refined --> Designed: refine
    Designed --> Documented: design
    Documented --> Implemented: document
    Implemented --> Verified: implement
    Implemented --> Extracted: implement (prototype)
    Verified --> Implemented: verify failed or blocked
    Verified --> [*]: verify finish
    Extracted --> [*]: extract-learnings
```

#### How the pieces fit together

One shared label module, `yaawn-labels.ts`, owns every state label and one transition table. The table takes the step that just finished and the issue's type, and returns the next label. Steps that a script runs import the module directly. Steps that the model runs from a SKILL.md call a small command-line tool, `state-label.ts`, with the name of the finished step (or `back <step>` to move backwards). The tool accepts only a digits-only issue number and a step name from a fixed list.

```mermaid
flowchart LR
    subgraph Scripts["Script-driven steps"]
        D["document save"]
        I["implement lane runner"]
        V["verify summary and finish"]
    end
    subgraph Skills["Model-driven steps"]
        R["refine"]
        G["design"]
        E["extract-learnings"]
        C["implement claim, verify gate"]
    end
    CLI["state-label.ts"]
    LIB["yaawn-labels.ts: state labels + transition table"]
    GH[("GitHub issue labels")]
    Scripts --> LIB
    Skills --> CLI --> LIB
    LIB --> GH
```

#### Moving a label safely

A step moves the label as its last action, and only after its save succeeded — a failed or stopped step moves nothing. The new label is added first, then every other state label is removed, so an issue never ends up with none. Running the move twice changes nothing. GitHub cannot save the body and the labels in one transaction, so if the label call fails, the step prints one warning with the exact command to rerun and still counts as done.

#### Readiness and claiming work

`/yaawn-document` now always sets "To Be Implemented", even with open questions; `/yaawn-implement` answers them. `--ready` picks issues labelled "To Be Implemented" and assigned to you. An unassigned one still stops the run, now with a hint to run `/yaawn-implement <issue>`. No code knows the old "Ready To Implement" label any more, and there is no fallback for it.

#### Docs and migration

The glossary, the issue-writing guide, the website's labels table, and every affected SKILL.md switch to the new names; `npm run sync:self` copies the changes into `.yaawn/`. Right after the merge, the developer runs a short list of `gh` commands once: "Ready To Implement" issues move to "To Be Implemented", typed issues with no state label and no open pull request get "To Be Refined", and the old label is deleted. Running them before the merge would let the old `/yaawn-document` add the old label again.

#### Verification

Unit tests cover the transition table, the add-before-remove rule, the command-line tool's input checks and its warning path, the document save, the implement lane runner, and verify. The moves the model makes (refine, design, extract-learnings, a refined spike) and the migration are listed as manual checks.
