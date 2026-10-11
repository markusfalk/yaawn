---
name: yaawn-parallelize-plan
description: Review a plan or todo list, identify parallelizable steps, and fork independent tasks to subagents for concurrent implementation
disable-model-invocation: true
argument-hint: 'Describe the plan, paste a todo list, or reference a GitHub issue'
---

# Parallelize Plan

Your goal is to review a plan (todo list, implementation steps, or task breakdown), identify which steps can run in parallel, and fork those to subagents for concurrent execution.

## 1. Collect the Plan

- If no plan is provided, ask the user for one
- Accept: a todo list, a numbered step list, a GitHub issue body, or a natural language description of work to be done
- If the input references a GitHub issue, fetch it and extract the task list

## 2. Analyze Dependencies

For each step in the plan, determine:

- **Inputs**: What files, data, or prior results does this step need?
- **Outputs**: What files or artifacts does this step produce or modify?
- **Ordering constraints**: Does this step depend on the output of another step?

Build a dependency graph. Two steps can run in parallel if and only if:

1. Neither depends on the other's output
2. They do not modify the same files
3. They do not have an explicit ordering requirement

## 3. Present the Parallelization Plan

Show the user a summary before executing:

```
Sequential:
  1. Step A (must run first — produces shared types)

Parallel batch 1:
  2a. Step B (modifies libs/writer/...)
  2b. Step C (modifies libs/account/...)
  2c. Step D (modifies apps/api-server/...)

Sequential:
  3. Step E (depends on B and C)
```

Ask the user to confirm or adjust before proceeding.

## 4. Execute

- **Sequential steps**: Execute them yourself in order
- **Parallel steps**: Fork each to a subagent using `runSubagent` with a detailed prompt that includes:
  - The specific task to perform
  - Which files to read/modify
  - Relevant coding conventions (reference instruction files)
  - The expected deliverable
- Wait for all parallel subagents to complete before moving to the next sequential step
- After each parallel batch completes, validate that no conflicts were introduced (check for compile errors)

## 5. Validate & Report

- Run `pnpm exec nx affected --target=lint --base=HEAD~1` to check for lint issues
- Report which steps succeeded and which need attention
- Ask the user if affected tests should be run

## Rules

- Never fork tasks that touch the same file to different subagents
- Treat shared barrel exports (`index.ts`) as conflict zones — if two tasks both need to add exports to the same `index.ts`, keep them sequential or handle the barrel update yourself after the parallel batch completes
- When in doubt about independence, keep steps sequential
- Each subagent prompt must be self-contained — include all context needed since subagents are stateless
- Prefer smaller, well-scoped parallel batches over large uncertain ones
