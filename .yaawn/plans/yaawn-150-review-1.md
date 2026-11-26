# Review: #150 — chunk 1 of 2

## Verdict

blocking: 2
findings: 2

The Vibe link is wired through the shared linker, but its ownership and removal-failure handling need correction before merging.

## Findings

### 1. Preserve Vibe links pointing elsewhere inside .yaawn

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:119`
- **What is wrong:** The new folder group inherits the linker's broad ownership test, which treats any link pointing anywhere inside `.yaawn` as owned. For example, an existing `.vibe/skills -> ../.yaawn/custom-skills` is replaced on install and removed on deselection or uninstall. This violates design decision 4, which requires a non-own link at this path to be skipped, and can destroy a project-owned link.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, recognize the Vibe link as owned only when its resolved target is the expected `.yaawn/skills` folder, and preserve other targets during installation and removal.

### 2. Count failed Vibe link removals

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/link/types.ts:86`
- **What is wrong:** The path-only exclusion also suppresses failures from deselecting Vibe: `removeRecorded` emits `LINK_FAILED` for the same path when unlinking fails, so the installer exits successfully even though the deselected link remains. The plan's warn-and-succeed decision covers a link that cannot be created, while its deselection step requires the link to be removed.
- **Suggested change:** In `packages/workflow/cli/src/link/types.ts`, distinguish creation failures from removal failures and exclude only skipped or failed Vibe link creation from the failure count.
