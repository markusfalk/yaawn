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
- **One shared name** — the issue number and the title slug name the branch `yaawn/<issue>-<slug>`, the worktree folder `yaawn-<issue>-<slug>`, and the pull request's source branch. The folder uses a dash where the branch has its slash, because a folder name cannot contain a slash. The name is fixed when the worktree is created; a later title change does not rename it. Every step finds the branch by issue number, not by title — see [Finding an issue's branch](#finding-an-issues-branch) — so a renamed issue keeps its branch and folder under the old name. An old-style `yaawn/<issue>` branch of an issue whose title has a slug is not found; cleanup still removes their worktrees, because it deletes the branch the worktree actually has checked out.
- **Main copy** — the registered worktree on the default branch; if none is, `<project>/main`. Start plan, grill, and launch sessions there. No step writes its files there: every file a step writes for an issue — plan, decision log, body snapshots, run result, metrics, and the project glossary terms and ADRs settled while designing it — goes to the issue's worktree. Only the git-ignored step markers stay in the main copy.
- **Write in the issue's worktree** — a change in the main copy is on no issue's branch, so it never reaches a pull request or the remote. Every skill therefore writes an issue's files at the same path below that issue's worktree: `<worktree>/.yaawn/plans/…`, `<worktree>/.yaawn/metrics/…`, `<worktree>/.yaawn/yaawn-project-glossary.md`, and `<worktree>/.yaawn/adr/<domain>/…`. The session may keep running in the main copy; only the paths it writes to change. A body or comment passed to `gh --body-file` is a temporary file created with `mktemp`, never a file in the repository.
- No `.gitignore` entry is needed: the worktrees are not inside any working copy.

## Finding an issue's branch

Every step — refine, design, document, the overnight launch and each lane, verify, the plan saver, and the usage recorder — looks up an issue's branch the same way, by issue number:

- **Where** — in the local checkouts (`git worktree list`), the local branches, and the branches on the remote of the main copy's upstream. The remote is asked once per lookup with `git ls-remote`, without a password prompt and with a time limit; the overnight launch asks it once for all its issues. Without an upstream remote, only local branches count.
- **What counts** — a branch `yaawn/<issue>-<slug>`, or `prototype/yaawn-<issue>-<slug>` for an issue labelled `Yaawn: Prototype`, whose `<slug>` holds only `a-z`, `0-9`, and `-`. Any other name is ignored. A slugless `yaawn/<issue>` counts only when it is the name the current title gives. A step that knows only the issue number — the plan saver, the verify recorder, and the worktree removal — searches both prefixes.
- **One branch, checked out** — the step uses that worktree, whatever its name.
- **One branch, no worktree** — the step opens a worktree for it under the branch's own name, `<project>/yaawn-<issue>-<slug>` for `yaawn/<issue>-<slug>`. A branch that exists only on the remote is checked out as a local branch that tracks it. Earlier work is never left behind. The verify recorder is the exception: it opens nothing and records no usage.
- **No branch** — the step creates `yaawn/<issue>-<slug>` from the current title, as described above. Verification and its recorder are the exceptions: verify creates no branch and verifies the main copy with a `WARN` line, and the verify recorder records no usage.
- **Two or more branches** — the step stops, changes nothing, and names every branch: `#<issue> has more than one branch — <branch> (worktree <path>), <branch> (on <remote> only), …; keep one, then rerun`. A branch with no worktree reads `(local branch, no worktree)`. The same name locally and on the remote counts once.

The lookup also stops, with the reason and what to do, when the remote cannot be listed (`could not list the issue branches on <remote> — remote unreachable: …`), when the found branch's worktree folder is missing (restore it or run `git worktree prune`), or when a folder already sits where the found branch's worktree would open (move the folder away). It never guesses, never prunes, and never deletes a branch or folder. How each step reports a stop is described in its skill.

## Workflow

1. The issue's worktree `<project>/yaawn-<issue>-<slug>` on branch `yaawn/<issue>-<slug>` is created when `/yaawn-refine` finishes or `/yaawn-design` starts (`issue-worktree.ts <issue>`), so the planning files land there. `/yaawn-implement <issue>` reuses it (or creates it) and runs the lane there. Every later step brings the worktree up to date with the remote default branch with `issue-worktree.ts <issue> --update --step <step>`, where `<step>` is `design`, `document`, or `implement` — the step that runs it: `/yaawn-design` and `/yaawn-document` right after the worktree opens, and `/yaawn-implement`'s launch before any lane starts and again at each lane's own start. Up to date, nothing changes. Behind, the worktree's uncommitted changes are committed first as `chore(yaawn): <step> work before merging main for #<issue>`; then a branch without own commits is fast-forwarded and any other branch gets main merged in with a merge commit, `chore(yaawn): merge <remote>/<branch> for #<issue>`, which keeps the branch's own commits. A clash gets one headless conflict session that may edit only the clashing files; the merge is committed only when no conflict marker remains and no other file changed, and the files and how each was settled go into the merge commit's body and print as `main: <file> — <how>` lines at the step's end. Otherwise the whole update is undone and the worktree is as it was, uncommitted changes included: design and document stop with `FAIL main not merged — …`, the launch drops only that lane (`#<issue> not launched — clash in <files>: <why>`), and a lane that is already starting starts on its old base — `/yaawn-implement`'s verify stage and `/yaawn-verify` bring main in again before the pull request. Relaunching reuses the worktree and resumes. When the issue has no worktree, each step looks up its branch by number (see [Finding an issue's branch](#finding-an-issues-branch)): a found branch opens under its own name, tracking the pushed one when it exists only on the remote; no branch, a new one starts from HEAD; remote unreachable, the step fails with the reason — it never silently starts fresh.
2. Every pipeline step that ends green commits all changes in the worktree as `chore(yaawn): <step> step for #<issue>` and pushes `yaawn/<issue>-<slug>` itself — `push -u` to the main copy's upstream remote on the first push, one rebase and retry when the remote branch moved ahead — and prints one `step-push:` line. A failed step commits and pushes only its metrics; its other changes stay uncommitted in the worktree. Commit and push by hand only when a step reports `step-push: not pushed`.
3. Start a new session **in the main copy** and run `/yaawn-verify <issue>` — it verifies the issue's worktree and opens the pull request. Do not switch into the worktree to verify.
4. Once the pull request is open, verification offers to remove the issue's worktree and its local branch — the branch the worktree has checked out, `yaawn/<issue>-<slug>`. It is offered only when the session runs in the main copy and the worktree has no untracked files, no uncommitted changes, an upstream, and nothing unpushed; otherwise it says why the worktree stays. Git-ignored files (`node_modules`, build output, `.env`) never block and go with the worktree. Removal uses plain `git worktree remove` and `git branch -d` — never forced. Restore it from the pushed branch with `git worktree add <path> yaawn/<issue>-<slug>`.

Pre-flight fails closed until the project uses this layout: it prints a `FAIL` pointing here and launches nothing. Projects that do not convert stay on the previous `@yaawn/workflow` version.

## Main copy sync at the start of every step

Every workflow step — `/yaawn-refine`, `/yaawn-design`, `/yaawn-document`, `/yaawn-implement`, and `/yaawn-verify` — first runs `main-copy-sync.ts`. It runs before anything else: before the usage meter starts, before any code is read, before a worktree is opened, and before the issue is changed. It always works on the main copy — the checkout at `<project>/main` (or `<project>/<default branch>`), found by its place in the layout, never by which worktree holds the default branch — whatever folder the session runs in, and never touches an issue's worktree.

- **Behind and clean** — the main copy is fast-forwarded to its upstream (the shared main branch). The sync only fetches and fast-forwards; it never commits, pushes, or rebases the main copy.
- **Up to date, or only local commits** — nothing changes.
- **Silent** — in both cases the script prints nothing and the step goes on without mentioning it.

The sync stops the step when the update is not safe. It prints `FAIL <reason>`, exits 1, and the step stops before any work — no usage meter, no usage line, no issue change, no worktree — with the main copy unchanged:

| Main copy                                         | The stop asks you to                                       |
| ------------------------------------------------- | ---------------------------------------------------------- |
| Project without the bare-repo layout              | Convert the project to this layout (see above)             |
| No checkout at `<project>/main`                   | Check out the default branch there (see above)             |
| On another branch, or on a detached HEAD          | Switch back to the default branch first                    |
| Branch without an upstream                        | Set the upstream of the default branch                     |
| Remote unreachable                                | Fix the connection or credentials (the git error is shown) |
| Behind, with uncommitted or untracked changes     | Commit or stash them first                                 |
| Diverged from the shared main branch              | Reconcile it by hand first                                 |

Any uncommitted or untracked change in the main copy blocks the update, files under `.yaawn/plans` included.

The fetch never waits for a password or ssh prompt and gives up after 2 minutes; a failed fetch stops as "remote unreachable".

The step goes on only when the sync exits 0. It also stops — the same way, showing the command's error output — when the sync exits nonzero without a `FAIL` line or cannot start at all (for example, `npx` or `tsx` fails to load).

Only one step updates the main copy at a time. The sync holds a lock file in the main copy's git folder (`git rev-parse --git-path yaawn-main-copy-sync.lock`), so it is never an uncommitted change. Under the lock it checks the layout and the main copy's branch again, right before it fetches. A second step that starts meanwhile waits silently, checking about every half second for up to 3 minutes, then goes on with the updated main copy. A lock whose holder process is gone, or that is older than 3 minutes, is taken over. If the wait runs out, the step stops with "another step is still updating the main copy — try again".

`/yaawn-implement` syncs at its start, before its questions and issue changes; its launch syncs again under the same lock, and pre-flight's report-only fetch takes that lock too. That second sync is usually a quick no-op, but it catches commits pushed while the questions were being answered. A step that is already running may see the main copy move forward when another step starts — steps write only in issue worktrees. `/yaawn-extract-learnings` does not sync.

The sync updates only the main copy. The issue's worktree is brought up to date separately, from the remote default branch itself rather than from the main copy (see [Workflow](#workflow) item 1): a lane fetches main again at its own start, so a lane that waited hours for a free slot starts from main as it is then, not as the main copy was at launch.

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
