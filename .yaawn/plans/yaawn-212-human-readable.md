#### Today vs. new state

The workflow payload keeps one small defaults file, `yaawn-model-defaults.json`, that names the model each Vibe stage uses when a project has no saved setting. Today all five stages — implement, summarize, review, fix, verify — default to `mistral-large-latest`. After this change they all default to `mistral-5-0-flash`. Projects that already saved a model setting keep it; only new setups and unset stages pick up the new default.

#### How the pieces fit together

The defaults file is the single source of truth: the setup wizard's suggestion and the overnight run's fallback both read it, so one edit moves every consumer at once. The work then updates each place that quotes the old value — two test assertions and two test fixtures in `agent.test.ts`, the defaults table in the implement skill's `SKILL.md`, and the model mention on the website's `index.html`.

#### Verification

Two test assertions read the real defaults file and check the model tag each stage produces. Updated to expect `mistral-5-0-flash`, a green test run proves the new default end to end; no new tests are needed because the wizard and config tests read the same file and adapt on their own.
