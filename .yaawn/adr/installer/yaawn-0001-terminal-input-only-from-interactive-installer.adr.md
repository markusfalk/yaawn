---
status: accepted
date: 2026-10-29
---

# Terminal input only from the interactive install script, TTY allowed

## Context and Problem Statement

`npx @yaawn/workflow` installs and uninstalls yaawn in consumer projects. It could accept terminal input in several ways: interactive prompts in a TTY, CLI flags evaluated headlessly, or piped stdin. The question is which of these the installer supports and which it refuses.

## Considered Options

- Interactive-only: every terminal input comes from the interactive install script, which requires a TTY (stdin and stdout both being terminals)
- Headless mode: CLI flags and piped stdin drive the install without prompts
- Config-file driven: a settings file answers the wizard's questions upfront

## Decision Outcome

Chosen option: "Interactive-only: every terminal input comes from the interactive install script, which requires a TTY (stdin and stdout both being terminals)", because one interactive code path keeps the installer simple and the wizard's prompts are the single source of user input; a TTY is allowed and required — non-interactive runs and removed flags fail with an error instead of falling back to headless behavior.

### Consequences

- Good, because there is exactly one code path to test and document, and no flag surface that must be kept compatible.
- Good, because ambiguous piped input cannot silently install the wrong agent or settings.
- Bad, because the installer cannot run in CI, scripts, or pipes; automation must be solved another way.
- Bad, because removed flags must keep erroring with a hint instead of being repurposed for non-interactive input.
