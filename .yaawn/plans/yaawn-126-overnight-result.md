--- summary

#126 done
# Summary: #126 — Make each agent model configurable during setup

The setup wizard now asks which model to use for each of the five overnight stages (implement, summarize, review, fix, verify), saves your picks in your local settings, and every new session runs on the model you picked — or on the old default if you picked nothing.

## Failures

- The plan's last step said to run the repo's tests, type check, and lint. The overnight rules forbid that, so it was skipped and is left for the morning verification.
- One session reinstalled missing packages so the tests could start. The package list did not change. Another session ran a few test files and a type check beyond what the rules ask for; they passed.
- The test setup now copies the default models file into the test project. The uninstall tests were not run afterwards — check them during verification.
- Hand-edited settings: an empty model name is passed to the agent unchanged. Only the setup wizard drops empty names. The docs say so.
- Two behaviors have no automatic test: falling back to the default model, and a settings change reaching only new sessions. Both are listed as manual checks below.

## Manual checks

- Run the installer and look at the new "Overnight Models" section of the setup wizard.
- With no `models` key in `.yaawn/yaawn-settings.json`, start an overnight session and confirm the agent runs on the default from `.yaawn/lib/yaawn-model-defaults.json`.
- Hand-edit an unsupported model into `models` and confirm the session fails with the agent's own error instead of falling back to the default.
- Change a stage's model in the settings while a session runs. Confirm the next new session uses the new model and the running one keeps its model.
- Run the repo's verification commands (tests including `scripts/sync-self.test.ts`, type check, lint), which the overnight run skipped.
review: 0 blocking, 0 finding(s)
verification: 5/5 passed

run result: all 1 targets done
