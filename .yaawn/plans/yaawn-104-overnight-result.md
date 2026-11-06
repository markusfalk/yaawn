--- summary

#104 done
tokens:
- overnight-session-1:
  - main agent: 560.3K input (499.4K cached), 5.8K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-2:
  - main agent: 144.1K input (123.9K cached), 1.1K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-3:
  - main agent: 183.3K input (161.3K cached), 1.5K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-4:
  - main agent: 191.3K input (168.2K cached), 1.3K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-5:
  - main agent: 182.5K input (161.5K cached), 2K output
  - subagents: 0 input (0 cached), 0 output
- summarize:
  - main agent: 108.2K input (86.7K cached), 1.9K output
  - subagents: 0 input (0 cached), 0 output
- review-1:
  - main agent: 755.5K input (678.4K cached), 4K output
  - subagents: 0 input (0 cached), 0 output
- total:
  - main agent: 2.1M input (1.9M cached), 17.5K output
  - subagents: 0 input (0 cached), 0 output

# Summary: #104 — Deliver a declarative-programming instruction for implementation and code review

## The short version

Think of an instruction file as a note pinned to an agent's desk. This change pins a new note: "when you write or review code, say *what* you want, not *how* to get there." All five plan steps are done.

## What changed and why

### 1. A new always-on instruction

New file: `.yaawn/instructions/yaawn-declarative.instructions.md`.

- **Declarative code** states the desired outcome (the "what"). **Imperative code** narrates each step (the "how").
- It is marked always-on (`applyTo: '**/*'`, no `paths:`). That means it applies to every file and every language, like a note that is always on the desk.
- It gives examples: array methods (`map`/`filter`/`reduce`) versus for-loops, SQL, and JSX.
- It has an escape hatch: keep step-by-step logic where it is genuinely clearer, and never rewrite working code just to make it declarative.
- It has a short section for code review.
- The SQL example uses bound parameters, and the text forbids building queries by gluing strings together. This keeps the example safe from SQL injection.
- A Sources section links Educative, a Dave Farley video, and Webtips. The exact Webtips page from the issue could not be found, so it links `https://webtips.dev/functional-programming` instead (see manual checks).
- No contradiction was found with the existing clean-code and function-coupling instructions.

### 2. An identical twin in the package

The same file was copied, byte for byte, to `packages/workflow/agents/instructions/yaawn-declarative.instructions.md`. The project keeps the agent payload in two copies on purpose (ADR yaawn-0001), so what the repo shows and what the installed CLI ships stay the same. `diff -r` shows no difference for this pair. It still lists older differences in other files; those are not from this issue and were left alone.

### 3. Review gets it for free

No wiring change was needed. The review prompt already loads every instruction whose `applyTo` matches a changed file. Because the new one is always-on, the reviewer picks it up automatically, just like the clean-code instruction.

### 4. A website card

`index.html` got one new card (`skill-yaawn-declarative-instructions`, labelled "Always-on instruction") in the "Instructions & output styles" grid. It sits right after the function-coupling card. No CSS change and no nav-tree anchor.

### 5. A glossary term

`.yaawn/yaawn-project-glossary.md` gained "Declarative code", placed alphabetically between "ADR" and "GitHub project". The shipped glossary in `packages/workflow/yaawn/` was left untouched on purpose (it is curated separately).

## Files changed

- `.yaawn/instructions/yaawn-declarative.instructions.md` (new)
- `packages/workflow/agents/instructions/yaawn-declarative.instructions.md` (new)
- `index.html` (new card)
- `.yaawn/yaawn-project-glossary.md` (new term)

## Manual checks

- Confirm the Webtips link in the Sources section of `yaawn-declarative.instructions.md` matches the Webtips source named in issue #104 (step 1 had to pick `https://webtips.dev/functional-programming`).
- Run `npm test` (payload.test.ts validates the new package copy's frontmatter) — step 5 could not run it under the overnight no-tests rule.
- Manual UI test — the website changed (new card in `index.html`): eyeball the "Instructions & output styles" grid.
### Review

# Review: #104

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The chunk changes align with the #104 LLM plan and design decisions for file scope, always-on frontmatter, mirrored instruction content, website card placement, and glossary update. I reviewed all files in this chunk; no partial-review gaps.

## Findings

No findings.

run result: all 1 targets done
run tokens:
- main agent: 2.1M input (1.9M cached), 17.5K output
- subagents: 0 input (0 cached), 0 output

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-104-deliver-a-declarative-programming-instru

branch: yaawn/104
