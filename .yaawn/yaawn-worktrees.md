# Worktrees

How `/yaawn-implement` and `/yaawn-verify` lay out git worktrees. Every issue is implemented in its own worktree **inside the project folder**, so nothing is created next to the project in its parent folder.

## Layout

The project root holds a bare `.git` repository. The main working copy is a normal checkout at `<project>/main`, and every issue's worktree is a sibling of it:

```text
<project>/
├── .git/                          bare repository (core.bare = true)
├── main/                          main working copy, on the default branch
└── yaawn-<issue>-<slug>/          one worktree per issue, on branch yaawn/<issue>-<slug>
```

- `<slug>` is the issue title, lowercased, with only `a-z`, `0-9`, and `-`, at most 40 characters — for example `yaawn-39-move-worktree-creation-inside-the`. When the title yields no slug, the name is `yaawn-<issue>` and `yaawn/<issue>`.
- **One shared name** — the issue number and the title slug name the branch `yaawn/<issue>-<slug>`, the worktree folder `yaawn-<issue>-<slug>`, and the pull request's source branch. The folder uses a dash where the branch has its slash, because a folder name cannot contain a slash. The name is fixed when the worktree is created; a later title change does not rename it. Lookup matches the exact name first, then any branch starting with `yaawn/<issue>-`, so a renamed issue still finds its worktree. A script that knows only the issue number prefers a `yaawn/<issue>-` branch, then also accepts the slugless `yaawn/<issue>` of a title without a slug — by name alone that fallback is indistinguishable from an old-style branch. An old-style `yaawn/<issue>` branch of an issue whose title has a slug is no longer found by a lookup that knows the title; cleanup still removes their worktrees, because it deletes the branch the worktree actually has checked out.
- **Main copy** — the registered worktree on the default branch; if none is, `<project>/main`. Start plan, grill, and launch sessions there. No step writes its files there: every file a step writes for an issue — plan, decision log, body snapshots, run result, metrics, and the project glossary terms and ADRs settled while designing it — goes to the issue's worktree. Only the git-ignored step markers stay in the main copy.
- **Write in the issue's worktree** — a change in the main copy is on no issue's branch, so it never reaches a pull request or the remote. Every skill therefore writes an issue's files at the same path below that issue's worktree: `<worktree>/.yaawn/plans/…`, `<worktree>/.yaawn/metrics/…`, `<worktree>/.yaawn/yaawn-project-glossary.md`, and `<worktree>/.yaawn/adr/<domain>/…`. The session may keep running in the main copy; only the paths it writes to change. A body or comment passed to `gh --body-file` is a temporary file created with `mktemp`, never a file in the repository.
- No `.gitignore` entry is needed: the worktrees are not inside any working copy.

## Workflow

1. The issue's worktree `<project>/yaawn-<issue>-<slug>` on branch `yaawn/<issue>-<slug>` is created when `/yaawn-refine` finishes or `/yaawn-design` starts (`issue-worktree.ts <issue>`), so the planning files land there. `/yaawn-implement <issue>` reuses it (or creates it) and runs the lane there. Before the lane, a worktree whose branch has no commits of its own and no changes outside `.yaawn/plans` and `.yaawn/metrics` is fast-forwarded to the main copy's HEAD; otherwise it stays on its base and the launch says why. Relaunching reuses the worktree and resumes. When the local branch does not exist, it looks up `yaawn/<issue>-<slug>` on the remote of the main copy's upstream: found there, the new local branch tracks the pushed one; not there, it starts from HEAD; remote unreachable, the lane fails with the reason — it never silently starts fresh.
2. Every pipeline step that ends green commits all changes in the worktree as `chore(yaawn): <step> step for #<issue>` and pushes `yaawn/<issue>-<slug>` itself — `push -u` to the main copy's upstream remote on the first push, one rebase and retry when the remote branch moved ahead — and prints one `step-push:` line. A failed step commits and pushes only its metrics; its other changes stay uncommitted in the worktree. Commit and push by hand only when a step reports `step-push: not pushed`.
3. Start a new session **in the main copy** and run `/yaawn-verify <issue>` — it verifies the issue's worktree and opens the pull request. Do not switch into the worktree to verify.
4. Once the pull request is open, verification offers to remove the issue's worktree and its local branch — the branch the worktree has checked out, `yaawn/<issue>-<slug>`. It is offered only when the session runs in the main copy and the worktree has no untracked files, no uncommitted changes, an upstream, and nothing unpushed; otherwise it says why the worktree stays. Git-ignored files (`node_modules`, build output, `.env`) never block and go with the worktree. Removal uses plain `git worktree remove` and `git branch -d` — never forced. Restore it from the pushed branch with `git worktree add <path> yaawn/<issue>-<slug>`.

Pre-flight fails closed until the project uses this layout: it prints a `FAIL` pointing here and launches nothing. Projects that do not convert stay on the previous `@yaawn/workflow` version.

## Convert an existing project

Run once, from the parent folder of the project. `<name>` is the project folder's name.

1. Commit or stash all changes in the project and in every existing worktree, and push the branches you want to keep — the step-end push only runs in issue worktrees of the new layout.
2. Clone the repository bare:

   ```sh
   git clone --bare <name> /tmp/<name>.git
   ```

3. Point `origin` back at the real remote and restore remote-tracking branches:

   ```sh
   git -C /tmp/<name>.git remote set-url origin <original-remote-url>
   git -C /tmp/<name>.git config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
   git -C /tmp/<name>.git fetch origin
   ```

4. Move the original project aside and put the bare repository in its place as `<project>/.git`:

   ```sh
   mv <name> <name>-old
   mkdir <name>
   mv /tmp/<name>.git <name>/.git
   ```

5. Check out the main copy from the project root:

   ```sh
   cd <name>
   git worktree add main main
   ```

   Use your default branch name if it is not `main`. `git worktree list` now shows `<project>/.git (bare)` first and `<project>/main` second.

6. Recreate each existing issue worktree inside the project:

   ```sh
   git worktree add yaawn-<issue>-<slug> yaawn/<issue>-<slug>
   ```

   An issue still on an old-style `yaawn/<issue>` branch keeps that branch name here; finish it by hand, because yaawn no longer looks it up.

7. Copy over untracked files you still need (for example `.env` or `.yaawn/plans/`), then delete `<name>-old` and its old worktrees once everything is verified.
