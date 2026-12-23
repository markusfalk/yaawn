# Review: #209 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The change follows every LLM Plan step and design decision: vibeArgs passes the resolved effort as `--thinking` behind a plain-word guard, the defaults JSON and EFFORT_AGENTS move in lockstep, and tests pin resolution order, guard, tag, mid-run change, and the wizard. The installed Vibe lists `--thinking` with `max` among its levels. Good enough to ship; two small gaps remain.

## Findings

### 1. No decoder test pins that a defaults file without the `vibe` entry fails closed

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:2080`
- **What is wrong:** The diff removes the `unsupported agent` case, which pinned the old behaviour, and adds `vibe` to the remaining failing fixtures, but no case now proves the new requirement of Design Decision 11 (strict decoding: every effort agent, `vibe` included, must be present). The `missing agent` case holds only `claude`, so it fails because codex and antigravity are missing too: dropping `AGENT_VIBE` from `EFFORT_AGENTS` again would keep every decoder test green. The plain-word guard and wizard tests cover the payload side, but the installer's strict requirement for `vibe` stays unpinned. There is also no test like the one for codex at line 2030 that reads Vibe's bundled defaults from the package.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, add a `'missing vibe'` row to the fail-closed `it.each` with `claude`, `codex` and `antigravity` set to `allStages('high')` and no `vibe` key. Optionally add a test that `loadConfig(packageRoot).effortDefaults(packageRoot).vibe` equals `{ implement: 'high', summarize: 'medium', review: 'max', fix: 'high', verify: 'max' }`.

### 2. SKILL.md still calls Codex "the one exception" to unchecked effort values

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:205`
- **What is wrong:** The rewritten paragraph says "Effort values are not checked … Codex is the one exception", then adds that a Vibe effort must be a plain word that does not start with `-` (and Antigravity's check follows). The docs now describe the guard this change adds as something that does not exist. A reader who trusts "the one exception" would expect a flag-like Vibe effort to reach the CLI, when it really stops the session before launch (`vibeEffort` in `agent.ts:663`).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, replace "Codex is the one exception: it reads" with wording that names all the checked agents, e.g. "Codex, Vibe and Antigravity are the exceptions: Codex reads …".
