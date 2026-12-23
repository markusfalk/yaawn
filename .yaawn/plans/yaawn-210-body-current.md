## Goal

A stage's thinking effort has exactly one shape in the settings: one saved effort per stage. The per-model effort entries that only the setup wizard of v0.11.0–v0.11.1 could write are removed — from the settings format, from effort resolution, and from what the setup wizard preserves across saves.

**Why now:** #209 touches the same effort-resolution logic; landing this cleanup right after it, while that logic is fresh and already being changed, keeps the resolution path simple. Waiting only leaves dead code and a settings shape nothing produces anymore.

**Done means:** Every settings file a current release can write behaves exactly as before — same setup questions, same saved efforts, same launch commands; no behavior change for users. Per-model effort entries left behind in v0.11.x settings files are no longer honored, which is intended (product owner decision: no backwards compatibility needed).

**Value type:** Efficiency — one settings shape and a shorter resolution path to maintain and test.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Does this cleanup land before or after #209? #209's saved plan pins the per-model resolution precedence in its tests, so landing first means a small plan update there. | product owner | After #209 — #209's plan stays as is and reflects what the code does today; this cleanup lands separately afterwards (product owner decision) |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Goal | One saved effort per stage; per-model entries removed from settings format, effort resolution, and wizard save-preservation | One outcome, not three bundled refactors |
| 2   | Why now | Land right after #209 while the effort-resolution logic is fresh | Keeps the resolution path simple; waiting leaves dead code nothing produces |
| 3   | Done means | Settings files a current release can write behave exactly as before; per-model entries in leftover v0.11.x files no longer honored | Verifiable without the code plan; no behavior change for users |
| 4   | Backwards compatibility [ADR] | No backwards compatibility for per-model entries in v0.11.x settings files | No current release can write them; honoring them would keep the dead branch alive |
| 5   | Value type | Efficiency | One settings shape and a shorter resolution path to maintain and test |
| 6   | Rollout flag | flag: no | Pure internal cleanup with no user-visible behavior change; a flag would have nothing to toggle, rollback is a revert |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
