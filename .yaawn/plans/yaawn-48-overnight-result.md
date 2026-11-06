--- summary

#48 done
# Summary: #48 — Remove sub-issue support from the yaawn workflow

Think of the yaawn workflow as an instruction manual. It still had a chapter about a feature nobody uses anymore: sub-issues (smaller issues hanging under a parent issue). This run tore that chapter out everywhere it appeared.

## What changed

- **The code.** `resolveTargets` is the helper that decides which issue a run works on. It used to swap an issue for its sub-issues. Now it always returns the issue itself. Two smaller helpers went with it: one put ready issues into their parent's lane, and one refused to finish an issue that still had sub-issues. Now every ready issue gets its own lane.
  - `.agents/skills/yaawn-implement-plan/scripts/targets.ts`
  - `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
  - `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- **The skill docs.** Four skills and the shared glossary no longer mention sub-issues. Sentences were rewritten so they still read well, not just cut. The `**Depends on:**` note between sibling issues stays, because that is not a sub-issue feature.
- **The website.** Two lines in `index.html` now describe what really happens. One says each issue is verified on its own. The other says split stories become standalone issues, linked with `**Depends on:**`. `styles.css` needed no change.
- **The mirror.** Every edit was copied into `packages/agent-skills/agents/`, the copy that ships in the npm package. A `diff -r` check shows both copies match.

## How it was checked

- A search for "sub-issue" finds nothing in `.agents/`, `packages/agent-skills/agents/`, `index.html`, or `styles.css`.
- A dry-run file listing of the npm package (96 files) also finds nothing.
- No tests, builds, or lint were run. That is the morning's job.

## Manual checks for you

- Manual UI test (Definition of Done): open `index.html` in a browser and re-read the two rewritten lines ("Verifies each issue on its own." and the split-story card).
- Smoke-test the real tarball: run `npm pack` in `packages/agent-skills`, unpack it, and search for `sub-issue`. Only a dry-run file listing was checked overnight.
- Run the project verification commands (typecheck, lint, tests) with `/yaawn-verify-executed-plan`.
- Decide whether the `reset-group-labels` command in `overnight.ts` should stay. No doc mentions it anymore, but `removeGroupLabels` is still used by `finish()`. It was left unchanged.
- Confirm one side effect: with one target per run, every `**Depends on:**` issue is now treated as an external dependency in `targets.ts`.

## Not done yet

`@yaawn/agent-skills` has not been published with the cleaned files yet. Consumers get the clean copy after you publish and they run `npx @yaawn/agent-skills` again.
### Review

# Review: #48

## Verdict

blocking: 0

The working-tree changes align with the implementation plan for removing sub-issue support and remain consistent across `.agents/` and `packages/agent-skills/agents/`. I reviewed all tracked changes and found no blocking or non-blocking findings.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-48-remove-sub-issue-support-from-the-yaawn

branch: yaawn/48
