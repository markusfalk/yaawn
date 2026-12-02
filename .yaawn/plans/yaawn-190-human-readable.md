Today, when the pipeline opens a pull request, it gets a plain title and no label. After this change, every pull request the pipeline opens is titled like a conventional commit — a type prefix, a scope naming the changed areas, and the issue's full title as the subject — and it carries the issue's own type label. Branch and worktree naming stay exactly as they are; only the pull request's title and labels change.

#### How the pieces fit together

Three pieces work together at the moment a pull request is created. The work-item types gain a commit type for each issue type: story becomes `feat`, bug becomes `fix`, refactor stays `refactor`, and other changes become `chore`. A new helper reads the files the pull request changes (from `git diff` against the base branch) and turns each file's first path segment into a domain name, skipping generic container folders like `packages`, `src`, and `apps` in favor of the segment below; the domains are slugified, deduplicated, and sorted alphabetically, and root-level files add no scope. The pull-request script then joins the parts into one title — `<type>(<domain1>,<domain2>): <issue title>` — and passes the issue's type label to `gh pr create --label`.

#### When something is missing

The new format applies only when a pull request is created: if a pull request for the issue's branch already exists, it is found and left untouched. If the diff fails or lists no files, the pipeline logs a warning and opens the pull request without a scope (`type: title`). If the issue has no type, it falls back to the `chore` prefix, opens without a label, and logs a warning — a defensive path, because the pipeline only opens pull requests for typed issues.

#### Keeping it safe

The title and the label reach `gh pr create` only as separate array arguments through the `execFileAsync` helper — never inside a shell string. An issue title therefore cannot inject commands into the shell.

#### How we know it worked

A happy-path test asserts the exact `gh pr create` argument array for a story pull request that changes `packages/workflow` files. Further tests cover the fallbacks above, and the work-item-type tests assert the commit-type mapping for every issue type.

#### The flow at a glance

```mermaid
flowchart TD
    A["Pipeline opens a pull request for an issue"] --> B["Map the issue type to a commit prefix"]
    B --> C["Derive the changed domains from the diff against the base branch"]
    C --> D["Build the title: prefix, scopes, issue title verbatim"]
    D --> E["gh pr create with the title and the issue's type label"]
    B -. "untyped issue: chore prefix, no label, warning" .-> D
    C -. "diff failed or empty: warn, open without scope" .-> D
```
