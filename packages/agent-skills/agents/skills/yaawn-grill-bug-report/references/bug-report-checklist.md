# What to grill: bug report

Walk the bug report's decision tree in dependency order: summary, then steps to reproduce, then current and expected behavior. The environment depends on what reproducing the bug needs, so it comes last.

## Summary

- Does the summary state one problem, or several bugs bundled together? If bundled, propose the split — one issue per problem.
- Does it say what goes wrong and for whom, in plain words — never a solution or a suspected cause?

## Steps to reproduce

- Do the steps start from a clear, known state?
- Are they numbered user actions in words — never commands, scripts, or queries to paste?
- Do they reproduce the bug every time — or only sometimes? If only sometimes, what differs between the runs?
- Does the last step end at the bug?

## Current and expected behavior

- Is the current behavior observable and specific — what exactly the user sees?
- Is the expected behavior observable too, and does it differ from the current one?
- Is "expected" a behavior, not a fix?
- Is "expected" something the product did before or promised — or new functionality? If new, re-route — it is a story.

## Environment

- Which environment details matter for reproducing it — version, platform, browser, account type, data?
- Is the environment complete for every detail that matters? Leave unknown ones empty rather than guessing, and record them as open questions.
