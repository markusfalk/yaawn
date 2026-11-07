## Goal

The website always matches the released package: website updates are tied to the package's release workflow, and the website shows the latest released version — so the docs never drift from what is published.

**Why now:** Releases are happening now (v0.3.0 and v0.3.1 went out recently), and the website deploys independently of them — nothing forces the docs to match a release. Visitors cannot tell which version the docs describe, so the website can silently misrepresent the released package.

**Done means:**
- A package release updates and deploys the website as part of that release — checkable from the release run itself.
- The live website shows the latest published version of the package — checkable against the version on npm.
- The published package is unchanged: what developers install and run behaves exactly as before.

**Value type:** Market — the website shows the current version, so visitors can trust that the docs describe the released package.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of it like a factory with two separate assembly lines. Today, the npm package and the website are built on lines that never talk to each other. This plan connects them: when the package ships, the website ships with it — and the website shows a badge with the version that is live on npm.

#### What changes

Two things change. First, the release workflow learns to deploy the website. Second, the website learns to show the current npm version.

#### Part 1: The release deploys the website

The release workflow (`.github/workflows/publish-agent-skills.yml`) publishes the package to npm. After that succeeds, a new step kicks off the website deploy (`.github/workflows/deploy-pages.yml`). The step waits for the deploy to finish and tries up to three times if something goes wrong. You can see the deploy result right in the release run.

The release job needs one new permission: `actions: write`. This lets it start another workflow. The permission lives only on that job — it cannot change repository settings.

#### Part 2: The website shows the version

A small badge appears in the site header, next to the "yaawn" name. The badge is an image from shields.io that always shows the latest version on npm. No build step, no pipeline changes — the badge reads npm directly. A few lines of CSS keep it aligned in the header.

#### How the pieces connect

```mermaid
flowchart LR
    A[Release workflow<br/>publish-agent-skills.yml] -->|npm publish| B[npm registry]
    A -->|gh workflow run| C[Deploy workflow<br/>deploy-pages.yml]
    C -->|upload + deploy| D[GitHub Pages<br/>index.html + styles.css]
    B -->|version| E[shields.io badge<br/>in site header]
    D --> E
```

#### What does not change

The published package is untouched. No files, no installer behavior, no version bumps. The website still deploys on every push to `main` — the release dispatch is an extra path, not a replacement.

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision              | Choice                                                     | Rationale                                                                                                                            |
| --- | --------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy      | Ship directly (no flag)                                    | CI/CD workflow + static website change; no runtime behavior to switch off; rollback means reverting the commit                      |
| 2   | Deploy-to-release tie | Dispatch step in `publish-agent-skills.yml`               | Makes the website deploy a visible, checkable step in the release run after a successful npm publish                                |
| 3   | Version badge         | shields.io badge in site header                            | Always matches npm; zero pipeline changes; standard practice; external image only, no code execution risk                           |
| 4   | Domain access         | CI/CD owns workflows, website owns HTML/CSS                | Clean separation; npm package (`packages/agent-skills/`) is untouched — published package behaves exactly as before                  |
| 5   | Failure handling      | Retry 3x with 30s delay, then fail                         | Handles transient GitHub API/Pages issues; fails closed so the release run shows the failure                                        |
| 6   | Push trigger          | Keep `push: branches: [main]` on `deploy-pages.yml`        | Non-release changes (doc updates, skill edits) still auto-deploy; the release dispatch is an additional, explicit path               |

### Files to Change

- `.github/workflows/publish-agent-skills.yml`
- `index.html`
- `styles.css`

### LLM Plan

1. **[Website]** Add a shields.io npm version badge (`<img src="https://img.shields.io/npm/v/@yaawn/agent-skills" alt="npm version">`) to the site header in `index.html`, next to the 'yaawn' brand name.
2. **[Website]** Add minimal CSS in `styles.css` for badge height and vertical alignment so it sits cleanly in the site header.
3. **[CI/CD]** Add `actions: write` to the publish job's `permissions` block in `.github/workflows/publish-agent-skills.yml` — required for `gh workflow run` to dispatch `deploy-pages.yml`.
4. **[CI/CD]** Add a "Deploy website" step after "Build and publish" in `.github/workflows/publish-agent-skills.yml` that dispatches `deploy-pages.yml` via `gh workflow run deploy-pages.yml --ref main`, waits for the run to complete by polling `gh run list`, and retries up to 3 times with 30-second delays between attempts. Set `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` as an env var on the step.
