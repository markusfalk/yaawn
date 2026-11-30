# Review: #185 — Security & privacy, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Safe to ship from a security view. The step, fix, and finding marker parsers treat lane output as untrusted: bounded fields, linear regexes, the issue checked by rebuilding the line, and Unicode C/Z characters (ESC, C1, bidi, zero-width, line separators, lone surrogates) folded out before anything is printed. The failure note and verify command text are folded and capped the same way.

## Findings

No findings.

## Digest

- `stages.ts` adds the lane→launcher marker grammar: `stepMarker`/`parseStepMarker` (implement, summarize, verify), `fixMarker`/`parseFixMarker`, `findingMarker`/`parseFindingMarker`, and the display helpers `stepBullet`, `fixLine`, `findingBullet`, `withAgentTag`, and `failedLine`.
- Emitters fold every run of `\p{C}`/`\p{Z}` into one space, trim the text, and cap it (step 240, finding 400, failure note 240 per field). Parsers accept only digit fields of 1–9 digits, a known step stage, step/finding >= 1, and blocking <= findings. The parsed line must equal the line the emitter rebuilds for the lane's own issue.
- `failedLine` prints `#<n> failed — <cause> — to unblock: <hint>`, or the bare line when a field folds to nothing.
- `target-run.ts` announces the summarize step, emits the fix marker before the fix stage marker, and sends one finding marker per finding in the turn, read through `turnFindingNotes`. A report that cannot be read leaves out the bullets: the error is swallowed and only affects what is displayed.
- `verify-stage.ts` announces each verify command as a step, with its timeout taken from the handle. The commands already appeared in the verify summary and in the tail.
- `unblock.ts` exports `unblockLead` so that part 1 can find the run's own To-unblock line.
- Expects from part 1: `sessions.ts` announce functions print only through these emitters, and `parallel.ts` prints only text these parsers returned. Part 1 must also supply the agent tag and take the failure note from the run-authored To-unblock line, which earlier finding #1 covers.
