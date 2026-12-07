# Progress: #200 — Overnight run fails the review stage with "the review wrote no valid report" when the change touches folders with parentheses in their name

## Steps

- [x] Step 1 — `safePathPattern` widened to `/^[A-Za-z0-9._@+/()[\]-]+$/`; new `changedFiles` test with committed `app/(shell)/page.tsx` (base = earlier commit) + untracked `app/[locale]/page.tsx` passes
  - the worktree had no `node_modules`: ran `npm ci` (gitignored) so vitest can run
  - also updated the set named in `assertSafePaths`' error text to `[A-Za-z0-9._@+/()[]-]` so it stays truthful; step 2 still owns turning it into `UnlistableFilesError` and the `isSafePath` comment
  - security (A05): names stay allowlisted, git runs via execFileSync arrays (no shell); prompt quoting `':(literal)<file>'` lands in step 3
  - red confirmed: review-diff.test.ts#lists files in Next.js route folders with parentheses and brackets failed with "2 changed file name(s) outside the safe character set [A-Za-z0-9._@+/-] cannot be listed for review"
- [x] Step 2 — exported `UnlistableFilesError` (`files: readonly string[]`, same message) thrown by `assertSafePaths`; `isSafePath` accept/reject cases and the wider-set safety comment added
  - tests use a `thrownBy` helper to read the error's `files` field, plus a `toThrow(UnlistableFilesError)` case
  - security (A05/A10): rejected names (space, `$`, backtick, newline, `<x>`, leading `-`, `..`) still fail closed; the error keeps the raw names for the blocker, which step 5 renders through `filesField`
  - red confirmed: review-diff.test.ts#names an untracked file outside the reviewable set in the error failed with a plain Error that has no `files` field
- [x] Step 3 — both review prompts now phrase the reviewer's command as `git diff <review-base> -- ':(literal)<file>'`; `session-specs.ts` comments name the wider set; `prompts.test.ts` checks both filled prompts carry the quoted form
  - updated the existing `diffs each review chunk file against the review base` assertion to the quoted form; new `it.each` fills both prompts with `app/(shell)/…` and `app/[locale]/…` parts and a real base sha
  - security (A05): single quotes stop shell parsing/globbing of `( ) [ ]`, `:(literal)` stops git pathspec magic; no reviewable character is a quote, so a name cannot close the quoting
  - red confirmed: prompts.test.ts#quotes the file as a literal pathspec in the reviewer's git diff of the filled review-prompt.md / review-whole-prompt.md failed with the filled prompt carrying the unquoted `git diff <base> -- <file>`
- [x] Step 4 — `unlistable-files` ({files}) and `review-listing-failed` ({message}) appended to `FAILURE_CAUSES`, `UnblockParams` and `unblockTemplates` with the planned wording and `relaunchLane`; `failure-causes.test.ts` covers list order, sample calls, exact texts and `isFailureCause`
  - appended at the end of `FAILURE_CAUSES` (after `agent-not-ready`); the list-order test now says "thirteen"
  - `cli/src/metrics/failure-causes.test.ts` (keeps the CLI mirror in line) fails until step 7 adds both ids to the CLI's `FAILURE_CAUSES` — expected, do not "fix" it in steps 5–6
  - security (A05): templates embed params as they are; callers (step 5) must pass files through `filesField` and the message through `field()`
  - red confirmed: failure-causes.test.ts#names the files and asks to rename them / #names the error message and asks to fix the cause failed with "unblockTemplates[call.cause] is not a function" (no template for the new ids)
- [x] Step 5 — Blocker kinds `unlistable-files` ({files}) and `review-listing-failed` ({message}) added to `unblock.ts` and mapped in `blockerCall` (files via `filesField`, message via `field()`); `unblock.test.ts` covers exact lines, 5-name limit + "and N more files", plain-line names, 150-char cut, `unblockLineNote` join and `blockerCause` ids
  - security (A03/A05): names and message are sanitized by `plainText` before the template — brackets, angle brackets, backticks, `*`, `|` and control chars are stripped from the display only (`app/[locale]/x` shows as `app/locale/x`); full names remain in `git status`
  - `tsc --noEmit -p .` is clean: no other exhaustive switch over `Blocker` needed a new case
  - red confirmed: unblock.test.ts#names the changed files the review cannot list (and the other 8 new cases) failed with "Cannot read properties of undefined (reading 'cause')" — `blockerCall` maps no case for the new kinds
- [x] Step 6 — review stage records `unlistable-files` / `review-listing-failed` blockers via `listedChange` (review-stage.ts) at the start, on resume and in every perspective turn; `stopNotes.unlistableFiles` / `changeNotListed` picked by `LaneReviewSteps.reviewStopNote()` from `handle.blockers`; `sessions.ts` comment corrected; 8 cases in target-run.test.ts#a change the review cannot list
  - deviation from "record in the catch blocks": the blocker is recorded in a `listedChange(base, issue, handle)` wrapper around `base.change()` only, then rethrown to the existing catch — so a report-parse or session error in `reviewPerspective`'s catch never gets mislabeled as "could not list the change" and keeps `stage-failed`/`noReviewReport`
  - `startReview(target, tail, handle, base)` and `resumeReview(target, tail, handle, base)` — resume also needed `target` for the issue number
  - test boundary: `vi.mock('node:child_process')` got an `execFileSync` wrapper driven by `boundary.listingFailure(n)` that counts `git diff … --name-only` calls (the listing); the later-turn cases fail from the 3rd listing (start + correctness turn list fine, security turn fails). Later-turn unlistable case gets `my file.txt` from the correctness fix session (review sessions are read-only)
  - security (A10/A05): listing failures fail closed (no reviewer session on a partial change); `lostChange` and review-base errors also land as `review-listing-failed`; message/files reach the To-unblock line only through `field()`/`filesField` (step 5)
  - red confirmed: target-run.test.ts#a change the review cannot list (8 cases: row note and {cause id, To-unblock line} for unlistable files and a failed listing, at the review's start and in a later perspective turn) failed with the row reading "stopped: the review wrote no valid report" and cause `unknown` / "the review stage failed" instead of the new notes and causes
- [x] Step 7 — CLI mirror gains `unlistable-files` / `review-listing-failed` (`side: 'inside'`, `agentTied: false`) with message keys `metricsCauseUnlistableFiles` / `metricsCauseReviewListingFailed` in `messages.ts` and `wizard.json` ("changed file names the review cannot list" / "review could not list the change"); `cli/src/metrics/failure-causes.test.ts` passes (contract + new `it.each`)
  - the `cli/src/metrics/failure-causes.test.ts` contract failure noted in step 4 is now fixed
  - `failure-causes.ts`, its test and `wizard.json` were already not Prettier-clean at HEAD (lines over 80); kept the files' existing style, did not reformat
  - security: static message texts only, no input reaches them; the plan file has no acceptance criteria, so the AC section stays `n/a`
  - red confirmed: cli/src/metrics/failure-causes.test.ts#counts the review listing cause unlistable-files / review-listing-failed as inside the run and tied to no agent failed with "expected false to be true" (the CLI mirror has no entry for either id); the existing contract test failed too (lists differ)
- [x] Fix 1 — Listing errors expose internal details in the issue result — `review-listing-failed` blocker now carries a fixed text (`listingFailureMessage`: lost change via new `LostChangeError`, else "git could not list the changed files"), never the raw error; target-run.test.ts mock error carries a local path and expects the generic line, plus a lost-change case (A10: secure default, raw error still rethrown to the existing catch) [security c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — not applicable: no UI changed (the change touches the overnight run's review listing, its prompts, blockers and the metrics CLI only); confirm.
