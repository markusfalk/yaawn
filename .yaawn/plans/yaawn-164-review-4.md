# Review: #164 — chunk 4 of 17

## Verdict

blocking: 3
findings: 3

The changes have gaps in the repair review and in reporting out-of-issue work that should be fixed before merging.

## Findings

### 1. Saved repair diffs can disappear before the repair review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-files.ts:216`
- **What is wrong:** `savedRepairDiffs` discovers only files still present and silently filters out non-regular entries. A later repair session can delete or replace an earlier saved diff in `.yaawn/plans/`, which the repair snapshot excludes; the repair review then receives an incomplete list or no diffs at all, in which case it passes without reviewing that repair. This violates plan step 14 and the OWASP A06/A10 requirement that the test-weakening guard fail closed.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-files.ts`, retain and validate the expected saved diffs for the current stage and fail the review if any is missing, replaced, or modified after it was saved.

### 2. Repair summary hides changes beyond its display limits

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:91`
- **What is wrong:** After ten distinct lines the result replaces all remaining descriptions with a count; the fallback at line 71 also uses a helper that lists only five files. Thus a repair touching six unlisted files, or a run with more than ten out-of-issue repairs, leaves the remaining work unnamed. This violates plan step 15 and design decisions 13 and 14, which require each out-of-issue repair to be named and unnamed changed files to be identified.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, emit enough bounded lines to identify every out-of-issue repair and every otherwise unnamed changed file instead of replacing them with counts.

### 3. Cross-check accepts file names that never appear in the result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:68`
- **What is wrong:** The cross-check searches the raw verdict with `includes` before the result line is sanitized and cut to 200 characters. For example, a long verdict can mention `lib/a.ts` near its end; the check treats that file as named, but the displayed line truncates the name and no fallback is added. A substring such as `lib/a.ts` inside `lib/a.ts.backup` also incorrectly counts as naming the former. This violates plan step 15 and design decision 14's requirement that changed files without a visible name get a fallback line.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, check whole file names against the final sanitized, length-limited text and add fallback lines for names that are not actually visible.
