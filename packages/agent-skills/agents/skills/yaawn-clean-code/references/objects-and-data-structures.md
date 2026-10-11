# Objects and Data Structures

> Source: Robert C. Martin, _Clean Code_ — Chapter 6: Objects and Data Structures

## Rules

### Data abstraction

Don't expose the details of your data. Express data in abstract terms. Hiding implementation is about **abstractions**, not just putting a layer of getters/setters between the variables.

```typescript
// Bad — exposes raw data
class Point {
  x: number;
  y: number;
}

// Good — abstracts the implementation
class Point {
  private x: number;
  private y: number;

  getX(): number {
    return this.x;
  }
  getY(): number {
    return this.y;
  }

  setCartesian(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }
}
```

In TypeScript/Angular, prefer **interfaces** and **readonly** properties for data that doesn't need encapsulation. Use classes with private state only when behavior is attached.

### Data/Object anti-symmetry

This is a fundamental trade-off:

|                                                | Adding new functions                 | Adding new data types                       |
| ---------------------------------------------- | ------------------------------------ | ------------------------------------------- |
| **Data structures** (expose data, no behavior) | Easy — add function, no data changes | Hard — all functions must change            |
| **Objects** (hide data, expose behavior)       | Hard — all classes must change       | Easy — add new class implementing interface |

Choose based on what's more likely to change:

- **Expect new data types?** Use objects/interfaces (polymorphism)
- **Expect new functions?** Use data structures

### Avoid hybrids

Hybrid structures that are half object and half data structure have the **worst of both worlds** — hard to add new functions AND hard to add new data types.

```typescript
// Bad — hybrid: has both behavior and instanceof checks
abstract class Shape {
  draw(): void {
    if (this instanceof Square) {
      /* ... */
    } else if (this instanceof Rectangle) {
      /* ... */
    }
  }
}

// Good — pure object with polymorphism
interface Shape {
  draw(): void;
}

class Square implements Shape {
  draw(): void {
    /* square-specific drawing */
  }
}

class Rectangle implements Shape {
  draw(): void {
    /* rectangle-specific drawing */
  }
}
```

### The Law of Demeter

A method should only call methods on:

1. Its own object (`this`)
2. Objects passed as parameters
3. Objects it creates
4. Its direct component objects

**Don't chain calls through collaborators** (train wrecks):

```typescript
// Bad — reaches deep into collaborator structure
const outputDir = context.getOptions().getScratchDir().getAbsolutePath();

// Good — ask, don't reach
const outputDir = context.getOutputDirectory();
```

### Data Transfer Objects (DTOs)

A DTO is a class with public data and no behavior — used for transferring data between layers or processes.

Use DTOs to separate the data that crosses boundaries from your internal domain model.

```typescript
// Bad — using the domain entity directly as input
function createUser(firstName: string, lastName: string, email: string, birthday: Date, role: Role): void {}

// Good — DTO wraps the input data
interface CreateUserDto {
  firstName: string;
  lastName: string;
  email: string;
  birthday: Date;
  role: Role;
}

function createUser(dto: CreateUserDto): void {
  const user = mapToUser(dto);
  user.createdAt = new Date();
  userRepository.save(user);
}
```
