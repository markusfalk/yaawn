### Open Questions

| #   | Questions                                                                                                                            | Owner      | Answer |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------ |
| 1   | Has a new version of `@yaawn/agent-skills` been published with the cleaned payload (AC 5 only holds for consumers once it is)?       | @markusfalk | No — not yet. Publishing a new version happens after this change is implemented and verified; consumers then get the clean payload on their next `npx @yaawn/agent-skills`. |

### Design Decisions

| #   | Decision         | Choice                                                       | Rationale                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                      | No feature-flag mechanism exists in yaawn itself (no flag keys or config toggles); this is a tooling/docs sweep, so rollback is a revert                            |
| 2   | Domain access    | Per-area owners (see LLM Plan step headers)                  | Each `yaawn-*` skill owns its SKILL.md + scripts/ + assets/; shared docs own the glossary; the website owns `index.html`/`styles.css`; mirrors follow `.agents/`    |
| 3   | Code change shape | Minimal removal at the `resolveTargets` seam                 | Smallest diff that removes the feature; "target"/"lane" wording in single-issue paths stays                                                                         |
| 4   | Scope            | Repo-root session transcript left untouched; `**Depends on:**` sibling mechanism stays | Neither is sub-issue support; the acceptance criteria cover skills, shared docs, the website, and the installed package only                                      |
| 5   | Website wording  | Rewrite `index.html:405` and `index.html:557`                | The website must describe per-issue verification and standalone slices with `**Depends on:**` — what the workflow actually does                                     |
| 6   | Migration        | None                                                         | The installer's removeFirst deletes `yaawn-*` payload entries and re-copies them on the consumer's next `npx @yaawn/agent-skills`; existing sub-issues become ordinary standalone issues |
| 7   | Verification     | Grep sweep + project verification commands + package smoke test + manual website read | Proves each acceptance criterion at the right level                                                                                                                |

### Files to Change

- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `.agents/skills/yaawn-implement-plan/scripts/targets.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-save-plan/SKILL.md`
- `.agents/skills/yaawn-split-story/SKILL.md`
- `.agents/yaawn-glossary.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/targets.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/agent-skills/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-split-story/SKILL.md`
- `packages/agent-skills/agents/yaawn-glossary.md`
- `index.html`
- `styles.css`

### LLM Plan

1. **[yaawn-implement-plan]** Remove sub-issue target resolution — `.agents/skills/yaawn-implement-plan/scripts/targets.ts`: `resolveTargets` always returns `[fetchIssue(parent)]`; delete `fetchImplementableSubIssues` (targets.ts:138-151, with the now-unused `spikeLabel` constant at targets.ts:23) and `isSingleIssue` (targets.ts:163-165).
2. **[yaawn-implement-plan]** Remove the parent-lane mapping — `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`: delete `parentIssue` (parallel.ts:177-189) and `isNotFound` (parallel.ts:172-175, used only by `parentIssue`); `readyLaneIssues` (parallel.ts:191-196) keeps every ready issue as its own lane; simplify `titledLane` (parallel.ts:202-207) to use `lane.targets[0].title`; drop the `isSingleIssue` import. `toIssueNumber` stays (used at parallel.ts:168 and :315).
3. **[yaawn-verify-executed-plan]** Remove sub-issue mode — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`: drop `isSingleIssue` from the cross-skill import of `../../yaawn-implement-plan/scripts/targets.js`; drop the `mode:` line in `printTargets` (overnight.ts:117-125), keeping the targets list; simplify preflight (overnight.ts:167-168) to `worktreeCheckPasses(targets[0])`; delete the `finish()` refusal (overnight.ts:339-343).
4. **[yaawn-implement-plan]** Remove sub-issue prose — `.agents/skills/yaawn-implement-plan/SKILL.md` (frontmatter description :3, lanes bullet :26, targets/single/sub-issue mode :34-37 including the duplicated sentence at :37, serial sub-issue ordering :46, ready-label/close :94, "Depends on in the sub-issue body" :145, "list targets only when it has sub-issues" :170, done-lanes verify-and-close :182) and `.agents/skills/yaawn-implement-plan/assets/review-prompt.md:28`.
5. **[yaawn-verify-executed-plan]** Remove sub-issue prose — `.agents/skills/yaawn-verify-executed-plan/SKILL.md` (frontmatter :3, mode bullets :17-18, "Sub-issue mode skips this check" :36, and the step-7 section "Sub-issue mode: offer to close the sub-issues" :163-180).
6. **[yaawn-save-plan]** Remove sub-issue prose — `.agents/skills/yaawn-save-plan/SKILL.md:53` ("For a sub-issue, pass its parent issue…").
7. **[yaawn-split-story]** Remove sub-issue prose — `.agents/skills/yaawn-split-story/SKILL.md:179` ("plan or sub-issues").
8. **[Shared docs]** Remove the sub-issue mentions, keep the rows — `.agents/yaawn-glossary.md` ("Reconsider before replacing" :137, "Verification commands" :142).
9. **[Website]** Rewrite the two sub-issue lines — `index.html:405` ("Verifies a split issue once, for all its sub-issues." becomes per-issue verification wording) and `index.html:557` ("created as sub-issues once you approve" becomes standalone slice issues with a `**Depends on:**` note). Check `styles.css`; it is expected to need no change.
10. **[Package mirrors]** Mirror every edit — apply the identical changes under `packages/agent-skills/agents/` at the same relative paths; verify with `diff -r .agents/skills packages/agent-skills/agents/skills` and `diff .agents/yaawn-glossary.md packages/agent-skills/agents/yaawn-glossary.md`.
11. **[Verification]** Prove the acceptance criteria — run a grep sweep with zero sub-issue matches across `.agents/`, `packages/agent-skills/agents/`, `index.html`, and `styles.css`; smoke-test the published artifact (`npm pack` in `packages/agent-skills` and grep the tarball contents, or install into a temp dir and grep the installed copy); manually re-read the changed website lines.
