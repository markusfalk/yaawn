---
status: accepted
date: 2026-10-31
---

# Publishing runs only in GitHub Actions

## Context and Problem Statement

`@yaawn/workflow` is published to npm. The question is who can trigger a publish and how npm authenticates it. As documented in the Releasing section of `packages/workflow/README.md`: publishing runs only in GitHub Actions via `publish-workflow.yml` (Actions → Publish @yaawn/workflow → Run workflow on `main`, with a version bump and a dry-run option), and it uses npm trusted publishing — npm authenticates the workflow via OIDC, so no long-lived token is stored. The workflow installs dependencies, runs tests, audits with `npm audit`, bumps the version, runs a single `npm publish` (with `prepublishOnly` building `dist/`), then deploys the website, commits the version files to `main`, and pushes the tag `workflow-v<version>`.

## Considered Options

- Local `npm publish` with a stored token: convenient, but a long-lived credential lives on a developer machine
- CI publish with a long-lived `NPM_TOKEN` secret: centralized, but the token can leak from CI logs or secrets
- CI publish from GitHub Actions only, using npm trusted publishing (OIDC): no long-lived token anywhere

## Decision Outcome

Chosen option: "Publishing runs only in GitHub Actions, using npm trusted publishing (OIDC)", because OIDC authenticates the workflow itself, so no long-lived npm token is stored in the repository, on a developer machine, or in CI secrets, and every release is built, tested, and audited in a visible Actions run.

### Consequences

- Good, because no long-lived npm credential exists to leak; the trusted publisher on npm.com pins repository, workflow, and environment.
- Good, because every release runs tests and `npm audit` before publishing, in an auditable Actions log.
- Bad, because releases can only be triggered from GitHub Actions — a local `npm publish` is not possible.
