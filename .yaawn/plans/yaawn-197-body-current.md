<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want to see how much of the context limit each agent session of a run used, so that I can tune the stage whose context grows toward the limit before context rot makes its agents work less well.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run has finished
  - [ ] **When** the Maintainer reads the run's result
    - [ ] **then** every agent session of the run is listed with its peak context in tokens and as a share of the context limit, e.g. "98K (82% of limit)"
    - [ ] **then** a session at 90% of the context limit or more is marked as near it, and one above it as over it, as in the metrics report's limit check
    - [ ] **then** a session whose peak is only its last turn's context is marked "last turn", and a session that reported no usage reads "not recorded"
    - [ ] **then** summed token figures are labeled "tokens processed" and show input and output, without a cached part
- [ ] **Given** the project settings set a context limit other than 120,000
  - [ ] **When** the Maintainer reads a run's result
    - [ ] **then** each session's share and markers are measured against that limit
- [ ] **Given** the Maintainer opens the metrics report
  - [ ] **When** they read the trend view, the issue picker, the issue details, or the totals and effort share per value class and per work item type
    - [ ] **then** every summed token figure is labeled "tokens processed" and shows no cached part
    - [ ] **then** the bars in the issue details show input and output only
    - [ ] **then** every total keeps its value; only its label changes

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How is the per-session list laid out in the run result: inside the stage and review perspective tables, under each stage, or as its own table? | /yaawn-grill-design | |
| 2 | The project glossary's Stage overview entry still says tokens show only with `--debug`, but that flag is gone. Update the entry. | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | Tunes yaawn's stages against the context limit; Developers get the clearer figures too |
| 2 | Context use | Each session's peak context (one request's whole input, cached tokens included), measured against the context limit | Input summed over requests says nothing about the limit; caching saves cost, not context space |
| 3 | Gap | The run result is the place that lacks context use | The metrics report's limit check already lists sessions at 90% of the limit or more |
| 4 | Run result | Every session listed with its peak context in tokens and % of limit, in every run | Completeness beats length; checked each morning |
| 5 | Markers | Near at 90% of the limit or more, over above it | Same thresholds as the limit check |
| 6 | Missing peak | "last turn" for a stand-in, "not recorded" without usage | No session goes silently missing |
| 7 | Summed figures | Kept everywhere, renamed "tokens processed", input and output without a cached part | They measure effort, not context use |
| 8 | Metrics report | Only the sums are renamed; issue details bars show input and output; totals keep their values | The limit check already shows context use |
| 9 | Value type | Customer | Spotting context rot early keeps runs from producing worse work |
| 10 | Rollout flag | flag: no | Only the figures in run results and the metrics report change; runs behave the same, so there is nothing to switch back to |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
