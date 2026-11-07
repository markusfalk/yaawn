# Design topics

The two must-ask topics of `/yaawn-create-plan`'s grill. Read it in step 2, before asking about domain ownership or how the change ships. Never put either topic in a bulk round.

## Domain boundaries

Start from the domain brief — launch the domain exploration now if it has not run yet (see [exploration.md](./exploration.md)).

The plan must:

- Name the owning bounded context for every change.
- Route every cross-domain call through the target domain's public API. If that API lacks what is needed, plan the API extension as an explicit step.
- Keep domain logic in its domain — no business rules in shared code or in a different domain's module.

## Rollout strategy

Ask the user how this change ships. Present these options, each with when to use it and what it costs, and recommend one based on the issue and the decisions so far:

| Option                               | Use when                                                     | Cost                                                                       |
| ------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Branch by abstraction + feature flag | Safest for most app changes                                  | More steps, and a follow-up task to remove the flag and the old path       |
| Feature flag only                    | Old and new code can live side by side without a shared seam | Still needs a follow-up task to remove the flag                            |
| Ship directly (no flag)              | Refactors, tooling, and docs                                 | No runtime switch-off — rollback means a revert; a reason must be recorded |

The user chooses one or describes another way to ship. Log the choice as `- Rollout strategy: <choice> — <reason>`. If the choice uses a feature flag, launch the seam exploration now (see [exploration.md](./exploration.md)); otherwise log it as `n/a`. Then follow the chosen strategy's path below.

### Branch by abstraction + feature flag

Find the seam: the single place where old and new behaviour can be swapped without touching callers. Start from the seam brief's candidates. Prefer, in order:

1. An existing interface or injection token.
2. A facade or service method that all callers already go through.
3. A new abstraction introduced at the narrowest point that covers all call sites.

Pick the seam yourself and log it with its file path and the call sites it covers — do not ask the user to confirm it. Ask only when no candidate is clearly best: none covers all call sites, or two fit equally well and the choice changes the design. `### LLM Plan` step 1 names the seam's file and symbol.

The plan must then follow branch by abstraction:

1. Introduce the abstraction at the seam with the current behaviour behind it — no behaviour change.
2. Add the new implementation behind the same abstraction.
3. Switch between the two with a feature flag.
4. Remove the old implementation and the flag once rolled out. Plan this as a separate follow-up, not part of this issue.

Apply the feature flag rules below.

### Feature flag only

Skip the seam. Add the new behaviour next to the old one and switch between them with a feature flag. Apply the feature flag rules below. Removing the flag and the old path is a separate follow-up, not part of this issue.

### Ship directly (no flag)

Skip the seam and the flag — the seam exploration never runs. The rollout strategy entry must record why the change needs no runtime switch-off. `/yaawn-implement-plan` accepts this `Rollout strategy` row as the reason a plan has no flag and branch by abstraction.

### Another way to ship

Follow what the user described. Log each part of it under `## Decisions` and reflect it in the plan's steps. If it uses a feature flag, the seam exploration runs and the feature flag rules below apply.

### Feature flag rules

- Propose a kebab-case flag key and add it as a constant where the project already defines its flag keys (see the seam brief).
- Use the project's existing flag checks for frontend, route gating, and backend code, as found in the seam brief. Do not plan a new flag mechanism.
- **The user creates the flag in the flag provider manually.** Do not plan any automation for it. List it as an explicit manual step with the exact flag key, and add it to the "Questions" table owned by the user.
- Flag off must equal today's behaviour.
