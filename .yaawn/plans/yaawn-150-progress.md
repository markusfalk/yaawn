# Progress: #150 — Vibe desktop app does not list yaawn skills after install

## Steps

- [x] Step 1 — LAYOUT[AGENT_VIBE] got the `.vibe/skills` folder group (→ `../.yaawn/skills`); install.ts lost the whole Vibe `skill_paths` branch (add on select and remove on deselect) plus its imports and `vibeEntry`
  - link.test.ts: the old config-based "linkAgents: Vibe" block (it.each TOML cases, symlinked-config skip) was replaced by the one new link test; `VIBE_ONLY` const removed
  - link.test.ts "linkAgents: selection": deselect test now expects `.vibe/skills` LINK_REMOVED; "keeps the other keys when Vibe is deselected" became "leaves a legacy config untouched when Vibe is deselected" (install no longer touches config.toml at all)
  - known still-red until step 3/4: link.test.ts "findInstalledLinks, linkedAgents and removeLink > find and remove only yaawn's links and skill_paths entry" (expects a KIND_CONFIG entry from uninstall.ts) and the CLI tests in run-install/run-uninstall/wizard that expect config.toml — vibe.ts / vibe-skill-paths.ts / toml-scan.ts are still on disk, now only used by uninstall.ts and index.ts exports
  - security: the link goes through the existing Linker (contained paths, never writes through a foreign link, a non-own `.vibe/skills` is skipped) — no new file-system surface
  - tests were not run beyond the red-first run (session rule); the green run is left to the verify stage
  - red confirmed: link.test.ts#linkAgents: Vibe > links the whole skills folder and writes no config failed with `results.get(".vibe/skills")` undefined (no Vibe link created)
- [x] Step 2 — `countLinkFailures` (types.ts) skips warn-only links: new exported `VIBE_SKILLS_LINK = ".vibe/skills"` in `WARN_ONLY_LINKS`; linker LAYOUT uses the constant; the skipped/failed result keeps its report line + `ln -s ../.yaawn/skills .vibe/skills` (report code unchanged, it already warns with `manualCommand`)
  - exclusion is by exact result path, not a new LinkResult field — the Linker already records the path, and one shared constant keeps LAYOUT and the rule in sync; install.ts (link) needed no change, cli/install.ts still throws `LinksFailedError` only for counted failures
  - side effect, by design of the path rule: a failed removal of `.vibe/skills` on deselect (`rm .vibe/skills` manual command) also only warns instead of failing the install
  - link.test.ts "linkAgents: Vibe": added "skips a real .vibe/skills folder with its ln -s command" (already passed — documents the existing report line), "does not count a skipped Vibe link as a link failure" (the red one), "still counts a skipped link of another agent next to a skipped Vibe link"
  - security: no new file-system surface; the warn-only list is a fixed constant, matched exactly against linker-produced paths
  - red confirmed: link.test.ts#linkAgents: Vibe > does not count a skipped Vibe link as a link failure failed with countLinkFailures = 1 (expected 0) — the skipped `.vibe/skills` link was still counted
- [x] Step 3 — uninstall/deselect find and remove only links (no KIND_CONFIG entry); deleted vibe.ts, vibe-skill-paths.ts, toml-scan.ts, ConfigTooLargeError, KIND_CONFIG (LinkKind is now only `symlink`), the index exports, the config branches in install-report.ts / cli/uninstall.ts, and the config* + uninstallConfigEntry message keys
  - `decodeMessages` rejects unknown keys, so the same six keys were also deleted from `packages/workflow/config/wizard.json` (not payload — no `sync:self` needed); `uninstallConfigEntry` was dead once cli/uninstall.ts lost its KIND_CONFIG display, so it went too
  - install-report.ts: `linkTemplates()` became pointless with one kind — inlined to `this.messages.link*`; cli/uninstall.ts shows `entry.path` directly
  - wizard.json `help` text updated: Vibe gets the `.vibe/skills` link (no more skill_paths), and a `.vibe/skills` link that cannot be created only warns — README is still step 5
  - link.test.ts: `VIBE_CONFIG`/`KIND_CONFIG` imports replaced by a local `VIBE_CONFIG = ".vibe/config.toml"` const for the legacy-file tests; "find and remove only yaawn's links and skill_paths entry" renamed to "find and remove only yaawn's links" and now expects the `.vibe/skills` symlink entry
  - the deletions were briefly staged by a stray `git rm --cached`; the index entries were put back with `git update-index --cacheinfo` (HEAD blobs) so the change is working-tree only
  - still red until step 4: run-install.test.ts (line ~643 expects a skill_paths config), run-uninstall.test.ts and wizard.test.ts config.toml expectations; no typecheck/tests run beyond red-first (session rule)
  - security: removal path unchanged (isSafeRelative → managingAgent → Linker.removeOwn, failures collected per entry); the TOML read/write surface is gone entirely
  - red confirmed: link.test.ts#findInstalledLinks, linkedAgents and removeLink > removes only the Vibe link and leaves a legacy skill_paths entry untouched failed with an extra `{ kind: "config", path: ".vibe/config.toml" }` entry from findInstalledLinks (legacy skill_paths entry still found for removal)
- [x] Step 4 — CLI tests switched to the `.vibe/skills` link: run-install.test.ts (fresh Vibe install links `.vibe/skills` → `../.yaawn/skills` and writes no `config.toml`; re-run keeps the link; deselecting Vibe removes the link and leaves a legacy `config.toml` byte-identical; the all-agents re-run expects the Vibe link instead of `config.toml`), run-uninstall.test.ts (Vibe uninstall removes `.vibe/skills`, legacy `config.toml` with a `skill_paths` entry stays untouched)
  - wizard.test.ts needed no change: `linkedAgents` is a plain `build()` input there and has no config.toml expectation — the link-based detection lives in link/uninstall.ts (already covered by link.test.ts in step 3)
  - pruning an empty `.vibe` on uninstall stays covered by the existing `it.each([AGENT_COPILOT, AGENT_CLAUDE, AGENT_VIBE])` "removes the %s links and the settings file" test (expects `.vibe` removed)
  - deselect test uses the same "check every agent but Vibe" checkbox script as "links every checked agent and saves the stage agents"
  - no red-first line: this step writes no production code — the behaviour came from steps 1–3, so the new tests are expected to pass on first run; tests were not run (session rule), the green run is left to the verify stage
  - security: test-only change, no new file-system or input surface
- [x] Step 5 — packages/workflow/README.md describes the link-based Vibe layout: tree shows `.vibe/skills → ../.yaawn/skills` [Vibe], "who reads what" cell is the `.vibe/skills` link, Vibe bullet rewritten (link for CLI + desktop app, config.toml never written, legacy `skill_paths` entry left as is, taken/failed link warns with `ln -s ../.yaawn/skills .vibe/skills`), uninstall/deselect bullets remove only the link, Windows limitation drops the `skill_paths` fallback
  - also adjusted two linking rules the change made false: `.vibe/` joined the "missing parent folder" list, the taken-path rule notes the `.vibe/skills` exception (warns instead of exit code 1); `.vibe/config.toml` added to the "yaawn never edits or deletes" list
  - Windows limitation now names all four agents (Codex links were also missing from the old wording)
  - not touched: `index.html` (website, synced by the `/publish` skill) and `research/*.md` still mention `skill_paths` — see manual checks; README is not payload, so no `sync:self`
  - docs-only step: no test, no red-first line; security: no code change
- [x] Fix 1 — Preserve Vibe links pointing elsewhere inside .yaawn — linker.ts: new `LinkGroup.pinsTarget` (true only for the Vibe group); `stateOf` → `isOwnLink` treats a pinned link as own only when it resolves (via readlink, never followed) exactly to `.yaawn/skills`, so another `.yaawn` target is foreign: skipped on install (warn-only line), not listed by `installed`/`findInstalledLinks`, not removed on deselect/uninstall; other agents' ownership unchanged; link.test.ts covers install, deselect, findInstalledLinks and removeLinks with `../.yaawn/custom-skills`; security: fails closed (unreadable link = foreign)
- [x] Fix 2 — Count failed Vibe link removals — types.ts: required `LinkResult.action` (`create`/`remove`, exported `LINK_ACTION_*` + `LinkAction` via index.ts); linker `record()` sets create, `removeRecorded` sets remove; `countLinkFailures` excludes only a skipped/failed `.vibe/skills` *creation*, so a failed removal on deselect fails the install again (supersedes the step-2 side-effect note); link.test.ts adds removal-action and count tests (hand-built results — a real unlink failure is unreliable when tests run as root)

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — no graphical UI changes; the CLI install report gains a warning line for a skipped/failed `.vibe/skills` link: run `yaawn install` with Vibe selected and confirm the Vibe CLI and the Vibe desktop app both list the yaawn skills
- `index.html` lines ~2470 and ~2812 still show `.vibe/config.toml` with `skill_paths = [".yaawn/skills"]` — out of this plan's file list; the next `/publish` run syncs the website with the README

## Verification fixes

- verify-fix-1 — `npm test` — own — the two Vibe re-run tests added in step 4 ran the CLI a second time on an installed project without answering the mode question, so the CLI exited 1 with "unexpected mode question"; no production code changed (asking the mode on an installed project is intended and covered by "asks for the mode when yaawn is installed and installs again"); changed tests: packages/workflow/cli/src/cli/run-install.test.ts — "keeps the Vibe skills link on a re-run" and "removes the Vibe skills link and leaves a legacy config untouched when Vibe is deselected" now pass `mode: MODE_INSTALL` on the second run, like every other re-run test; assertions unchanged
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/cli/src/cli/run-install.test.ts`
