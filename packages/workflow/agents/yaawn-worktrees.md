# Worktrees

How `/yaawn-implement-plan` and `/yaawn-verify-executed-plan` lay out git worktrees. Every issue is implemented in its own worktree **inside the project folder**, so nothing is created next to the project in its parent folder.

## Layout

The project root holds a bare `.git` repository. The main working copy is a normal checkout at `<project>/main`, and every issue's worktree is a sibling of it:

```text
<project>/
├── .git/                          bare repository (core.bare = true)
├── main/                          main working copy, on the default branch
└── yaawn-<issue>-<slug>/          one worktree per issue, on branch yaawn/<issue>
```

- `<slug>` is the issue title, lowercased, with only `a-z`, `0-9`, and `-`, at most 40 characters — for example `yaawn-39-move-worktree-creation-inside-the`.
- **Main copy** — the registered worktree on the default branch; if none is, `<project>/main`. Start plan, grill, and launch sessions there.
- No `.gitignore` entry is needed: the worktrees are not inside any working copy.

## Workflow

1. `/yaawn-implement-plan <issue>` creates `<project>/yaawn-<issue>-<slug>` on branch `yaawn/<issue>` and runs the lane there. Relaunching reuses the worktree and resumes. When the local branch does not exist, it looks up `yaawn/<issue>` on the remote of the main copy's upstream: found there, the new local branch tracks the pushed one; not there, it starts from HEAD; remote unreachable, the lane fails with the reason — it never silently starts fresh.
2. In the worktree, commit and push `yaawn/<issue>`.
3. Start a new session **in the main copy** and run `/yaawn-verify-executed-plan <issue>` — it verifies the issue's worktree and opens the pull request. Do not switch into the worktree to verify.
4. Once the pull request is open, verification offers to remove the issue's worktree and its local branch `yaawn/<issue>`. It is offered only when the session runs in the main copy and the worktree has no untracked files, no uncommitted changes, an upstream, and nothing unpushed; otherwise it says why the worktree stays. Git-ignored files (`node_modules`, build output, `.env`) never block and go with the worktree. Removal uses plain `git worktree remove` and `git branch -d` — never forced. Restore it from the pushed branch with `git worktree add <path> yaawn/<issue>`.

Pre-flight fails closed until the project uses this layout: it prints a `FAIL` pointing here and launches nothing. Projects that do not convert stay on the previous `@yaawn/workflow` version.

## Convert an existing project

Run once, from the parent folder of the project. `<name>` is the project folder's name.

1. Commit or stash all changes in the project and in every existing worktree, and push the branches you want to keep.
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
   git worktree add yaawn-<issue>-<slug> yaawn/<issue>
   ```

7. Copy over untracked files you still need (for example `.env` or `.yaawn/plans/`), then delete `<name>-old` and its old worktrees once everything is verified.
