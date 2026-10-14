# Instruction Review — Reference Index

Best practices for writing effective agent instruction files, sourced from [Microsoft: Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions).

## References

| File                                                     | Topic                                         | When to Load                                        |
| -------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| [actionable-language.md](./actionable-language.md)       | Positive phrasing, specific verbs             | Instruction uses negative/avoidance language        |
| [strict-structure.md](./strict-structure.md)             | Markdown hierarchy, numbered vs bullets       | Structure is unclear or implies wrong ordering      |
| [atomic-tasks.md](./atomic-tasks.md)                     | One rule per bullet, independently verifiable | Multi-action rules or merged instructions           |
| [domain-vocabulary.md](./domain-vocabulary.md)           | Defining specialized terms                    | Instruction uses jargon without definitions         |
| [examples-and-emphasis.md](./examples-and-emphasis.md)   | When to add examples, bold usage              | Missing examples for complex rules or over-emphasis |
| [instruction-components.md](./instruction-components.md) | Required sections, frontmatter, templates     | Creating new instructions or structural review      |
