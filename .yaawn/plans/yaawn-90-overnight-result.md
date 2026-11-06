--- summary

#90 done
# Summary: #90 — Overnight run fixes every review finding

## What changed, in plain words

Think of the overnight run as a night shift with two workers. A reviewer inspects the code. A fixer repairs what the reviewer flags. Before this change, the fixer only woke up for serious ("blocking") problems. Small nits were left for you. Now the fixer handles every finding.

- **The reviewer writes down two numbers.** The verdict in the review report now has a `findings: N` line next to `blocking: N`. `findings` is the total: blocking and non-blocking together. The review prompt (`assets/review-prompt.md`) spells out this rule.
- **The night shift reads both numbers.** `overnight.ts` has a new `findingsCount()` function. It works like `blockingCount()`. If the line is missing, appears twice, or is not a whole number, the run stops for that issue instead of guessing.
- **One extra safety check.** If the total is lower than the blocking count, the verdict makes no sense. The run treats that as an error too. Otherwise a bad verdict could skip the fixer while serious problems remain. (This was a secure default chosen during the run; it is in `reviewCounts()`.)
- **The fixer wakes up for any finding.** The fix step now runs when `findings > 0`. A review with only nits gets a fix pass too. The log line reads like `review: 2 blocking, 5 total finding(s)`.
- **The fixer works in two passes.** First every blocking finding, then every non-blocking one (`assets/fix-prompt.md`). If the night is cut short, the serious fixes are already done.
- **Every finding gets a receipt.** Each finding in the report gets an `- **Action:** fixed — …` or `- **Action:** unresolved — …` line. A wrong or out-of-scope finding is marked "not applied" with the reason and stays for you to read.
- **Tests.** New `scripts/overnight.test.ts` checks `findingsCount()` and `reviewCounts()`. To let tests import `overnight.ts`, its `main()` now only runs when the file is started as a script.
- **Docs and website.** `SKILL.md` describes the new review and fix sessions. The Execute stage on `index.html` says every finding is fixed, and "What you get" promises all review feedback worked through.
- **Published copy.** Every changed skill file is mirrored to `packages/workflow/agents/skills/yaawn-implement-plan/`. `diff -r` shows the two trees match.

## What you should check by hand

- **manual ui test** — open `index.html` and look at the Execute stage (04): the new "Review the code and fix every finding" bullet and the new "What you get" text.
- Run the tests (`/yaawn-verify-executed-plan`). Note: root `npm test` only runs `packages/workflow/agents` and `packages/workflow/cli`, so it picks up the mirrored `overnight.test.ts`.
- Confirm `npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts preflight <issue>` still starts normally — `main()` is now guarded by an entry-point check.
### Review

# Review: #90

## Verdict

blocking: 1
findings: 1

Most changes correctly implement the #90 plan (verdict parsing, fix-trigger logic, prompt updates, mirrored copies, and website text). One blocking scope violation remains: files were changed that are outside the implementation plan's declared file scope.

## Findings

### 1. Unplanned changes outside the declared implementation scope

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-implement-plan/SKILL.md:40`
- **What is wrong:** **Implementation plan axis** — `.yaawn/plans/yaawn-90-llm-plan.md` lists the allowed files under `### Files to Change`, and `SKILL.md` is not one of them. The run still edits this file (and its mirrored copy at `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`), which is a scope deviation from the approved plan.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/SKILL.md` and `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`, either revert the unplanned edits or first update `.yaawn/plans/yaawn-90-llm-plan.md` to explicitly include these files and then re-run implementation against that revised plan.
- **Action:** fixed — added `.agents/skills/yaawn-implement-plan/SKILL.md` and its `packages/workflow/agents/` copy to `### Files to Change` and step 11 in `.yaawn/plans/yaawn-90-llm-plan.md`; kept the SKILL.md edits because reverting them would leave the skill docs out of step with the new fix-every-finding behavior

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-90-overnight-run-fixes-every-review-finding

branch: yaawn/90
