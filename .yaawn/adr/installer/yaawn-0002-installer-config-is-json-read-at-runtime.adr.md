---
status: accepted
date: 2026-10-31
---

# Installer config is JSON files read at runtime

## Context and Problem Statement

The `@yaawn/workflow` installer needs configuration: the wizard steps and every user-facing message (`config/wizard.json`), branding and install behavior such as sync targets, renames, and language implications (`config/settings.json`), and which bundled directories sync to which project targets (`config/install-tasks.json`). As documented in `packages/workflow/README.md`, the question is where this configuration lives and when it is read.

## Considered Options

- Config hardcoded in the TypeScript source: type-safe, but every message or target change requires a rebuild
- JSON files in `config/` read at every start and validated strictly on load, failing closed with exit code 1 on any unknown key, missing field, or path escape
- Config fetched from a remote source at runtime: flexible, but adds a network dependency and a trust surface to the installer

## Decision Outcome

Chosen option: "JSON files in `config/` read at every start and validated strictly on load", because editing wizard steps, messages, or sync targets then needs no rebuild, and strict validation stops the command with exit code 1 — naming the file and field — before anything is written to the consumer project.

### Consequences

- Good, because installer behavior is data: messages and sync targets can be edited without recompiling `dist/`.
- Good, because invalid config fails closed — nothing is written when validation fails.
- Bad, because there is no compile-time checking of the JSON; every run pays the validation cost and typos surface only at load time.
