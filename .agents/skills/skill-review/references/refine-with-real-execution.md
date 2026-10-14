# Refine with Real Execution

> Source: [Best practices for skill creators — agentskills.io](https://agentskills.io/skill-creation/best-practices)

The first draft of a skill usually needs refinement. Run the skill against real tasks, then feed the results — all of them, not just failures — back into the creation process. Ask: what triggered false positives? What was missed? What could be cut?

Even a single pass of execute-then-revise noticeably improves quality, and complex domains often benefit from several.

## Read Execution Traces

Read agent execution traces, not just final outputs. If the agent wastes time on unproductive steps, common causes include:

- Instructions that are **too vague** (the agent tries several approaches before finding one that works)
- Instructions that **don't apply to the current task** (the agent follows them anyway)
- **Too many options** presented without a clear default

For a more structured approach to iteration, including test cases, assertions, and grading, see [Evaluating skill output quality](https://agentskills.io/skill-creation/evaluating-skills).
