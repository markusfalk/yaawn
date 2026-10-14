# Use Clear Actionable Language

Source: [Microsoft — Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions)

## Principles

- Focus on what the agent **should do**, not what to avoid
- Use precise, specific verbs: "ask", "search", "send", "check", "use", "extract", "apply"
- Supplement with examples to minimize ambiguity
- Define any terms that are nonstandard or unique to the organization

## Positive Phrasing

Reframe negative instructions into positive directives:

| Negative (avoid)              | Positive (prefer)                             |
| ----------------------------- | --------------------------------------------- |
| "Avoid element selectors"     | "Use class selectors for all custom styles"   |
| "Never hardcode color values" | "Use design tokens for all color values"      |
| "Don't use abbreviations"     | "Use full descriptive words in class names"   |
| "Avoid duplicating styles"    | "Extract repeated patterns to a shared layer" |

## Why This Matters

- Positive framing reduces cognitive load — the agent immediately knows what to do
- Negative framing requires inference: "if not X, then what?"
- Positive verbs are more deterministic and testable
