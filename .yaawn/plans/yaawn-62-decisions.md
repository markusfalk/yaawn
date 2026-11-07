# Decisions: #62 — Tie website updates to the package release and add a latest-version badge

## Facts (reconnaissance)
### Seam

**Website deploy flow**
- `.github/workflows/deploy-pages.yml` — triggers: `push` to `main` + `workflow_dispatch`. Uploads repo root (`path: .`) via `actions/upload-pages-artifact@v3`, deploys via `actions/deploy-pages@v4`. Permissions: `contents: read`, `pages: write`, `id-token: write`. Concurrency group `pages`.
- Website is static: `index.html` + `styles.css` at repo root; no build step. One inline `<script>` at `index.html:1395`.

**Package release flow**
- `.github/workflows/publish-agent-skills.yml` — trigger: `workflow_dispatch` only (inputs `bump`, `dry-run`). Job `publish` (env `npm`, perms `contents: write`, `id-token: write`, workdir `packages/agent-skills`): go test → `npm version $BUMP --no-git-tag-version` (output `version`) → `node release/release-installer.mjs [--dry-run]` → commit `package.json` + push tag `agent-skills-v<version>` to `main`.
- `packages/agent-skills/release/release-installer.mjs` — builds Go CLI per platform, writes platform manifests, syncs `optionalDependencies`, publishes 5 platform packages then main package via `npm publish`. Refuses to publish outside GitHub Actions unless `--dry-run`. No website interaction today.
- `packages/agent-skills/package.json` — version `0.3.1`; single source of truth for the released version.

**Connection points (release → website)**
- The release workflow's final step ("Commit and push tag") pushes to `main` — that push already fires `deploy-pages.yml` via its `push: branches: [main]` trigger, so website deploys today only as a side effect of the version-bump commit, not tied to a successful publish.
- Exact seams to tie them: (a) add a step in `publish-agent-skills.yml` after "Build and publish" that dispatches `deploy-pages.yml` (needs `actions: write` or `gh workflow run` with `contents: write`); or (b) add `workflow_run` trigger on `publish-agent-skills.yml` completion in `deploy-pages.yml`; or (c) have the release commit a version file the site reads. Note: the release push to `main` already triggers deploy-pages — the gap is ordering (deploy can run before publish succeeds) and no version is injected.
- `deploy-pages.yml` currently has no version input; badge version must come from somewhere at deploy time (npm registry query `npm view @yaawn/agent-skills version`, the release workflow's `steps.version.outputs.version`, or a committed file).

**Cross-workflow mechanisms in use**
- None. Only `workflow_dispatch` appears (both workflows). No `workflow_run`, `repository_dispatch`, `actions/github-script`, or `gh workflow run` anywhere in `.github/`.

**Version references in the website**
- None. `index.html` has no version string, no badge, no shields.io `<img>`, no npm-version link. Only prose mentions of `npm`/`@yaawn/agent-skills` (install commands at lines 808/833, 986/1011, 1118/1143; "previous `@yaawn/agent-skills` version" prose at line 1311).
- `styles.css` has no badge/version styles; closest existing chips: `.label-chip` (line 766, used in `.label-table` at 937). Hero/header (`index.html:36-44`, `.hero` at `styles.css:291`) and installation section (`index.html:789`, npm command button at 808) are the natural badge placements.

**Feature flags**
- None. No feature-flag mechanism exists in this repo (frontend, routes, or backend). Grep hits for "flag" are only CLI-arg parsing in skill scripts (`yaawn-split-story/scripts/create-issue.ts:26`, `yaawn-implement-plan/scripts/overnight.ts:93`) and prose in `index.html`.

**Other**
- Root `package.json` — private monorepo root (`yaawn`, version `0.0.1`), scripts: lint/typecheck/test (vitest on `packages/agent-skills/agents`). Not published.
- `.github/` contains symlinks `instructions -> ../.agents/instructions`, `skills -> ../.agents/skills`, plus `ISSUE_TEMPLATE/` and `workflows/` (only the two workflow files).
<!-- end Seam -->
### Domain

Bounded contexts: CI/CD workflows (`.github/workflows/`), npm package (`packages/agent-skills/`), static website (`index.html`, `styles.css` at repo root).

**CI/CD — `.github/workflows/` (two workflows, no shared code)**
- `deploy-pages.yml`: triggers `push` to `main` + `workflow_dispatch`; permissions `contents: read, pages: write, id-token: write`; uploads repo root (`path: .`) via `actions/upload-pages-artifact@v3`, deploys via `actions/deploy-pages@v4`; environment `github-pages`; concurrency group `pages`, `cancel-in-progress: false`. Public API: `workflow_dispatch` trigger (callable cross-workflow) and push-to-main trigger.
- `publish-agent-skills.yml`: triggers only `workflow_dispatch` (inputs `bump` patch/minor/major, `dry-run` default true); job permissions `contents: write, id-token: write` (top-level is `contents: read`); runs `node release/release-installer.mjs`, bumps version via `npm version --no-git-tag-version`, outputs `steps.version.outputs.version`, then commits `packages/agent-skills/package.json` and pushes to `main` + tag `agent-skills-v<version>` (tags seen: v0.3.0, v0.3.1). Public API: the release run itself, its version output, and its npm/git side effects.

**npm package — `packages/agent-skills/`**
- `package.json`: name `@yaawn/agent-skills`, version `0.3.1` (single source of truth for the release), `bin.agent-skills` → `scripts/install.js`, `files`: `scripts/`, `config/`, `agents/`, `yaawn/`, `github/` — note `release/`, `cli/`, `npm/` are NOT published; `optionalDependencies` pin 5 platform packages (`@yaawn/agent-skills-{darwin-arm64,darwin-x64,linux-x64,linux-arm64,win32-x64}`) to the same version. Public API: npm name/version, `npx @yaawn/agent-skills`, registry metadata (`npm view @yaawn/agent-skills version` = latest published).
- `release/release-installer.mjs`: reads version from `package.json`, builds the Go CLI for 5 platforms, writes platform manifests, syncs `optionalDependencies`, publishes platform packages then the main package; refuses to publish outside GitHub Actions unless `--dry-run`. Not shipped in the published package.
- Root `package.json`: private, version 0.0.1, never published — not part of the release.

**Website — `index.html`, `styles.css` (repo root)**
- Served by GitHub Pages straight from repo root (deploy-pages uploads `path: .`); no build step, no Jekyll config, no CNAME. Public API: the two file paths and the live Pages URL.
- `index.html`: contains no version string (no `0.3`/`v0.` matches) and no badge/img elements; npm references at lines 808/833 (`npm i @yaawn/agent-skills`), 986, 1011, 1118, 1143; line 1311 mentions "previous `@yaawn/agent-skills` version" in prose only. Header (`.brand` + `.site-nav`) at lines 33–43, hero at line 46 — natural badge spots.
- `styles.css`: no badge/pill/chip styles exist; relevant existing styles: `.site-header`, `.brand`, `.command`; theme color `#0096FF`.

**Cross-domain access the change needs**
1. Publish workflow → Pages deploy: the release run must trigger `deploy-pages.yml` (its `workflow_dispatch`) or otherwise deploy the site, checkable from the release run. Publish's `GITHUB_TOKEN` has `contents: write, id-token: write` but not `actions: write`, which `gh workflow run`/dispatch API calls require — a permission addition or PAT is needed. Note: publish already pushes a commit to `main`, which fires deploy-pages via its push trigger today, but that is invisible from the release run and not guaranteed to reflect the release.
2. Website → package version: the site is static with no build step. Options: (a) shields.io badge (`https://img.shields.io/npm/v/@yaawn/agent-skills`) — client-side, always matches npm, zero pipeline changes; (b) deploy workflow fetches `npm view @yaawn/agent-skills version` and injects it into `index.html` (or a `version.json`) before `upload-pages-artifact`; (c) publish workflow writes the version into a committed file. Any approach must show the version published to npm.
3. Package must stay unchanged: no edits to `files`, `bin`, or installer behavior; `release/` and `cli/` are not published, so workflow-side changes there don't affect consumers.
<!-- end Domain -->

## Decisions
- Deploy-to-release tie: dispatch step in publish-agent-skills.yml after "Build and publish" triggers deploy-pages.yml via `gh workflow run` — the deploy becomes a visible, checkable step in the release run; requires adding `actions: write` permission to the publish job.
- Version badge: shields.io badge (`https://img.shields.io/npm/v/@yaawn/agent-skills`) on the website — always matches npm, zero pipeline changes, standard practice.
- Rollout strategy: ship directly (no flag) — CI/CD workflow + static website change, no runtime behavior to switch off; rollback means reverting the commit.
- Domain ownership: CI/CD domain owns workflow changes (.github/workflows/), website domain owns HTML/CSS changes (index.html, styles.css); npm package domain (packages/agent-skills/) is untouched.
- Badge placement: site header, next to the 'yaawn' brand name — always visible, standard badge placement.
- Failure handling: retry the deploy dispatch automatically before failing the release run — handles transient GitHub Pages/API issues.
- Push trigger: keep deploy-pages.yml's existing `push: branches: [main]` trigger — non-release changes still auto-deploy; the release dispatch is an additional, explicit path.
- Dispatch wait: the deploy step waits for deploy-pages.yml to complete — the release run shows the full deploy result, satisfying "checkable from the release run itself".
- Retry config: 3 total attempts (1 initial + 2 retries), 30 seconds between attempts — handles transient GitHub API/Pages issues without excessive delay.
- Badge styling: light CSS only — height and vertical alignment to sit next to the brand name in the header; no custom badge replacement.
- Verification: manual + release run inspection — AC1: inspect release run for "Deploy website" step; AC2: visit live site, compare badge with `npm view @yaawn/agent-skills version`; AC3: `npm view @yaawn/agent-skills` confirms package unchanged.
- Security (A02): `actions: write` permission scoped to the publish job only — minimal privilege increase, cannot modify repo settings.
- Security (A03): shields.io badge is an external image, not a script — no code execution risk; if shields.io is down, the badge simply doesn't load.
- Security (A10): retry mechanism fails closed after 3 exhausted attempts — the release run shows the failure, no silent skips.
- Scope: every design element traces to the story — deploy tie (AC1), version badge (AC2), no package changes (AC3). Nothing extraneous.
- Data flow: version flows npm registry → shields.io → badge `<img>` on the static site. Deploy flows publish workflow → `gh workflow run` dispatch → deploy-pages.yml → GitHub Pages.
- Migration: n/a — no data migration needed; the change is CI/CD workflow edits and static HTML/CSS.
- Implementation detail: the dispatch step uses `gh workflow run deploy-pages.yml --ref main` with `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` as an env var on the step; completion is polled via `gh run list --workflow=deploy-pages.yml`.
