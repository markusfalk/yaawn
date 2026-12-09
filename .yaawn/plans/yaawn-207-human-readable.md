**What changes.** Today an overnight run may edit yaawn's own installed files — the skills, scripts and templates under `.yaawn/` and the links install creates for each agent — when one of them seems to cause a problem. The next `yaawn update` overwrites that edit, and the real bug in yaawn is never reported. After this change, every session that writes code gets one shared rule block in its prompt: these files are off-limits, and a problem caused by one of them is reported as a yaawn defect instead of fixed in place. The conflict session gets the rule too, and keeps main's version when an installed yaawn file clashes. The team's own files under `.yaawn/` — plans, metrics, ADRs, roles, settings, definition of done, glossary — stay editable.

**One list drives everything.** The off-limits list `installedPayloadPaths` already exists; today the review uses it to skip the installed copy. It grows to cover every path install writes: `.yaawn/.gitignore`, the yaawn issue templates, and the linker's links. A new matcher answers "is this path on the list?". `AGENTS.md` stays off the list, because it is the project's own file. In the yaawn repo itself, the `.yaawn/` copies are off-limits and the source in `packages/workflow/agents/` stays editable. Every part of the change reads this one list:

```mermaid
flowchart LR
  L["installedPayloadPaths: off-limits list and matcher"]
  subgraph tests["Keep the list complete"]
    T["Install-targets test"]
    K["Linker test"]
  end
  subgraph run["Overnight run"]
    R["Rule block in writing sessions"]
    G["Defect gate"]
    D["Change detection"]
    V["Review exclusion"]
  end
  P["/yaawn-design plan self-check"]
  T -- checks --> L
  K -- checks --> L
  L --> R
  L --> G
  L --> D
  L --> V
  L --> P
```

**How a defect is reported.** A first implement session or a fix pass never decides on its own; it leaves its step unchecked with a note, and the repair session after it decides. The repair session reports with a line `yaawn-defect: <file> — <symptom>` in its verdict. Such a line counts only when its file is on the list, so a session cannot blame yaawn for a project problem:

```mermaid
flowchart TD
  A["Session hits a cause in an installed yaawn file"] --> B{"Repair session?"}
  B -- "no: first implement or fix pass" --> C["Step left unchecked with a 'yaawn defect' note"] --> E
  B -- yes --> E{"Does the step or a blocking finding need the file changed?"}
  E -- no --> F["Finding marked 'not applied — yaawn defect', verdict repaired"] --> G["Lane goes on; defect listed in the result"]
  E -- yes --> H["yaawn-defect line and status 'outside: yaawn defect'"] --> I{"File on the list?"}
  I -- yes --> J["Target fails with cause yaawn-defect; next targets still run"]
  I -- no --> K["Falls back to the blocked-step cause"]
```

**What a defect does to the run.** The new failure cause `yaawn-defect` spends no repair sessions, because the project cannot fix yaawn, and it fails only its own target. The run result gets a `**yaawn defects:**` section with each file and symptom, and the To-unblock line says: report the defects to yaawn, update yaawn once fixed, then relaunch the lane. The metrics CLI learns the new cause id.

**Catching edits that slip through.** The rule is only a prompt, so a session may still ignore it. Each writing session compares the files before and after it ran, reusing the repair guard's snapshot. Every changed path on the list is recorded with the stage that changed it, shown in a second section `**Installed yaawn files changed:**`, and removed from the out-of-issue list. Nothing is reverted; an edit guard that undoes such edits waits until a flag shows the rule is not enough. If a snapshot fails, that session's check is skipped with a note; the lane never fails for it.

**Before a run.** `/yaawn-design`'s plan self-check flags any planned file on the list, so a plan that would change an installed yaawn file is caught before a lane fails on it. A plan step that still asks for such a change is blocked with "rework the plan".

**Verification.** One end-to-end test comes first: a stubbed repair reports a defect in `.yaawn/skills/yaawn-implement/SKILL.md`; the target fails with cause `yaawn-defect`, the next target in the lane still runs, and the result lists the defect and the To-unblock line. Unit tests then cover the list and matcher, the gate and its caps, the rule block in each writing session's prompt, detection, and both result sections.
