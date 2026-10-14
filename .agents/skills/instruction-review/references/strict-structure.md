# Use Strict Structure

Source: [Microsoft — Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions)

## Principles

Structure is one of the strongest signals used to interpret intent:

- **Sections** group related tasks into logical categories without implying sequence
- **Bullets** are for parallel tasks that can be completed independently — avoid numbering that introduces unintended order
- **Steps** are for actions that must occur in a required sequence — reserve only for true workflows

## Markdown Best Practices

- Use `#`, `##`, `###` for section headers
- Use `-` for unordered lists and `1.` only when order is important
- Highlight tool or system names with backticks (e.g., `Tailwind`, `Angular`)
- Make critical instructions **bold**
- Clear headings and consistent list structures help the model understand hierarchy
- Do not mix list types in ways that introduce unintended interpretation

## When to Use Numbered Lists vs Bullets

| Scenario                        | Use                     |
| ------------------------------- | ----------------------- |
| Rules that apply independently  | Bullets (`-`)           |
| Steps that must happen in order | Numbered (`1.`, `2.`)   |
| Categories of related concepts  | Sections with headers   |
| Critical constraints            | **Bold** within bullets |

## Anti-pattern

Numbering independent rules (e.g., "### 1. Naming", "### 2. Selectors") implies they must be followed in that order. If they are parallel categories, use unnumbered headers instead.
