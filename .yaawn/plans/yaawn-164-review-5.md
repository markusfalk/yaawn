# Review: #164 — chunk 5 of 17

## Verdict

blocking: 3
findings: 3

The classifier can misidentify declared and undeclared tools, causing lanes to stop or spend repair sessions contrary to the plan.

## Findings

### 1. Workspace manifests beyond two levels are ignored

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:443`
- **What is wrong:** The plan's cause check treats a tool as outside only when no project manifest or lockfile declares it. A workspace at `packages/group/app/package.json` is never searched, so a missing tool declared there is reported as undeclared and the lane stops instead of repairing its installation. The same false conclusion occurs when the 200-file or 8 MiB caps omit the declaration.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, search project manifests throughout the workspace and treat incomplete or failed searches as unknown rather than proof that the tool is undeclared.

### 2. A script reference is mistaken for a tool declaration

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:433`
- **What is wrong:** The whole-token search counts any occurrence in a manifest as a declaration. For example, `package.json` containing `"scripts": { "test": "foo" }` but no dependency on `foo` makes a missing `foo` look declared. The plan requires an undeclared tool to end the lane without repair, but this case instead enters the repair loop.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, distinguish dependency or tool declarations from script references and other unrelated manifest text when deciding whether the tool is declared.

### 3. Codex disk errors are discarded before classification

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:246`
- **What is wrong:** All Codex stderr lines without an uppercase `ERROR:` prefix are discarded before the full-disk check. A failed session reporting `Error: ENOSPC: no space left on device` therefore receives no full-disk classification when the free-space probe is unavailable or still reports at least 1 GiB, despite the plan explicitly requiring ENOSPC to end the lane as an outside cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, retain reliable disk-full evidence from Codex stderr for the disk check while keeping transcript text separate from agent-specific login and outage signals.
