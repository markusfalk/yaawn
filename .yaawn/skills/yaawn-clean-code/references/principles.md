# Principles

Core software design principles referenced throughout Clean Code.

> Source: Robert C. Martin, _Clean Code_ + [gpcoder gitbook bonus chapters](https://gpcoder.gitbook.io/clean-code/bonus)

## SOLID

### SRP — Single Responsibility Principle

A class should have **one, and only one, reason to change**. If you can think of more than one motive for changing a class, it has more than one responsibility.

### OCP — Open-Closed Principle

Software entities should be **open for extension** but **closed for modification**. Add new behavior by adding new code, not changing existing code. Use interfaces, abstract classes, and polymorphism.

### LSP — Liskov Substitution Principle

Objects of a superclass should be replaceable with objects of its subclasses **without breaking** the application. Subclasses must honor the contract of their parent.

### ISP — Interface Segregation Principle

No client should be forced to depend on methods it does not use. Prefer **many small, specific interfaces** over one large general-purpose interface.

### DIP — Dependency Inversion Principle

High-level modules should not depend on low-level modules. Both should depend on **abstractions**. Abstractions should not depend on details — details should depend on abstractions.

Use dependency injection to provide implementations of abstract services.

---

## KISS — Keep It Simple Stupid

Simplicity should be a key goal in design. Unnecessary complexity should be avoided. Ask: "Can this be written in a simpler way?"

## DRY — Don't Repeat Yourself

Each piece of knowledge must have a **single, unambiguous, authoritative representation** in a system. When DRY is applied successfully, changing one thing doesn't require changes in unrelated places.

## YAGNI — You Aren't Gonna Need It

Don't add functionality unless it's **actually needed now**. Never implement things when you just foresee that you might need them.

## Boy Scout Rule

> Always leave the code better than you found it.

If you touch a file, leave it a little cleaner than you found it — better names, removed dead code, simplified logic. Over time, the codebase improves.

## Don't Reinvent the Wheel

Check if a well-tested library or framework already solves the problem before writing a custom solution.

## Design Patterns

Use established design patterns (Strategy, Observer, Factory, Decorator, etc.) when they simplify the design. Don't force patterns where they don't fit.

## Coding Conventions

Follow the team's established conventions consistently. Inconsistent style makes code appear to be written by disagreeing individuals and increases cognitive load.

> **Project convention:** Follow the conventions the project defines — for example in `AGENTS.md`, `.editorconfig`, and its linter configuration.

## Fail Fast

Detect and report problems as early as possible. Validate inputs at system boundaries. A clear, immediate failure is better than a silent, delayed corruption.

## Law of Demeter (LoD)

A method should only talk to its immediate friends — not to strangers reached through a chain of calls. See [objects-and-data-structures.md](./objects-and-data-structures.md) for details.

## Coupling and Cohesion

- **Low coupling**: Modules should have minimal dependencies on each other. Changes in one module shouldn't require changes in others.
- **High cohesion**: A module's internal elements should be strongly related. If a class has methods that don't use the same instance variables, it may need to be split.
