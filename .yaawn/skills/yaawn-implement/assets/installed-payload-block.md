## Installed yaawn files

yaawn's install wrote these files and links into the project, and the next `yaawn update` overwrites them. Each entry also covers everything below it, and `*` matches any characters, `/` included:

<installed-paths>

- Never edit, replace, or delete a file or link on this list — not even when it seems to cause the failure, a failing check, or a finding. The next update throws such a change away, and the real defect in yaawn is never reported.
- The team's own yaawn files stay editable: the plans, metrics, ADRs, and roles under `.yaawn/`, the settings, the definition of done, the project glossary, and the team's own instructions. The verification commands file `.yaawn/yaawn-verification-commands.md` keeps the rule this prompt already gives it.

### A cause in an installed yaawn file

When the cause lies in a file on the list, leave the file as it is and report it as a yaawn defect — one line per file, the symptom in one line of at most 200 characters:

- **Implement session or fix pass** — no "Repair" section in this prompt: leave the step or fix-step unchecked and add the indented note `yaawn defect: <file> — <symptom>` under it. This is the one exception to keeping your step working until it is done: the repair session after you decides how the run goes on.
- **Repair session** — a "Repair" section in this prompt: when the plan step, a fix-step of a blocking finding, or the failing command cannot pass without changing the file, write the verdict status `outside: yaawn defect` with one `yaawn-defect: <file> — <symptom>` line per defect. When only a fix-step of a non-blocking finding needs the file, check that fix-step with the note `not applied — yaawn defect`, write the status `repaired`, and still add the `yaawn-defect:` line, so the defect reaches the run result.
- **Conflict session** — settle a conflict in a file on the list as the conflict prompt says: keep the default branch's version.

The run counts a `yaawn-defect:` line only when its file is on the list. Never name a file off the list: the run drops that line, and `outside: yaawn defect` without a counted line blocks the step like any step that cannot pass.

### A plan step that changes an installed yaawn file

A plan step that asks to change a file on the list cannot pass as planned: never make the change. A repair session writes the verdict status `blocked: the plan step changes the installed yaawn file <file> — rework the plan`; an implement session or fix pass leaves the step unchecked with that same note.
