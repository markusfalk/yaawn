---
name: publish
description: "Cut a new release of the yaawn project in this repo only (no sync to other copies or registries): summarize the git log since the last workflow-v* tag into a new changelog entry at the top of the changelog in index.html, hand the changelog commit to the developer to push to main (agents must not commit or push in this repo), then dispatch the 'Publish @yaawn/workflow' GitHub workflow (publish-workflow.yml) with the matching version bump. Use when: cutting or publishing a new yaawn release, adding a release changelog entry to the website, starting the release workflow for @yaawn/workflow."
argument-hint: "[patch|minor|major]"
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Publish

Cut a new release of the yaawn project from this repository only. Do not sync skills, docs, or anything else to other copies, registries, or websites — the only website change is the changelog entry in step 2.

Run all commands from the repository root.

## 0. Pre-flight

- [ ] On `main` with a clean working tree
- [ ] `gh` is authenticated (`gh auth status`)
- [ ] Version bump known — ask if not given: `patch` (default), `minor`, or `major`. The same bump must be passed to the release workflow in step 4, so the changelog entry and the release tag stay in sync.

## 1. Collect changes since the last release

- Find the last release tag: `git tag --sort=-creatordate --list 'workflow-v*' | head -1`
- Read the changes on the current HEAD since that tag: `git log <tag>..HEAD` — use full commit messages, not just `--oneline`, to write the summary. Summarize the actual changes, not the merge-commit boilerplate.

## 2. Add the changelog entry to the website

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
- Validate the edit before moving on: `grep -n 'id="changelog-v0-11-2"' index.html` (use the real new version) must return exactly one match, directly after the `<div class="changelog-list">` opening tag and before the previous newest entry.

## 3. Prepare the changelog commit — do not commit or push

This repo's `AGENTS.md` forbids agents from running `git commit` or `git push`; the developer does that manually. Leave the `index.html` change in the working tree and hand the developer the exact commands:

```sh
git add index.html
git commit -m "chore(website): changelog for v0.11.2"   # use the real new version
git push origin main                                       # the release workflow only runs from main
```

## 4. Start the release workflow

Once the developer has pushed the changelog commit to `main`, dispatch the publish workflow for the yaawn package with the same bump and a real (non-dry) run — the workflow's `dry-run` input defaults to `true`, so it must be set explicitly:

```sh
gh workflow run publish-workflow.yml --ref main -f bump=<patch|minor|major> -f dry-run=false
```

The workflow then bumps the version in `packages/workflow/package.json`, publishes `@yaawn/workflow` to npm, commits and pushes the `workflow-v<version>` tag, and deploys the website. Confirm the run started with `gh run list --workflow publish-workflow.yml --limit 1` and report its URL.
