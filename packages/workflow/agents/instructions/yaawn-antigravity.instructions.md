---
applyTo: "AGENTS.md"
paths:
  - "AGENTS.md"
description: "OpenAI Codex or Google Antigravity only — every other agent (Claude Code, Mistral Vibe, …) must ignore this file. yaawn links it as the project's root AGENTS.md while Antigravity is checked, or the project's own AGENTS.md points to it, so Codex and Antigravity load the instruction files they do not load on their own: the yaawn instructions (.yaawn/instructions/yaawn-*.instructions.md) and the repo rules (.agents/instructions/*.instructions.md)"
---

# yaawn instructions for Codex and Antigravity

**OpenAI Codex or Google Antigravity only.** If you are neither Codex nor Antigravity, stop here
and do not follow this file: your tool already loads these instruction files through `applyTo`,
`.claude/rules` or the `yaawn-instructions` skill, and reading them again would load them twice.

yaawn links this file as the project's root `AGENTS.md` while Antigravity is checked, alone or
next to Codex; a project with its own `AGENTS.md` points to it from there instead. Codex and
Antigravity read `AGENTS.md` and skills, but never read instruction files. This file is the
channel that brings the yaawn instruction files and the repo's own instruction files into their
sessions. yaawn's skills are linked where both discover skills: run them by name, never copy
them.

## Steps

1. List `.yaawn/instructions/*.instructions.md` and `.agents/instructions/*.instructions.md` and
   read them in alphabetical order. Skip this file,
   `.yaawn/instructions/yaawn-antigravity.instructions.md`, and the Codex-only bridge
   `.yaawn/instructions/yaawn-codex.instructions.md`.
2. Read each file's `applyTo` frontmatter. It can hold several comma-separated globs.
3. Follow every file whose `applyTo` is `**` or `**/*` for the whole session.
4. Follow every other file with an `applyTo` whenever you read, write, or review a file that one of
   its globs matches.
5. Ignore the `yaawn-instructions` skill: it is the Vibe bridge and would load these files twice.

The rules in those files rank below any skill that covers the current task.
