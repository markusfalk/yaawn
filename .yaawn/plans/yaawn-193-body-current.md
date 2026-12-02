## Goal

Bring the yaawn project's SonarCloud report to zero open CRITICAL and MAJOR findings (27 today) by restructuring the flagged source code, with no change to user-visible behavior.

**Why now:** Every SonarCloud scan re-reports the same 27 findings, so genuinely new critical/major findings get buried in the noise; the maintainer pays the triage cost on every scan.

**Done means:** SonarCloud (checked via the connected MCP) reports zero open CRITICAL and MAJOR issues for the project; the existing test/lint/build suite passes unchanged; the existing tests define behavior — any user-facing output change is out of scope and moves to a bug report.

**Value type:** Future — pays down quality debt so every scan stays a trustworthy signal and future changes land safely.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Does fixing the loop whose stop condition does not match its incrementer change runtime behavior (verify against the existing tests)? | /yaawn-grill-design |        |
| 2   | One shared locale-compare comparator helper for all sort call sites, or a comparator per call site? | /yaawn-grill-design |        |
| 3   | How to cut cognitive complexity in the five flagged functions — extract helpers or early returns? | /yaawn-grill-design |        |
| 4   | How to restructure the website's inline script (extract to an external file vs fix inline)? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Scope | All 27 open CRITICAL+MAJOR findings, one sprint, one issue | 9 sort findings share one fix pattern; the complexity findings are related refactors |
| 2   | Goal | Clean quality report at critical/major | The maintainer benefits: less triage noise, safer changes to the workflow code |
| 3   | Why now | Scan noise buries new findings | Every scan re-reports the same findings; the maintainer pays the cost |
| 4   | Done means | Zero open CRITICAL/MAJOR on SonarCloud + green suite + tests define behavior | Verifiable on the SonarCloud project page and CI without reading any code |
| 5   | Value type | Future | Pays down quality debt so every scan stays a trustworthy signal and future changes land safely |
| 6   | Loop finding | Investigate within this refactor | Re-route to a bug report if the fix changes behavior |
| 7   | Fix vs triage | Fix all findings in code | No SonarCloud accepts, false positives, or exclusions |
| 8   | Copy rule | Source-of-truth payload only; never the generated copy | Accepted ADR yaawn-0001; the generated copy is never linted or edited |
| 9   | Rollout flag | flag: no | Pure refactor; existing tests pin behavior; nothing to roll back |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
