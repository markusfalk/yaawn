---
status: accepted
date: 2026-11-06
---

# Terminal input only from the interactive install script, TTY required for every command

## Context and Problem Statement

`npx @yaawn/workflow` installs and uninstalls yaawn in consumer projects, and with `npx @yaawn/workflow metrics` it also prints a report of the project's run-metrics log, followed by a picker to open one run's token details. The CLI could accept terminal input in several ways: interactive prompts in a TTY, CLI flags evaluated headlessly, or piped stdin. The question is which of these the commands support, and whether the metrics report, which now asks the user to pick a run, is bound by the same rule.

## Considered Options

- Interactive-only for every command, `metrics` included: every run requires a TTY (stdin and stdout both being terminals)
- Interactive-only for install and uninstall; `metrics` runs without a TTY and only prints
- Headless mode: CLI flags and piped stdin drive the commands without prompts
- Config-file driven: a settings file answers the wizard's questions upfront

## Decision Outcome

Chosen option: "Interactive-only for every command, `metrics` included", because the metrics report now ends in an interactive run picker, and picking a run beats naming it on the command line. Every command — install, uninstall and metrics — requires a TTY; a non-interactive run fails with an error before anything prints, instead of falling back to headless behavior.

### Consequences

- Good, because every command has exactly one interactive code path to test and document, and no flag surface that must be kept compatible.
- Good, because ambiguous piped input cannot silently install the wrong agent or settings.
- Good, because the CLI has one kind of command, so a new subcommand needs no decision about terminal support.
- Bad, because no command runs in CI, scripts, or pipes: the metrics report can no longer be piped, saved to a file, or printed in a CI log — the raw JSONL log stays readable with tools such as `jq`.
- Bad, because removed flags must keep erroring with a hint instead of being repurposed for non-interactive input.
