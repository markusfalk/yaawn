# Review: #175 — API & contract design, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The parts fit together: `ScreenPrompts` matches the seam part 1 calls, the six message keys and their placeholders match between `wizard.json` and the code, and the size error flows cleanly from `Screen` through the prompts to `guard`. One non-blocking point: the two parts pass different group lists to the breadcrumb. Good enough to ship.

## Findings

### 1. The shell gets the configured group titles, while the wizard steps get the asked groups

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:143`
- **What is wrong:** part 1 builds the breadcrumb list for `ScreenUi` (intro, mode menu, spinner, summary) and for `ScreenPrompts`' `upcomingGroups` from every configured group in `config.wizard.groups`. Part 2's wizard frames draw it from `PromptStep.groups`. Those are the asked groups that `askedGroups` in `wizard/build.ts` resolves, and that list leaves out any group whose sections were all skipped. Both lists are typed and documented as "the wizard groups" (`ScreenUiOptions.groups`, `PromptStep.groups`), but they hold different data. If a group drops out, the breadcrumb shows N groups before and after the wizard and N−1 during it, and "Group {index} of {total}" disagrees with the bar around it. The shipped `wizard.json` never empties a whole group, because `agents`, `github-projects` and `stage-choices` are always asked. So this cannot happen today, and that is why it is non-blocking. Still, the contract between the two parts is unstated and easy to break when a section or group is added.
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, document on `fullScreenShell` (and on `ScreenUiOptions.groups` in `cli/screen-ui.ts`) that the shell shows every configured group, while the wizard frames show only the asked ones. Or pass one shared source: build the wizard's asked group titles once and hand them to both `ScreenUi` and `ScreenPrompts`. Either way, the two group lists should say which one they are.
