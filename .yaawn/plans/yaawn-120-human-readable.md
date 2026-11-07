Think of a night-shift worker who not only builds the thing, but also runs the quality checks and fixes what breaks — so the morning shift finds a finished, checked result instead of a to-do list.

**One shared checker.** Today only the morning skill knows how to run the verification commands (the project's test, lint, and build commands listed in `.yaawn/yaawn-verification-commands.md`). That logic moves into one shared helper, `lib/yaawn-verification.ts`, so the overnight run and the morning skill use the same runner, the same logs, and the same step states. The morning skill behaves exactly as before after the move.

**A new last stage in each lane.** After the review-fix stage, a new `verify` stage runs the commands in order on the final code. Prototypes and projects without commands skip it and stay as they are. Each command gets 60 minutes; a hung command is killed and counts as a failure. When a command breaks because of a broken tool (it cannot start, or the shell cannot find it), the failure is reported as "foreign" — not this issue's fault — and nothing is fixed.

**Fixing, with a budget.** For any other failure, a short fix session (`verify-fix-<i>`) starts. It first writes a verdict: did this issue's changes cause it ("own") or not ("foreign")? Foreign stops fixing. Own means: fix the cause — never by skipping tests, loosening checks, or editing the commands file. After each fix, every command reruns from the first one. A lane gets 3 fix sessions in total. If a session edits the commands file or leaves no valid verdict, the run counts it as a failure rather than trusting it. Every fix leaves a note and its changed files in the progress log, and its token usage shows up in `yaawn metrics`.

```mermaid
flowchart TD
    A["Review-fix done"] --> B["Run commands from command 1"]
    B -->|all pass| P["Record: passed"]
    B -->|tool error| F["Record: failed, foreign"]
    B -->|other failure| C{"Fix budget left?"}
    C -->|no| X["Record: failed"]
    C -->|yes| D["Fix session writes verdict"]
    D -->|foreign| F
    D -->|own| E["Fix the cause"]
    E --> B
```

**A fingerprint of the result.** At the end, the stage writes a small record file: passed or failed, which command failed and why, the command list, and a fingerprint. The fingerprint is a hash of the files' contents — like a seal on a box — so any later edit breaks the seal, while a plain commit of the same content does not. The lane's result gets a `### Verification` block with one line per command.

**Relaunching.** If a lane already implemented and reviewed the issue but has no passed, still-matching record — because verification failed, was interrupted, or the code changed — relaunching `/yaawn-implement-plan` runs only the verify stage, from command 1 with a fresh budget of 3.

**The morning check.** `/yaawn-verify-executed-plan` reads the record before it runs anything:

```mermaid
flowchart TD
    R["Read overnight record"] --> M{"Fingerprint and commands match?"}
    M -->|"yes, passed"| S["Skip commands, show overnight results"]
    M -->|"yes, failed"| T["Stop: relaunch /yaawn-implement-plan"]
    M -->|"no, or no record"| L["Run commands live, delete record"]
```

**Docs.** The prompts, both skill descriptions, the glossaries, the metrics README, and the website describe the new stage and the morning skip rules.
