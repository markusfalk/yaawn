# Classes

Classes should be small and have a single responsibility.

> Source: Robert C. Martin, _Clean Code_ — Chapter 10: Classes

## Rules

### Class organization

Follow a consistent ordering within a class (adapted for TypeScript):

1. Static properties
2. Instance properties (public → protected → private)
3. Constructor
4. Framework lifecycle hooks (e.g. `ngOnInit`, `componentDidMount`), if the framework has them
5. Public methods
6. Private methods — **grouped by functionality**, not by access level. A private helper should appear directly below the public method that calls it.

```typescript
// Good — private helpers are near their callers
class UserService {
  doSomething1(): void {
    this.task1();
    this.task2();
  }

  private task1(): void {}
  private task2(): void {}

  doSomething2(): void {
    this.task3();
  }

  private task3(): void {}
}
```

### Encapsulation

Prefer private members. Only expose what is needed. Sometimes a member must be `protected` for testability — that's acceptable.

### Classes should be small

The name of a class should describe its responsibility. If you cannot derive a **concise name**, the class is likely too large. Names including `Manager`, `Processor`, `Super`, `Common`, `Helper` often hint at too many responsibilities.

You should be able to describe a class in about **25 words** without using "if", "and", "or", or "but".

```typescript
// Bad — does too many unrelated things
class CommonUtils {
  static toJson(obj: unknown): string {
    /* ... */
  }
  static fromJson<T>(json: string): T {
    /* ... */
  }
  static concat(delimiter: string, ...parts: string[]): string {
    /* ... */
  }
  static isNotBlank(str: string): boolean {
    /* ... */
  }
  static randomString(length: number): string {
    /* ... */
  }
}

// Good — each class has a single focus
class JsonUtils {
  static toJson(obj: unknown): string {
    /* ... */
  }
  static fromJson<T>(json: string): T {
    /* ... */
  }
}

class StringUtils {
  static concat(delimiter: string, ...parts: string[]): string {
    /* ... */
  }
  static isNotBlank(str: string): boolean {
    /* ... */
  }
}
```

### Avoid god classes

A god class concentrates too many responsibilities, controls too many objects, and does everything. Problems:

- Violates SOLID
- Makes code fragile
- Harms testability
- Harms performance
- Makes code harder to understand

### Single Responsibility Principle (SRP)

A class should have **one, and only one, reason to change**. This is the most important principle for class design. See [principles.md](./principles.md) for the full SOLID breakdown.

### Cohesion

Classes should be cohesive — a class's methods should manipulate its instance variables. The more variables a method uses, the more cohesive it is. When cohesion drops, split the class.

**High cohesion:** Every method uses most instance variables.
**Low cohesion:** Methods form separate groups that each touch different variables → split into multiple classes.

### Follow SOLID principles and design patterns

- **SOLID**: SRP, OCP, LSP, ISP, DIP — see [principles.md](./principles.md)
- **Law of Demeter**: Don't chain calls through collaborators — see [objects-and-data-structures.md](./objects-and-data-structures.md)
- **Design Patterns**: Use established patterns (Strategy, Observer, Factory, etc.) when they simplify the design
