# Provide Domain Vocabulary

Source: [Microsoft — Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions)

## Principles

Define specialized terms, formulas, acronyms, and domain-specific language. This prevents incorrect inference and ensures consistent interpretation.

## When to Define Terms

- Terms that have multiple meanings in different contexts (e.g., "object" in OOCSS vs OOP)
- Terms borrowed from another methodology (e.g., "skin" from OOCSS)
- Project-specific vocabulary (e.g., "design token" referring to CSS custom properties)
- Acronyms that may not be universally known (e.g., OOCSS, HLM)

## Format

Add a vocabulary section at the top or bottom of the instruction file:

```markdown
## Vocabulary

- **Structure**: Layout, positioning, spacing, and sizing properties of an element
- **Skin**: Visual properties — colors, typography, shadows, borders
- **Design token**: A CSS custom property defined in the Tailwind `@theme` layer (e.g., `--primary`)
- **Object class**: A reusable CSS class defining structural characteristics, independent of visual style
```

## Why This Matters

- Prevents the model from inferring wrong definitions
- Ensures consistent interpretation across all conversations
- Reduces ambiguity when terms overlap with general programming vocabulary
