Think of this change as adding three new rulebooks to a starter kit, plus one small fix to the kit's packing logic.

#### What gets built

Three new instruction files are written, one per language: `yaawn-accessibility.html.instructions.md`, `yaawn-accessibility.css.instructions.md`, and `yaawn-accessibility.javascript.instructions.md`. An instruction file is a markdown document that tells an AI agent how to write code on one topic. Each file is organized by the areas of the A11Y Project checklist (a rulebook for building accessible websites) and links that checklist as its source. The HTML file holds markup rules, like alternative text for images and labels for form inputs. The CSS file holds presentation rules, like color contrast and touch-target sizes. The JavaScript file holds behavior rules, like keyboard support and focus management.

Every file is written twice. The working copy lives in `.agents/instructions/`. The published copy lives in `packages/agent-skills/agents/instructions/`. A repo rule says both copies must stay byte-identical, so a `diff -r` check proves it.

#### The installer fix

The installer is the program that copies the starter kit into a user's project. During setup, users pick languages. A file tagged with a language is only installed when that language is picked. Until now, picking TypeScript did not install JavaScript-tagged files. That is wrong, because JavaScript is a subset of TypeScript — a TypeScript project still needs the JavaScript rules. The fix has three parts:

- `packages/agent-skills/config/settings.json` gains a `languageImplications` key: picking `ts` or `typescript` also installs files tagged `js` or `javascript`. One direction only — picking JavaScript does not install TypeScript files.
- `packages/agent-skills/cli/internal/config/settings.go` reads and checks the new key.
- `packages/agent-skills/cli/internal/sync/plan.go` expands the picked languages when it plans the install, so the JavaScript files ride along with TypeScript.

Go tests in `packages/agent-skills/cli/internal/sync/sync_test.go` prove the new behavior.

#### The small extras

- `index.html` gets three new cards in the "Instructions & output styles" grid, and the intro count goes from "seven instructions" to "ten instructions". `styles.css` needs no change.
- `.yaawn/yaawn-project-glossary.md` gains one term, "Language-tagged instruction". The identical copy in `packages/agent-skills/yaawn/yaawn-project-glossary.md` gains it too.
- `.yaawn/yaawn-verification-commands.md` gains one bullet, `` `cd packages/agent-skills/cli && go test ./...` ``, so the Go tests run as part of every verification. The copy shipped to consumer projects stays unchanged, because consumer projects have no Go code to test.

#### How it ships

The change ships directly, with no feature flag. The repo has no feature-flag mechanism, and this is mostly a content change. If something goes wrong, the fix is a revert.

#### Overview

```mermaid
flowchart TD
    Checklist[A11Y Project checklist] --> Files[Three instruction files: HTML, CSS, JavaScript]
    Files --> Working[.agents/instructions/]
    Files --> Package[packages/agent-skills/agents/instructions/]
    Package --> Installer[Installer copies them into consumer projects]
    Settings[settings.json: languageImplications] --> Installer
    Installer -->|TypeScript picked also installs JavaScript files| Project[Consumer project]
    Files --> Website[index.html: three new cards, count seven to ten]
```
