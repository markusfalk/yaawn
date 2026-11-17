# Yaawn Workflow — AI Speed vs. Business Outcomes: Deep Research on the Harvard/Jellyfish Study and What yaawn Should Do About It

Date: 2026-11-17
Source: Jellyfish blog, "New Research from Harvard & Jellyfish: AI Is Making Developers Faster. So Where's the Business Impact?" — https://jellyfish.co/blog/harvard-jellyfish-ai-is-making-developers-faster/ (2026-01-28), plus the underlying paper Chen & Stratton, "Artificial Intelligence in the Firm: Bottlenecks in Software Production" — https://fion.ac/jellyfish.pdf (job market paper, current 2026-11-14), and corroborating research listed in section 3.
Status: research and assessment only. Nothing has been built yet. The seven recommendations were reviewed with the developer on 2026-11-17 — verdicts in section 6. Next step: `/yaawn-prepare-plan` for the kept items.

## 1. What the research says

The blog summarizes a Harvard Economics study built on Jellyfish platform data. The blog's version covers 100,000 engineers across 500 companies; the full paper analyzes 445M work events (GitHub, Jira, Google Calendar) for 720,542 workers at 655 firms, January 2021 – August 2026.

Headline: **AI coding tools make coding faster and code quality does not suffer — but the gains do not translate into business outcomes.** No significant increase in features shipped, resolved issues, or completed epics; no observable shift toward higher-value work. The "productivity paradox": individual task speed and PR/cycle-time metrics improve while organizational outcomes stay flat.

Key numbers:

| Finding | Number | Source |
| --- | --- | --- |
| Engineers' time spent actually writing code; the rest is planning, review, testing, deployment, coordination | 30–40% coding | Harvard paper (time-use imputation, validated with a 100-engineer survey) |
| Coding productivity gain from AI agents; review productivity slightly down | +73.7% / −7.0% | Harvard paper, model estimates |
| Code output per worker-month from AI agents; commits; PRs | +~30% (~1,500 lines), +20%, +23% | Harvard paper / press coverage |
| Resolved Jira issues / completed epics after AI adoption | no significant change | Harvard paper |
| Review time from submission to approval after AI-agent adoption (wait backlog +59.9%, active review +58.5%); share of changes with ≥1 comment; comments per change | +56.1%; +13.1%; +38.6% | Harvard paper §5 |
| Labor reallocation after adoption: coding labor down, review labor up | −22.7% / +43.4% | Harvard paper, model estimates |
| Workers pulled into code review | +14% | press coverage of the paper |
| Reviews done on code the reviewer is familiar with (vs. 17.2% if random); senior-written code reviewed by seniors | 82.8%; 75.7% | Harvard paper — reviewers are not substitutable, so review capacity is a hard constraint |
| Firms with AI code-review tools adopted, but share of AI-written review comments / PRs with any AI comment (March 2026) | 79.1% adopted; 23.3% of comments AI; 10.8% of PRs | Harvard paper / press — the bottleneck persists despite AI review tools |
| AI-assisted PRs contain more code | +18% | Jellyfish research |
| PR throughput gain from zero→100% AI adoption in centralized/balanced architectures vs. highly distributed ones | ~4x vs. 0.9x (below break-even) | Jellyfish State of AI in Software Engineering 2026 (20M PRs) |
| Return per doubling of "context investment" (CLAUDE.md, rules, prompt libraries) | ~+29% merged PRs/dev/week | Jellyfish State of AI 2026 |
| Long-run simulation at mean demand elasticity: output up, employment down; smaller gains if the review bottleneck persists | +16.1% output, −13.2% employment | Harvard paper §6 |

## 2. Why the disconnect — the blog's five reasons

1. **Coding isn't the bottleneck.** Requirements gathering, design decisions, code review, testing, deployment, and cross-team coordination limit delivery; speeding up only the coding step doesn't move the system.
2. **Efficiency gains get absorbed** — more testing, more thorough reviews, tech debt, more complex work — valuable, but not visible as "more features shipped."
3. **Measurement lags adoption** — too early for higher-level business metrics to move.
4. **The work itself is changing** — AI PRs are bigger and possibly better tested/documented; that doesn't show up as throughput.
5. **Companies play it safe** — AI is pointed at low-risk work (bug backlogs, maintenance) instead of high-priority customer-facing features. Unlocking ROI means pointing AI at the work that matters, with its attendant risk.

The blog's 2026 agenda for engineering leaders: map where work actually gets stuck, track how AI changes the work, remove organizational friction downstream, and **measure metrics that connect engineering activity to business outcomes** instead of only PR throughput and cycle time.

## 3. Corroborating research

- **DORA 2025 (State of AI-assisted Software Development):** AI adoption correlates with higher instability — more change failures, more rework, longer time to resolve incidents. AI exposes downstream bottlenecks in testing, review, and QA that aren't equipped for the accelerated pace.
- **Jellyfish State of Engineering Management 2026:** 64% of teams report ≥25% velocity gains; 75% say AI frees time for higher-value work; code review as an AI use case jumped from 20% (2025) to 49% (2026).
- **Stack Overflow Developer Survey 2026:** 96% of engineers don't fully trust AI-generated code, yet only 48% verify it before deployment — a trust/verification gap that lands on reviewers.
- **GitHub Copilot code review (via press):** 60M reviews processed by March 2026, 71% actionable-feedback rate; context-aware summarization is the key feature for cutting review time.
- Caveat: Jellyfish is a vendor selling measurement tooling, so the blog's remedy is partly their product. The underlying paper is large-scale and its direction is independently corroborated by DORA and Stack Overflow, so the thesis is solid even if exact magnitudes will shift.

## 4. What yaawn already does that aligns with the research

Pipeline for reference: `/yaawn-prepare-plan` (write + grill the work item) → `/yaawn-create-plan` (grill the design) → `/yaawn-save-plan` (GitHub issue) → `/yaawn-implement-plan` (overnight lanes: implement → summarize → review → fix → verify, recorded verification commands with a git-tree fingerprint) → `/yaawn-verify-executed-plan` (morning-after verification + PR) → `/yaawn-extract-learnings`.

- **Attacks the real bottleneck, not the coding step.** The concept grills (`/yaawn-grill-story` and friends) stress-test requirements, persona, acceptance criteria, INVEST, and value classification before any code exists; `/yaawn-grill-design` grills the implementation. This is the upstream work (requirements, design decisions) the paper identifies as the actual constraint — most "point an agent at a ticket" workflows skip it.
- **Has a value taxonomy** — commercial / efficiency / market / customer / future value (`.yaawn/yaawn-glossary.md`, from `yaawn-write-user-story`). This is exactly the lever the blog calls out for pointing AI at high-value work instead of bug backlogs.
- **Keeps slices small** — `/yaawn-split-story` (SPIDER, vertical slices, independently deployable), countering the bigger-AI-PR trend that drives +38.6% review comments.
- **Reviews and fixes inside the run** — review sessions and blocking/non-blocking fix sessions run overnight before anything reaches a human; verification commands run with a recorded pass/fail and fingerprint (`.yaawn/plans/yaawn-<target>-verify-overnight.json`), and `/yaawn-verify-executed-plan` reuses a passing record when the fingerprint still matches. That is evidence-based verification, aimed at the 96%-distrust / 48%-verify gap.
- **Invests in agent context** — the installer wires `.yaawn/instructions`, skills, and output styles into Copilot/Claude/Codex/Vibe configs. That is the "context investment" Jellyfish finds returns ~29% more merged PRs per doubling; `yaawn-extract-learnings` keeps the glossary current.
- **Self-measures cost** — `.yaawn/metrics/runs/yaawn-<issue>.jsonl` records per-step and per-session token usage, durations, and peak context; `yaawn metrics` reports per issue (`.yaawn/metrics/README.md`).

## 5. The gaps, mapped to the research

1. **Metrics are input/cost-side only.** The run log has `timestamp, issue, step, state, agent, debug, prototype, worktree, branch, durationMs, sessions[]` — token spend and wall-clock, i.e. "speed of the engine." Nothing connects a run to an outcome: no issue type or value class (only a `prototype` boolean), no PR diff size, no review-round count, no verification result, no prepare→verify cycle time. The blog's #1 recommendation — measure what connects activity to business outcomes — is unimplemented.
2. **No reviewer-facing artifact for the human bottleneck.** The paper's hardest number is review time +56.1% with senior-reviewer bandwidth collapse (82.8% of reviews go to familiar reviewers; senior code to seniors). yaawn produces plan/decisions/human-readable/summary docs, but nothing packaged as a PR review brief: what changed, why, risk areas, where to scrutinize, verification evidence.
3. **No PR-size gate.** Splitting is offered at prepare time, but nothing stops an implement lane from producing a large diff, and larger PRs draw more comments (+38.6%) and longer active review (+58.5%).
4. **No AI reviewer on the outgoing PR.** Self-review happens in-session; industry-wide only 10.8% of PRs get any AI review comment despite 79% tool adoption. yaawn could close that gap by default.
5. **Backlog value mix is invisible.** The taxonomy exists per story, but nothing aggregates what share of AI capacity goes to commercial/customer value vs. future-value tech debt — the "playing it safe" failure mode.
6. **No stability guardrail in CI.** DORA 2025: AI adoption correlates with change failures and rework. yaawn records verification overnight, but the commands don't run in CI on the PR, so faster coding can erode stability unnoticed.

## 6. Recommendations (prioritized)

1. **Outcome-linked metrics.** Extend the run-log line with issue type + value classification (from labels at save/verify time), PR diff stats (files/additions/deletions), review-round count, verification result, and per-step cycle time. Extend `yaawn metrics` with ROI views: token cost per resolved issue, time-to-verified-change by value type, review rounds per issue, backlog share by value class.
2. **Per-issue PR review brief**, generated at implement end from the existing human-readable plan, decisions, and verify record — aimed at the bandwidth-constrained senior reviewer.
3. **Hard PR-size gate** in prepare/split assessment (one concept per issue, diff-size guidance in the grill) so AI volume doesn't become review volume.
4. **AI code review on the outgoing PR** as a first pass (Copilot code review / CodeRabbit-style), with the recorded human verification kept as the trust anchor.
5. **Backlog value-mix view** (by value class and type) so teams can see whether AI capacity is going to customer-facing value or being absorbed by maintenance.
6. **Keep context investment systematic and measurable** — instructions/skills are already installed per agent; make sure the project glossary, ADRs, and an architecture/context note are linked where agents read them (context investment compounds ~29%/doubling; distributed repos drop to 0.9x). Extend `yaawn-extract-learnings` to maintain a repo context map.
7. **Run the recorded verification commands in CI on each issue PR** (the commands and fingerprint already exist) so speed doesn't erode change-failure rate.

### Verdicts from the review on 2026-11-17

| # | Recommendation | Verdict | Shape |
| --- | --- | --- | --- |
| 1 | Outcome-linked metrics | **Kept** — strongest contender for a future story; to be grilled later | Extend the run-log line (type/value from labels, PR diff stats, review rounds, verify result, cycle time) and add ROI views to `yaawn metrics`: cost per resolved issue, time-to-verified-change by value type, backlog share by value class. Open questions deferred to the grill: outcome unit (issue closed vs. PR merged) and making value type a structured label |
| 2 | PR review brief | **Kept** | Brief file `.yaawn/plans/yaawn-<n>-pr-brief.md` written at the end of the implement run; `pr create --body` in verify composes the PR body from it, falling back to `Closes #<n>` when missing. Today the PR body is only `Closes #<n>` (`pull-request.ts`) and `.yaawn/plans/` is gitignored, so reviewers never see the plan artifacts |
| 3 | PR-size hard gate | **Dropped** | A prepare-time cap can't work (diff size unknowable before implementation); the review stage already chunks the diff by size (`review-diff.ts`). No review-stage threshold either |
| 4 | AI reviewer bot on the PR | **Dropped** | The implement run already self-reviews (review sessions, blocking/non-blocking fix sessions, verify-fix). A PR-level bot would re-review what was already reviewed in-session; enabling one is a repo/org setting outside yaawn's blast radius |
| 5 | Backlog value-mix view | **Kept** | Add a `Yaawn: Value/<Type>` label at save time (created if missing, like `Yaawn: Ready To Implement`); value type is currently validated in the grill but not persisted (the story template has no value field). Then aggregate by value class in the metrics report |
| 6 | Repo context map / context investment | **Kept** | Anchored to the website's own future topic: "Support Context.md files and scoping" (`index.html`, known issues). Research backs it: context investment returns ~29% more merged PRs per doubling; missing context is why distributed codebases drop to 0.9x. Plus link glossary/ADRs from the agent-facing entry point |
| 7 | CI running verification commands on PRs | **Dropped** | Defense-in-depth only: the overnight verify record is fingerprinted and verify re-runs live on mismatch, so the disciplined flow is already covered. CI would matter only for post-verify pushes, merges skipping verify, or branch protection — at most a docs pointer with a copy-paste Actions snippet, not a feature |

## 7. Bottom line

Faster coding alone doesn't move business outcomes; the wins come from fixing the upstream (requirements, design), the downstream (review, verification, stability), and measuring outcomes rather than activity. yaawn is already strong on the upstream (grills) and on in-run review/verify. The highest-leverage additions are outcome-linked metrics (cost per resolved issue, value mix, review burden), a reviewer-facing PR brief, PR size caps, an AI review pass on PRs, and CI-enforced verification.
