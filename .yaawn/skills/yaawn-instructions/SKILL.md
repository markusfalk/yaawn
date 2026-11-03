---
name: yaawn-instructions
description: 'Mistral Vibe only — every other agent (Claude Code, GitHub Copilot, Codex, …) must ignore this skill. In Vibe, read before any task in this repository — before answering, planning, writing, reviewing, or changing any file. Loads the instruction files Vibe does not load on its own: the yaawn instructions (.yaawn/instructions/yaawn-*.instructions.md) and the repo rules (.agents/instructions/*.instructions.md) '
user-invocable: false
---

# yaawn instructions

**Mistral Vibe only.** If you are not Mistral Vibe, stop here and do not follow this skill: your
tool already loads these instruction files through `applyTo` or `.claude/rules`, and reading them
again would load them twice.

Vibe loads `AGENTS.md` and skills, but never reads instruction files. This skill is the channel that
brings the yaawn instruction files and the repo's own instruction files into a Vibe session.

## Steps

1. List `.yaawn/instructions/*.instructions.md` and `.agents/instructions/*.instructions.md` and
   read them in alphabetical order.
2. Read each file's `applyTo` frontmatter. It can hold several comma-separated globs.
3. Follow every file whose `applyTo` is `**` or `**/*` for the whole session.
4. Follow every other file with an `applyTo` whenever you read, write, or review a file that one of
   its globs matches.

The rules in those files rank below `AGENTS.md` and below any skill that covers the current task.
