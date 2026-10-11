# Comments

**Comments are the exception, not the rule.** Do not write comments. The code must speak for itself.

> Source: Robert C. Martin, _Clean Code_ — Chapter 4: Comments

## The Rule (non-negotiable)

**An LLM MUST NOT add any explanatory comment to code without explicit user approval.**

Before adding any comment that explains intent, clarifies, or warns, the LLM must:
1. Stop
2. Ask the user: "I want to add a comment explaining [reason]. Is this OK?"
3. Wait for explicit user confirmation
4. Only then proceed

This is human-in-the-loop. No exceptions.

## When a Comment is Allowed (only if user approves)

### Legal comments

Copyright and licensing notices required by corporate standards. These do not require user approval as they are non-negotiable legal requirements.

### Explanation of intent (requires user approval)

Only when the **why** cannot be expressed in code and the cost of misunderstanding is severe.

```typescript
/**
 * AI COMMENT: We use a large number of concurrent requests here
 * to stress-test the race condition we observed in production.
 * @author AI Assistant
 */
```

### Warning of consequences (requires user approval)

Only when the consequence is non-obvious and severe (security, data loss, production outage).

### TODO comments (requires user approval)

Only for critical work that blocks progress. Prefer creating a tracked issue instead.

### JSDoc for public APIs (requires user approval)

Only for cross-domain public `api/` surface. See `AGENTS.md` for the narrow scope.

## When a Comment is NEVER Allowed

### Redundant comments

A comment that describes something the code already describes itself.

```typescript
// Bad — the name already says it
/** Create a directory */
function createDirectory(name: string): void {}

// Bad — property names are self-documenting
interface ContainerBase {
  /** The background processor delay for this component. */
  backgroundProcessorDelay: number;
}
```

### Misleading comments

Comments that don't accurately describe the code's behavior. A reader who believes the comment may misuse the function.

### Mandated comments

Rules that force a JSDoc on every function/variable just clutter the code. Only document what adds value.

### Journal comments

Change logs at the top of files. Source control handles this — remove them.

### Noise comments

Comments that restate the obvious add no value.

```typescript
// Bad
/** Default constructor. */
constructor() {}

/** The day of the month. */
private dayOfMonth: number;

/** Returns the day of the month. */
getDayOfMonth(): number { return this.dayOfMonth; }
```

### Use a function or variable instead of a comment

If you need a comment to explain a complex expression, extract it into a well-named variable or function.

```typescript
// Bad
// does the module from the global list depend on the subsystem we are part of?
if (smodule.getDependSubsystems().includes(subSysMod.getSubSystem())) {
}

// Good
const moduleDependees = smodule.getDependSubsystems();
const ourSubSystem = subSysMod.getSubSystem();
if (moduleDependees.includes(ourSubSystem)) {
}
```

### Position markers / section dividers

```typescript
// Bad
/////////////////////////////////////////////////
// PROPERTIES, PRIVATE AND PROTECTED
/////////////////////////////////////////////////
```

These are clutter. If your class is so large it needs section dividers, the class is too large.

### Closing brace comments

If you need to mark closing braces, shorten your functions instead.

### HTML in comments

Makes comments hard to read in the editor. Avoid.

### Commented-out code

**Delete it.** Source control remembers. Commented-out code accumulates and no one dares to delete it because they assume someone needed it.

### Too much information

Don't put historical discussions, RFCs, or irrelevant technical details in comments.

### Function headers that duplicate the name

A well-named small function doesn't need a comment header.

```typescript
// Bad
/** Save product only, if not a product throw a ClassCastException */
function save(obj: unknown): void {}

// Good
function saveProduct(product: Product): void {}
```

### Systemwide information in local comments

A comment should describe the code near it, not global configuration or defaults defined elsewhere.

## The Test

If you can name a function, variable, or type to make the code clear, **do that instead of commenting.**

If the comment explains **what** the code does, **delete it.**

If the comment does not explain a **why** that cannot be expressed in code, **delete it.**

If you are an LLM and did not ask the user before adding an explanatory comment, **you violated this rule.**
