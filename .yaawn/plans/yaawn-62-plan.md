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
