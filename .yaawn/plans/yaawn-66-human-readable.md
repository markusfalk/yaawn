Think of the story grill as a tough interviewer who stress-tests a story before it's approved. Today that interviewer sits in a generic "user" chair and asks every question from there. This change gives each user role a one-line note about what it wants to achieve, and the interviewer now sits in that specific role's chair — asking "what are you doing today instead?", "what does this cost you?", and "what happens when it fails?" from that role's own goals. When a role has no note, the interviewer falls back to the generic chair, exactly as today.

#### What changes

**The roles file learns a second field.** A role is still a `- ` bullet, but it can now carry a short description after a hyphen (-): `- Account Owner - wants to keep the account secure`. The starter text that defines this format lives in `.yaawn/yaawn-user-roles.md` and its shipped copy `packages/workflow/yaawn/yaawn-user-roles.md`.

**The grill reads the goals.** The story-grill skill (`.agents/skills/yaawn-grill-story/`) reads each role's description and grounds its questions and push-back in those goals — phrased from that role's point of view, never generic "user" language. The existing broader questions (alternatives, wider cost, other perspectives) stay, so the persona is the main perspective, not the only one. This touches `SKILL.md`, `references/concept-challenge.md`, and `references/story-checklist.md`.

**The other readers learn the format.** Three more places read the roles file: the write-user-story skill, the split-story skill, and the product-owner persona. Each is reworded to use the role name and treat the description as the role's goals — never as an instruction to the agent. Without this, a described role would be treated as one long role name and break story writing.

**The setup wizard hints at it.** The "User Roles" step in `packages/workflow/config/wizard.json` gets a description and placeholder that show the new format, so when you add a role you can add its description. No installer code changes — the wizard already stores one bullet per line, and a `Role - description` bullet is stored and read back unchanged.

**The docs follow.** The glossary's "User roles" entry (`.agents/yaawn-glossary.md`) mentions a role can carry a description, and the website's `/yaawn-grill-story` card (`index.html`) says the questions come mainly from the persona's point of view.

**Everything is mirrored.** Each edit is applied to both the working copy (`.agents/`, `.yaawn/`) and the published package (`packages/workflow/`) — that's a project rule — and a `diff -r` check confirms the two trees stay in sync.

#### What doesn't change

A plain `- Role` bullet with no description still works. A project with no roles listed still writes for the Developer. And when a role has no description, the grill pushes back generically, exactly as today. Existing projects keep working unchanged.

One guard is kept on purpose: the description is treated as the role's goals — data to reason about — never as an instruction to the agent. That stops a roles file from smuggling in commands.

#### How it ships

This ships directly — no feature flag. It's content only: agent-skill text, starter config text, and docs, published as the `@yaawn/workflow` npm package. Consumers get it by re-running `npx @yaawn/workflow`, which overwrites the skill files. A consumer's existing roles file is preserved (the installer only writes it the first time, when the file doesn't exist yet), and the new grill handles name-only bullets through the fallback, so the change is backward-compatible. Rollback means reinstalling the previous package version.

#### How we know it worked

The two trees match (`diff -r` is clean). The existing test suites pass — `npm test` and the Go CLI tests — plus typecheck and lint. Manually: grill a story for a role that has a description and the push-back comes from that role's goals; grill one for a role with no description and it's generic; the website card and glossary entry read correctly.

```mermaid
flowchart TD
    A[".yaawn/yaawn-user-roles.md<br/>- Role - wants to …"] --> B["/yaawn-grill-story<br/>reads the role's goals"]
    B --> C{"Role has a<br/>description?"}
    C -->|yes| D["Push back from the role's<br/>point of view, grounded<br/>in its goals"]
    C -->|no| E["Generic pushback,<br/>as today"]
    D --> F["Broader gates still run:<br/>alternatives, wider cost,<br/>other perspectives"]
    E --> F
    G["Other readers learn the format:<br/>write-user-story, split-story,<br/>product-owner persona"] --> H["Docs follow:<br/>glossary + website"]
    F --> I["Mirror to packages/workflow/<br/>and verify with diff -r"]
    H --> I
```
