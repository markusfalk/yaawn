---
status: accepted
date: 2026-11-06
---

# Terminal input only from the interactive install script, TTY allowed

## Context and Problem Statement

`npx @yaawn/workflow` installs and uninstalls yaawn in consumer projects, and with `npx @yaawn/workflow metrics` it also prints a read-only report of the project's run-metrics log. The installer could accept terminal input in several ways: interactive prompts in a TTY, CLI flags evaluated headlessly, or piped stdin. The question is which of these install and uninstall support, and whether a read-only subcommand that takes no input is bound by the same rule.

## Considered Options

- Interactive-only for every command, `metrics` included: every run requires a TTY (stdin and stdout both being terminals)
- Interactive-only for install and uninstall; read-only subcommands such as `metrics` take no terminal input and run without a TTY
- Headless mode: CLI flags and piped stdin drive the install without prompts
- Config-file driven: a settings file answers the wizard's questions upfront

## Decision Outcome

Chosen option: "Interactive-only for install and uninstall; read-only subcommands such as `metrics` take no terminal input and run without a TTY", because the wizard's prompts stay the single source of user input for anything that changes the project, while a read-only report has no input to take and must also work when its output is piped or not a terminal. Install and uninstall still require a TTY — non-interactive runs and removed flags fail with an error instead of falling back to headless behavior.

### Consequences

- Good, because install and uninstall keep exactly one code path to test and document, and no flag surface that must be kept compatible.
- Good, because ambiguous piped input cannot silently install the wrong agent or settings.
- Good, because `metrics` works in a pipe or a non-TTY shell, printing without colors there.
- Bad, because install and uninstall cannot run in CI, scripts, or pipes; automation must be solved another way.
- Bad, because removed flags must keep erroring with a hint instead of being repurposed for non-interactive input.
- Bad, because the CLI now has two kinds of commands — interactive ones that need a TTY and read-only ones that do not — and each new subcommand must say which kind it is.
