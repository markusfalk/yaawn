# Provide Examples and Use Emphasis

Source: [Microsoft — Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions)

## Examples

- For simple scenarios, examples are not necessary
- For complex scenarios, use few-shot prompting — provide more than one example to illustrate different aspects or edge cases
- Examples help the agent understand the intended output format and level of detail

## When Examples Add Value

| Scenario                              | Example needed?                           |
| ------------------------------------- | ----------------------------------------- |
| Simple naming rule ("use kebab-case") | One inline example suffices               |
| Structure/skin separation pattern     | Yes — show both sides of the separation   |
| Complex nesting rules                 | Yes — show valid vs invalid nesting depth |
| Output format specifications          | Yes — concrete template                   |

## Emphasis (Bold)

Use **bold** for:

- Critical constraints that must never be violated
- Key decisions that override other rules
- Terms being defined for the first time

Do NOT bold everything — if everything is emphasized, nothing is.

## Anti-pattern: Over-documentation

Instructions should be concise. If an example takes more lines than the rule it illustrates, consider whether the rule itself is clear enough without the example.
