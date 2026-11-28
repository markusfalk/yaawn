# Yaawn Workflow — Google Antigravity (agy) support: deep research & assessment

Date: 2026-11-28

Scope: could Google Antigravity be supported by yaawn as a fifth coding agent alongside
copilot, claude, vibe, and codex — (1) can Antigravity be set up to read yaawn's skills and
instructions, and (2) can it be configured to support yaawn's overnight (headless, per-worktree
lane) sessions. Sources: official docs at antigravity.google/docs (headless mode, CLI reference,
rules, agent skills, customization discovery, settings, modes, install/auth), the public
google-antigravity/antigravity-cli GitHub repo and issue tracker, Google AI Developers Forum
discussions, and the yaawn repo itself (`packages/workflow/agents/lib/yaawn-agents.ts`,
`cli/src/link/linker.ts`, `agents/skills/yaawn-implement/scripts/agent.ts`, `overnight.ts`,
`sessions.ts`, `lib/yaawn-processes.ts`, and `research/yaawn-codex-integration.md` as the
template for what an integration must cover). CLI facts are version-sensitive (docs current as
of 2026-11-27; agy ~1.5.x); flag-level claims should be re-verified against the installed binary
in a spike.

## Verdict

Feasible on both questions, and closer to a drop-in than Codex was.

1. **Skills/instructions: yes.** Antigravity reads the open Agent Skills standard from
   `<workspace-root>/.agents/skills/<name>/SKILL.md` (yaawn's exact SKILL.md format) and a root
   `AGENTS.md` (always on) in the workspace and every parent up to the repo root — on all
   surfaces (App, CLI `agy`, IDE extensions). Instructions need **no new `.agents/rules`
   setup**: the same `AGENTS.md` bridge yaawn uses for codex works, since Antigravity reads
   `AGENTS.md` natively and single-file symlinks load. One wrinkle: directory symlinks under
   `.agents/skills/` are ignored when the target is outside the workspace, but yaawn's links
   resolve inside the repo and are permitted on current agy (1.5.10/1.5.11); a
   `.agents/skills.json` manifest pointing at the real `.yaawn/skills` folder is the fallback.
2. **Overnight sessions: yes, natively.** The Antigravity CLI (`agy`, successor of Gemini CLI)
   has a first-class headless mode (`agy -p "prompt"`) built for CI/scripting: clean
   stdout/stderr split, `--output-format text|json|stream-json` (the `json` envelope and
   `stream-json` events carry `usage` token counts and a `conversation_id`),
   `--dangerously-skip-permissions`, `--model`, `--effort low|medium|high|xhigh|max`,
   `--print-timeout` (built-in watchdog), `--sandbox`, resume via `--continue`/`--conversation
   <id>`, and deterministic exit codes. yaawn spawns exactly this kind of per-stage,
   per-worktree process (`spawn(binary, args, { cwd: worktree, stdio: [...] })` in
   `sessions.ts`), so integration is the same shape as the codex lane: an `antigravityArgs()`
   in `agent.ts`, transcript + usage from stdout, `ps` comm `agy` in `yaawn-processes.ts`.
   Auth in headless mode uses cached OAuth credentials (fails fast with an auth error instead
   of hanging in CI); for servers, `GEMINI_API_KEY` + `modelProvider: gemini` or
   `AGY_ADC_AUTH=true` (Vertex ADC) work.

## 1. Reading yaawn's skills and instructions — yes

What Antigravity discovers (docs: rules, agent skills, customization discovery; all surfaces):

| yaawn payload | Antigravity location | Notes |
| --- | --- | --- |
| `skills/yaawn-*/SKILL.md` | `<workspace-root>/.agents/skills/<name>/SKILL.md` | Open agentskills.io standard, unmodified SKILL.md. CLI also reads parent folders up to the repo root — yaawn's per-issue worktrees are repo roots, so one workspace scope suffices. Global scope `~/.gemini/config/skills/` exists but is per-machine, wrong fit for per-project yaawn. |
| `instructions/yaawn-*.instructions.md` | `AGENTS.md` at the workspace root (always on, no frontmatter) — **no `.agents/rules/` needed** | Same bridge yaawn already uses for codex: the root `AGENTS.md` is linked to a small `yaawn-antigravity.instructions.md` (copy of `yaawn-codex.instructions.md`) that tells the agent to list and read `.yaawn/instructions/*.instructions.md` itself, applying each file's `applyTo` globs by hand. Antigravity reads `AGENTS.md` natively and single-file `AGENTS.md` symlinks are confirmed to load, so the codex-style file link works as-is. `.agents/rules/*.md` with `trigger: glob` would only be an optional native-rules optimization (frontmatter differs from `applyTo`, invalid triggers are silently discarded) — not required for parity with the codex lane. |
| (link mechanism) | `.agents/skills.json` / `.agents/rules.json` discovery manifests | Manifests add to the standard folders; `entries: [{ "path": ".yaawn/skills" }]` makes Antigravity scan the real folder one level deep, with `exclude`/`include_only` by name. Relative paths in a project manifest resolve from the folder containing `.agents/` (the workspace root). This avoids the symlink problem entirely. |

Caveats that matter for yaawn's symlink-based installer (`cli/src/link/linker.ts`):

- Directory symlinks under `.agents/skills/` are reported as silently ignored when the link
  target is **outside** the workspace: Google AI Developers Forum thread 206205 (Nov 27,
  2026, Antigravity 2.0 macOS — per-skill dir symlinks to a shared repo outside the project;
  physical copies work, and single-file `AGENTS.md` symlinks *do* load), vercel-labs/skills
  #633 (Mar 14, 2026, IDE global `~/.gemini/antigravity/skills/` ignores symlinked dirs).
  A differential probe against native agy 1.5.10/1.5.11 (botiverse/oar #976, Nov 19, 2026)
  shows realpath containment is enforced against the enclosing git root, but **symlinks whose
  target resolves inside the workspace are permitted** — which is exactly yaawn's layout
  (`.agents/skills/yaawn-x -> ../../.yaawn/skills/yaawn-x`). So yaawn's usual per-entry
  symlinks are expected to work on current agy; if a version regresses, fall back to a real
  `.agents/skills.json` manifest with `entries: [{ "path": ".yaawn/skills" }]`, which scans the
  real folder one level deep and involves no symlinks.
- `.agents/rules/` is a flat scan of immediate `.md` children only; nested files need a
  `rules.json` manifest entry. 24 KB per-file truncation and a 20,000-token aggregate budget
  for active `always_on` rules (largest files get demoted to on-demand pointers) — yaawn's
  per-glob instruction files are small, fine, but the `AGENTS.md` root file must stay lean.
- Layout overlap with codex: codex's layout already uses `.agents/skills` (entries) +
  `AGENTS.md` (file). Antigravity can share `AGENTS.md`, and `skills.json` + `.agents/skills/`
  can coexist, but `exclude` in a manifest hides matches in *every* location — the vibe bridge
  skill exclusion (`yaawn-instructions`) must be handled in both mechanisms.
- Headless mode does load workspace customizations (there are bug reports of workspace
  `.agents/hooks.json` executing in `agy -p` runs, antigravity-cli#1400), with a
  version-dependent regression on Windows 1.2.7 (#1052: `.agents/` never loaded). yaawn ships
  no `hooks.json`; pin a CLI version in preflight and verify skill/rule loading in a spike.
- The IDE/App surfaces read the same workspace files, so one install serves desktop and CLI.

## 2. Overnight (headless lane) support — yes, natively

What yaawn's overnight runs need (`agents/skills/yaawn-implement/scripts/overnight.ts`,
`parallel.ts`, `sessions.ts`, `agent.ts`): per issue, a git worktree; per stage, a spawned CLI
process with prompt, model, effort, auto-approve, transcript capture, usage capture, an
external session timeout, and leftover-process detection via `ps` comm.

| yaawn requirement | agy headless equivalent |
| --- | --- |
| Run one prompt, non-interactive, exit | `agy -p "<prompt>"` (aliases `--print`, `--prompt`); designed for CI/cron. Large prompts: `--input-format text\|stream-json` reads prompts on stdin (arg-length safe), or pipe into `-p`-less print mode. |
| Working directory = lane worktree | spawn with `cwd` = worktree (what `sessions.ts` already does); no `--cd` flag needed. Rules/skills load from "the folder where you start agy" up to the repo root. |
| Transcript | stdout is only the response; diagnostics on stderr. `--output-format stream-json` gives NDJSON events (init/step_update/result, tool calls with output) → `transcriptFromStdout: true`, same as claude/vibe. |
| Usage/metrics | `--output-format json` envelope has `usage: {input_tokens, output_tokens, thinking_tokens, cache_read_tokens, total_tokens}` plus `status`, `duration_seconds`, `num_turns`, `conversation_id`; `stream-json` emits the same per step. Parse from stdout — no usage-file plumbing needed. |
| Model / effort per stage | `--model <slug>` (`agy models` lists them) and `--effort low|medium|high|xhigh|max`. yaawn's effort values (`high`, `medium` in `yaawn-effort-defaults.json`) are a subset — compatible. Model slugs for `yaawn-model-defaults.json` come from `agy models`. |
| Auto-approve, unattended | `--dangerously-skip-permissions` (auto-approves all tool permission requests). Alternative: `--mode auto` + `--sandbox` (terminal sandbox; auto mode not available for business/enterprise accounts, and in headless it warns and falls back to default mode if the sandbox is unavailable — so `--dangerously-skip-permissions` is the reliable lane flag). In headless, approvals that can't be obtained soft-fail rather than hang. |
| Session timeout | `--print-timeout 15m` built in (0 = no limit); yaawn's own `sessionTimeoutMinutes` watchdog (default 120) still applies on top — belt and suspenders. |
| Kill/retry resume | `--continue` / `-c` (last conversation) or `--conversation <id>` (id from a previous run's envelope). Conversations persist under `~/.gemini/antigravity-cli/brain/<uuid>/` (transcript.jsonl). |
| Exit code contract | 0 on SUCCESS; non-zero with the reason on stderr (and `status: ERROR` in json modes) — maps onto yaawn's run-result handling. |
| Leftover process detection | `ps -eo pid=,comm=` matches comm `agy` (same mechanism as `yaawn-processes.ts` uses per agent binary; codex needed a release-binary pattern, agy's comm is just `agy`). |
| Auth headless | Cached OAuth credentials; in a terminal-less environment an unauthenticated run exits with an `authentication required` error instead of hanging (good fail-closed for overnight). Server/CI: `GEMINI_API_KEY` with `modelProvider: "gemini"` in `~/.gemini/antigravity-cli/settings.json`, or `AGY_ADC_AUTH=true` (+ `GOOGLE_CLOUD_QUOTA_PROJECT`/`GOOGLE_CLOUD_LOCATION`) for Vertex ADC. |
| gh CLI / shell-outs | The agent's `run_command` tool runs shell commands; with `--dangerously-skip-permissions` `gh` calls run unattended (yaawn lanes shell out to `gh` for issues/PRs). `--sandbox` restricts the terminal sandbox if wanted. |
| Preflight | `agentToolFailure(agent)` in `preflight.ts` probes the binary on PATH; add an `agy` probe (binary presence + a cheap `agy -p` smoke or version print — note: no `--version` flag is documented in the CLI reference flag table; verify `agy --version` in the spike, else probe via `agy models`). |

Restrictions and problems (ranked):

1. **Symlink discovery of skills** is unreliable only for targets *outside* the workspace;
   yaawn's in-workspace links are permitted on agy 1.5.10/1.5.11 (oar #976). Keep the
   per-entry symlinks, with the `skills.json` manifest as fallback if users report misses.
2. **Version churn and version-dependent bugs** (Windows 1.2.7 not loading `.agents/` at all,
   #1052; hooks executing in headless, #1400) → pin a minimum agy version in preflight.
3. **Instructions go through the `AGENTS.md` bridge** (like codex), not `.agents/rules` —
   no frontmatter translation needed; only a new `yaawn-antigravity.instructions.md` header
   variant. Note the root `AGENTS.md` path is shared with the codex layout.
4. **Parallel lanes share `~/.gemini/antigravity-cli/`** (per-conversation uuid dirs, unlike
   codex's shared SQLite) — likely fine, but parallel-lane concurrency needs a spike check.
5. **Auth model**: overnight on a dev machine works off cached OAuth; a truly headless server
   needs `GEMINI_API_KEY`/ADC. Personal Google accounts only for some modes (auto mode is
   unavailable for business/enterprise accounts) — irrelevant when using
   `--dangerously-skip-permissions`.
6. **Quotas**: Google AI Pro/Ultra plans have rolling 5h/weekly caps (the CLI even has a
   `/usage` command); parallel overnight lanes can exhaust them — same class of problem as
   codex rate limits; budget alerts or API-key billing needed.
7. **Security**: `--dangerously-skip-permissions` also bypasses permission hooks on some
   versions, and headless runs execute workspace `.agents/hooks.json` (#1400). yaawn ships no
   hooks.json and its never-commit rule is instruction-level, so this is acceptable, but a
   deny rule for `git push` in the lane prompt/settings is a cheap hardening.
8. **Naming collision**: yaawn removed its own `--agent` flag; agy has its own `--agent`
   flag (custom agents) — no conflict, since yaawn passes args to the spawned binary, not to
   itself. `AGENTS.md` at the workspace root is shared with the codex layout — coordinate so
   one file link serves both.

## Decisions (2026-11-28)

- **Symlinks first.** Keep yaawn's standard per-entry symlinks: `.agents/skills/yaawn-*` →
  `.yaawn/skills/yaawn-*` plus the `AGENTS.md` file link (shared with the codex layout). In-workspace
  symlink targets are permitted on agy 1.5.10/1.5.11 (oar #976), so no new link concept is added.
- **No `.agents/rules/`.** Instructions go through the `AGENTS.md` bridge
  (`yaawn-antigravity.instructions.md`, like `yaawn-codex.instructions.md`), not a rules folder:
  Antigravity's `.agents/rules/*.md` silently discards files whose frontmatter lacks a valid
  `trigger`, and yaawn's instruction files use `applyTo` — translating would be a new payload
  concept for no gain over the bridge. (The existing "rules folder" link is Claude-specific:
  `.claude/rules/yaawn`.) The `.agents/skills.json` manifest is kept only as a fallback if
  users report symlinked skills not discovered on some version.
- **Experimental release, no spike.** Ship and collect user reports (watch-list below).

## Suggested next step

No spike: ship Antigravity support as an **experimental** release and let users report
problems. Watch-list for user reports: (a) whether per-entry `.agents/skills` symlinks into
`.yaawn/skills` are discovered in the installed agy/App version (fallback: `.agents/skills.json`
manifest → `.yaawn/skills`), (b) workspace customizations loading in headless `-p` runs on all
OSes (#1052 regression), (c) `--output-format json`/`stream-json` usage parsing for metrics,
(d) `ps` comm detection and `--conversation` resume after a kill, (e) parallel lanes sharing
`~/.gemini/antigravity-cli`, (f) cached-OAuth vs `GEMINI_API_KEY`/ADC auth on headless hosts.
Implementation: add `"antigravity"` to `agentNames` in `yaawn-agents.ts`, an
`AGENT_ANTIGRAVITY` layout in `linker.ts` (`.agents/skills` entries + `AGENTS.md` file link,
sharing the codex paths), `antigravityArgs()` in `agent.ts`, model/effort defaults, and usage
parsing in `yaawn-tokens.ts`.

## Key sources

- Headless mode (flags, output formats, exit codes, resume, stdin streaming): https://antigravity.google/docs/cli/headless/
- CLI reference (startup flags `--mode`, `--model`, `-p`, `--output-format`, `--print-timeout`; settings keys): https://antigravity.google/docs/cli/reference/
- Rules (locations, triggers, frontmatter, limits, rules.json): https://antigravity.google/docs/rules/
- Agent skills (SKILL.md standard, `.agents/skills`, CLI/global locations): https://antigravity.google/docs/skills/
- Customization discovery (manifests `skills.json`/`rules.json`, `entries`/`inherits`/`exclude`, path resolution): https://antigravity.google/docs/customization-discovery/
- Execution modes / sandbox (auto vs default in headless): https://antigravity.google/docs/cli/modes/
- Auth incl. headless/CI (cached creds, GEMINI_API_KEY, AGY_ADC_AUTH): https://antigravity.google/docs/install/
- CLI repo & issues: https://github.com/google-antigravity/antigravity-cli (#78 API-key headless, #1052 `.agents/` not loaded on Windows 1.2.7, #1400 hooks in headless)
- Symlink discovery caveats: https://discuss.ai.google.dev/t/workspace-skills-under-agents-skills-are-not-discovered-when-using-directory-symlinks-antigravity-2-0-macos/206205, https://github.com/botiverse/oar/issues/976
- Session storage: `~/.gemini/antigravity-cli/brain/<uuid>/…transcript.jsonl` (per Medium/Google Cloud tutorial series and sessions-viewer docs)
- yaawn side: `packages/workflow/agents/lib/yaawn-agents.ts`, `packages/workflow/cli/src/link/linker.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/{agent.ts,overnight.ts,sessions.ts,preflight.ts}`, `packages/workflow/agents/lib/yaawn-processes.ts`, `research/yaawn-codex-integration.md`
