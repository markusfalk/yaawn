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
