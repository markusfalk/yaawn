---
name: publish
description: "Cut a new release of the yaawn project in this repo only (no sync to other copies or registries): sync the explanatory sections of index.html with the payload the release ships, prune roadmap items the release ships, summarize the git log since the last workflow-v* tag into a new changelog entry at the top of the changelog and collapse every older entry, commit index.html with a conventional commit and push it to main, then dispatch the 'Publish @yaawn/workflow' GitHub workflow (publish-workflow.yml) with the matching version bump. Use when: cutting or publishing a new yaawn release, updating the website to the current state of the project, removing shipped items from the roadmap, adding a release changelog entry to the website, starting the release workflow for @yaawn/workflow."
argument-hint: "[patch|minor|major]"
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Publish

Cut a new release of the yaawn project from this repository only. Do not sync skills, docs, or anything else to other copies, registries, or websites — the only website changes are the two `index.html` edits in steps 2 and 3, committed together in step 4.

Run all commands from the repository root.

## 0. Pre-flight

- [ ] Fetch the remote and verify local `main` is current — `git fetch origin main`, then compare `git rev-parse HEAD` with `git rev-parse origin/main` (when they differ, `git rev-list --left-right --count HEAD...origin/main` tells ahead vs behind). If local `main` is behind `origin/main` and the working tree is clean, run `git pull --ff-only origin main` right here, before step 1, so the `tag..HEAD` log in step 1 covers everything on `origin/main`. If the working tree is dirty, or local `main` has unpushed commits or has diverged from `origin/main`, stop and report — never start a release from a stale or dirty `main`. (Step 5 re-checks `HEAD == origin/main` before dispatching.)
- [ ] On `main` with a clean working tree
- [ ] `gh` is authenticated (`gh auth status`)
- [ ] Version bump known — ask if not given: `patch` (default), `minor`, or `major`. The same bump must be passed to the release workflow in step 5, so the changelog entry and the release tag stay in sync.

## 1. Collect changes since the last release

- Find the last release tag: `git tag --sort=-creatordate --list 'workflow-v*' | head -1`
- Read the changes on the current HEAD since that tag: `git log <tag>..HEAD` — use full commit messages, not just `--oneline`, to write the summary. Summarize the actual changes, not the merge-commit boilerplate.

## 2. Sync the website's explanatory sections with the shipped payload

`index.html` documents what the release ships — what the user experiences, not how it is built. This step is the release-time catch-up for drift that slipped past the plan-time website sync (`.yaawn/adr/website/yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md`). Compare every explanatory section of `index.html` against the payload in `packages/workflow/` on the current HEAD and fix the drift in `index.html` — including pruning the `#roadmap` items this release ships — reusing the existing markup and classes. Touch `styles.css` only when a section's structure changes.

| Website section | Source of truth in `packages/workflow/` |
| --- | --- |
| Hero features | the concepts the payload teaches — change only when a concept changed |
| `#workflow` stages and `flow-*` templates | the five pipeline skills `agents/skills/yaawn-{refine,design,document,implement,verify}/SKILL.md` |
| `#skills` tree and grids | `agents/skills/*/SKILL.md` frontmatter (`name`, `description`), `agents/instructions/`, `agents/output-styles/`, `agents/personas/`, shared `agents/yaawn-*.md` docs, seeded `yaawn/` docs, `config/settings.json` |
| `#installation` | `package.json` (`name`, `bin`) |
| `#prerequisites` | `package.json` `engines.node`; `config/wizard.json` (agent options, overnight stage choices); `agents/lib/yaawn-agents.ts`, `yaawn-model-defaults.json`, `yaawn-effort-defaults.json`; `github/ISSUE_TEMPLATE/` (labels); `agents/yaawn-worktrees.md` (worktree layout) |
| `#roadmap` | what this release ships — the `git log <tag>..HEAD` summary from step 1 |

How to compare:

- List what ships: `ls packages/workflow/agents/skills packages/workflow/agents/instructions packages/workflow/agents/output-styles packages/workflow/agents/personas packages/workflow/yaawn packages/workflow/github/ISSUE_TEMPLATE`
- Every shipped entry must appear exactly once on the site, and every site card must map to a shipped file. Anchor rule: `skill-<basename>` with `.md` dropped and remaining dots as hyphens — `yaawn-refine` → `id="skill-yaawn-refine"`, `yaawn-eli5.instructions.md` → `id="skill-yaawn-eli5-instructions"`; `roles/*.role.md` stays the single `skill-yaawn-user-roles` card. Check payload to site — every line must print `1`:

  ```sh
  for d in packages/workflow/agents/skills/*/; do n=$(basename "$d"); echo "$n $(grep -c "id=\"skill-$n\"" index.html)"; done
  for f in packages/workflow/agents/instructions/*.md packages/workflow/agents/output-styles/*.md packages/workflow/agents/personas/*.md packages/workflow/agents/yaawn-*.md packages/workflow/yaawn/*.md; do n=$(basename "$f" .md | tr . -); echo "$n $(grep -c "id=\"skill-$n\"" index.html)"; done
  ```

- Check site to payload: `grep -o 'id="skill-[^"]*"' index.html | sort -u` must list no anchor without a matching payload file.
- Check the lists that drift silently: the five `flow-*` templates (`grep -o '<template id="flow-' index.html | wc -l` prints 5) against the pipeline skills; the agent options and per-stage model and effort choices in the implement flow against `config/wizard.json` and `agents/lib/yaawn-model-defaults.json`; the Node versions against `engines.node`; the label table against `github/ISSUE_TEMPLATE/`; the install commands against `package.json` `bin`.
- Prune the roadmap: every `#roadmap` item this release ships is removed from the roadmap. Match by meaning against the step-1 change summary, not by exact wording — a roadmap line "Add support for Google Anti Gravity" is shipped by a changelog line "Google Antigravity (experimental) as a fourth coding agent". Cut the item's `<li>`; when a `<ul class="roadmap-list">` is left empty, drop it together with its `<h3>` heading. Never add or reword roadmap items at publish time — new roadmap entries belong in ordinary development commits. Validate with `sed -n '/id="roadmap"/,/id="changelog"/p' index.html`: the removed items' text appears nowhere in the section and it still opens with `<article class="roadmap-card`.
- Rewrite the copy where shipped behavior differs — wording, lists, commands, file names — keeping the site's voice and the existing HTML structure.

## 3. Add the changelog entry to the website

- Read the current version from `packages/workflow/package.json` and apply the bump to get the new version (e.g. `0.11.1` + patch = `0.11.2`).
- In `index.html`, insert a new entry at the top of `<div class="changelog-list">` — right after that opening tag, before the current newest entry — matching the existing markup exactly:

```html
<article class="changelog-entry reveal" id="changelog-v0-11-2">
  <header class="changelog-header">
    <h3 class="changelog-version">v0.11.2</h3>
    <span class="changelog-date">2026-11-20</span>
    <span class="changelog-package">@yaawn/workflow</span>
  </header>
  <div class="changelog-group">
    <h4 class="changelog-group-title">Features</h4>
    <ul class="changelog-items">
      <li>...</li>
    </ul>
  </div>
</article>
```

- Entry id: `changelog-v` + version with dots replaced by hyphens (`0.11.2` → `changelog-v0-11-2`). Date: today, `YYYY-MM-DD`. Package: `@yaawn/workflow`.
- Summarize the changes from step 1 grouped by conventional-commit type: `feat` → "Features", `fix` → "Bug fixes", anything else that package users experience → "Other changes". Skip purely internal commits (e.g. `chore(yaawn):` usage recording, metrics) unless they change what users of the package see. Wrap file names and code identifiers in `<code>` like the existing entries.
- Only the newest entry stays visible; every older entry is collapsed inside `<details class="changelog-older">` ("Show older releases"). Move the previous newest entry into that block — cut it from above the `<details>`, paste it as the first entry right after `<summary class="changelog-toggle">Show older releases</summary>`, and indent it two more spaces to match the other collapsed entries. Never add a second `<details>` block.
- Validate the edit before moving on (use the real new and previous versions):
  - `grep -n 'id="changelog-v0-11-2"' index.html` returns exactly one match, directly after the `<div class="changelog-list">` opening tag.
  - `grep -n 'class="changelog-entry' index.html | head -2` and `grep -n '<details class="changelog-older">' index.html` show exactly one entry — the new one — before the `<details>` line; the previous newest entry (`changelog-v0-11-1`) comes first after it.

## 4. Commit and push the website changes

Always commit and push the `index.html` changes from steps 2 and 3 yourself — the release workflow only runs from `main`, so the changelog must reach it before step 5. Stage `index.html` only — one `git add index.html` picks up both edits; never stage other files — and use a conventional commit message:

```sh
git add index.html
git commit -m "chore(website): changelog for v0.11.2"   # use the real new version
git push origin main
```

If the push is rejected, stop and report it — never pull, rebase, or force-push.

## 5. Start the release workflow and watch it to the end

The workflow pushes its own version-bump commit to `main` mid-run; any other push to `main` while it runs gets that push rejected and leaves the release half done. So `main` must stay frozen from dispatch until the run finishes:

- Before dispatching, `git status --short` must be empty and `git rev-parse HEAD` must equal `git rev-parse origin/main`. If the developer has other work to push, it goes first — wait until it is on `origin/main`, then dispatch.
- Never tell the developer to commit or push anything while the run is in flight — hold such hints until step 6.

Once the changelog commit is on `origin/main`, dispatch the publish workflow for the yaawn package with the same bump and a real (non-dry) run — the workflow's `dry-run` input defaults to `true`, so it must be set explicitly:

```sh
gh workflow run publish-workflow.yml --ref main -f bump=<patch|minor|major> -f dry-run=false
```

The workflow runs tests, bumps the version in `packages/workflow/package.json`, publishes `@yaawn/workflow` to npm, commits and pushes the bump to `main` as `chore(workflow): release workflow-v<version>`, deploys the website, and pushes the `workflow-v<version>` tag.

- Find the run on the changelog commit: `gh run list --workflow publish-workflow.yml --limit 5 --json databaseId,headSha,url` — the run whose `headSha` is the changelog commit. Report its URL right away and tell the developer: **do not push to `main` until the release run finishes.**
- Watch it to the end, in the background: `gh run watch <run-id> --exit-status --interval 15`.
- On success, confirm all three outcomes: `git ls-remote --tags origin workflow-v<version>` prints the tag, `npm view @yaawn/workflow@<version> version` prints the version (the registry can lag a minute after the publish), and `git log origin/main -1` is the release commit.
- On failure, go to step 6 — never re-dispatch the workflow without checking which steps ran.

## 6. Recover a failed run

Read which steps ran: `gh run view <run-id> --json jobs -q '.jobs[].steps[] | "\(.name): \(.conclusion)"'` and the error with `gh run view <run-id> --log-failed`.

- **Failed before `Build and publish` succeeded** — nothing reached npm. Fix the cause, then dispatch again with the same bump (back to step 5).
- **`Build and publish` succeeded, a later step failed** — the version is on npm. Never re-dispatch: the workflow would bump to the same version again and npm rejects a republish. Finish the remaining steps by hand, in order:
  1. Bump in the working tree: `git pull --ff-only origin main`, then `npm version <version> --no-git-tag-version` in `packages/workflow/`.
  2. Hand the developer the commands — this recovery commit is theirs to make, never the agent's:

     ```sh
     git add packages/workflow/package.json packages/workflow/package-lock.json
     git commit -m "chore(workflow): release workflow-v<version>"
     git push origin main
     ```

  3. Once it is pushed, deploy the website — `gh workflow run deploy-pages.yml --ref main` — and watch that run to the end.
  4. Leave the tag alone (see below). If the failed run skipped `Tag release`, report that `workflow-v<version>` is missing and that the next release's changelog (step 1) will reach back to the previous tag — the developer decides what to do about it.

## Tags belong to the pipeline

`workflow-v*` tags are created only by the release workflow's `Tag release` step. Never create, move, delete, or push a tag — not in recovery, not on the developer's request inside this skill — and never hand the developer tag commands. Reading tags (step 1, the success check in step 5) is fine.
