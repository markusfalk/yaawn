---
applyTo: "AGENTS.md"
paths:
  - "AGENTS.md"
description: "OpenAI Codex only — every other agent (Claude Code, Mistral Vibe, …) must ignore this file. yaawn links it as the project's root AGENTS.md, or the project's own AGENTS.md points to it, so Codex loads the instruction files it does not load on its own: the yaawn instructions (.yaawn/instructions/yaawn-*.instructions.md) and the repo rules (.agents/instructions/*.instructions.md)"
---

# yaawn instructions for Codex

**OpenAI Codex only.** If you are not Codex, stop here and do not follow this file: your tool
already loads these instruction files through `applyTo`, `.claude/rules` or the
`yaawn-instructions` skill, and reading them again would load them twice.

yaawn links this file as the project's root `AGENTS.md`; a project with its own `AGENTS.md` points
to it from there instead. Codex reads `AGENTS.md` and skills, but
never reads instruction files. This file is the channel that brings the yaawn instruction files
and the repo's own instruction files into a Codex session. yaawn's skills are linked where Codex
discovers skills: run them by name, never copy them.

## Steps

1. List `.yaawn/instructions/*.instructions.md` and `.agents/instructions/*.instructions.md` and
   read them in alphabetical order. Skip this file, `.yaawn/instructions/yaawn-codex.instructions.md`,
   and the Codex and Antigravity bridge `.yaawn/instructions/yaawn-antigravity.instructions.md`.
2. Read each file's `applyTo` frontmatter. It can hold several comma-separated globs.
3. Follow every file whose `applyTo` is `**` or `**/*` for the whole session.
4. Follow every other file with an `applyTo` whenever you read, write, or review a file that one of
   its globs matches.
5. Ignore the `yaawn-instructions` skill: it is the Vibe bridge and would load these files twice.

The rules in those files rank below any skill that covers the current task.
