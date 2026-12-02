#### What changes

Today, the setup wizard looks up the saved model for a stage by stage alone. So when you run the setup again and switch a stage's agent to Codex, the model prompt still suggests `opus` — a Claude model saved from an earlier run. After the fix, a saved model or effort counts only when it was saved for the same agent you chose in this run. Otherwise the prompt suggests the chosen agent's own default for that stage. For Codex those are `gpt-6.1-sol` (implement, fix, verify), `gpt-6.1-luna` (summarize), and `gpt-6.1-terra` (review) — the same models the overnight run uses when nothing custom is saved.

#### How the pieces fit together

The change lives only in the installer's setup wizard: `Section.currentModel` and `Section.currentEffort` in `packages/workflow/cli/src/wizard/section.ts` get the same rule — check the stage's saved agent first; if it matches the agent chosen now, suggest the saved value, otherwise suggest that agent's default. Because the suggested value then equals the new agent's default, a stale entry drops out of `chosenModels()` and `chosenEffort()` on the next save, so no migration is needed and the settings file format stays the same. A model or effort you type in still wins and is saved unchecked — the agent CLI reports an unsupported model at session start, as today. The overnight launcher in the agent payload is untouched; it already resolves saved values over agent defaults correctly.

```mermaid
flowchart LR
    A["Model prompt for a stage"] --> B{"Value saved for this same agent?"}
    B -- "yes" --> C["Suggest the saved model and effort"]
    B -- "no" --> D["Suggest the agent's own default model and effort"]
```

#### Verifying it

Tests in `packages/workflow/cli/src/wizard/section.test.ts` prove it through the `Section` public API. The core case comes first: a saved model with saved agent Claude, after switching the stage to Codex, makes `currentModel` return Codex's default for the stage and `chosenModels()` omit that stage. Then the same cases for effort, then the edges: an unchanged agent keeps its saved values, switching away and back re-applies them, a stage with no saved agent gets the chosen agent's default, and a re-typed value still wins and is saved unchecked.
