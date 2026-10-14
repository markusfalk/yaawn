# Instruction Components

Source: [Microsoft — Write effective instructions for declarative agents](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions)

## Required Components

A well-structured instruction file should contain:

- **Purpose**: What goal the instruction accomplishes (captured in the `description` frontmatter)
- **General guidelines**: Core rules organized by topic
- **Skills/capabilities scope**: What the instruction applies to (captured in `applyTo` frontmatter)

## Optional Components (When Relevant)

- **Domain vocabulary**: Definitions for specialized terms
- **Error handling**: What to do when rules conflict
- **Interaction examples**: Before/after code samples
- **Deprecation notices**: What to avoid and what to use instead

## Frontmatter Requirements (VS Code Instructions)

```yaml
---
applyTo: '**/*.css' # Glob pattern — be specific, avoid '**' unless truly universal
description: 'Clear description with trigger keywords. Use when: ...'
---
```

## Structure Template

```markdown
---
applyTo: '<glob>'
description: '<purpose and trigger keywords>'
---

## <Topic Name>

### <Category A>

- Rule 1
- Rule 2

### <Category B>

- Rule 3
- Rule 4

## Vocabulary

- **Term**: Definition

## Deprecations

### <Deprecated Feature>

- **Status**: Why it's deprecated
- **Alternative**: What to use instead
```
