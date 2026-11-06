Think of the yaawn workflow as an instruction manual that still described a feature nobody uses anymore: sub-issues. This plan is the broom sweep that removes every trace of it — from the code that ran it, the skill docs that described it, the glossary that defined it, and the website that advertised it.

**The code.** One shared helper, `resolveTargets`, used to swap an issue for its sub-issues. It now always returns the issue itself. Two smaller spots go with it: one that mapped ready issues onto their parent's lane, and one that refused to finish an issue that still had sub-issues. Nothing else calls these helpers, so nothing else in the code changes.

**The docs.** Four skills, one shared glossary, and two lines on the website still talk about sub-issues. The mentions are removed. The two website lines are rewritten, not just deleted, because they described behavior that no longer exists.

**The mirror.** Every edit is made twice: once in the working copy under `.agents/`, and once in the published package payload under `packages/agent-skills/agents/`. A `diff -r` check proves the two copies stay identical. Consumers get the clean copy the next time they run `npx @yaawn/agent-skills`, because the installer replaces the old files.

**The proof.** A grep sweep must find zero sub-issue mentions in `.agents/`, `packages/agent-skills/agents/`, `index.html`, and `styles.css`. The typecheck, lint, and test suite must pass. A smoke test packs the npm package and greps the tarball. A human re-reads the changed website lines.

```mermaid
flowchart LR
    subgraph Before["Before"]
        direction TB
        A["Issue with sub-issues"] --> B["resolveTargets fetches the sub-issues"]
        B --> C["Overnight run runs each sub-issue"]
    end
    subgraph After["After"]
        direction TB
        D["Issue"] --> E["resolveTargets returns the issue itself"]
        E --> F["Overnight run runs the issue itself"]
    end
```
