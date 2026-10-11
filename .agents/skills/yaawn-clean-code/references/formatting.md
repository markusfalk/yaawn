# Formatting

Code formatting is important. It is about **communication**, and communication is the professional developer's first order of business.

> Source: Robert C. Martin, _Clean Code_ — Chapter 5: Formatting

## Rules

### Vertical openness between concepts

Use blank lines to separate distinct concepts: imports, property blocks, methods. Each blank line is a visual cue identifying a new concept.

```typescript
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class UserService {
  readonly apiUrl = '/api/users';
  readonly defaultPageSize = 20;

  constructor(private http: HttpClient) {}

  getUsers(): Observable<User[]> {
    // ...
  }

  getUser(id: string): Observable<User> {
    // ...
  }
}
```

### Use vertical density for tightly related concepts

Lines of code that are tightly related should appear vertically dense — don't separate them with blank lines or useless comments.

```typescript
// Bad — comments break the association
/** The class name of the reporter listener */
private className: string;

/** The properties of the reporter listener */
private properties: Property[] = [];

// Good — tightly related, no visual noise
private className: string;
private properties: Property[] = [];
```

### Place dependent functions vertically close

If one function calls another, they should be vertically close. The **caller should appear above the callee** (stepdown rule).

```typescript
// Good — createUser calls validateUser and sendNotification, which follow it
createUser(dto: UserDto): void {
  this.validateUser(dto);
  this.userRepository.save(dto);
  this.sendNotification(dto);
}

private validateUser(dto: UserDto): void { /* ... */ }

private sendNotification(dto: UserDto): void { /* ... */ }
```

### Declare variables close to their usage

Don't declare all variables at the top of a function. Declare them where they are first used.

```typescript
// Bad — response declared too early
function userStatistics(users: User[]): UserStatisticResponse {
  const response = new UserStatisticResponse();
  const admins: User[] = [];
  const guests: User[] = [];
  // ... loop ...
  response.admins = admins;
  response.guests = guests;
  return response;
}

// Good — response declared where first needed
function userStatistics(users: User[]): UserStatisticResponse {
  const admins: User[] = [];
  const guests: User[] = [];

  for (const user of users) {
    if (isAdmin(user)) admins.push(user);
    else guests.push(user);
  }

  const response = new UserStatisticResponse();
  response.admins = admins;
  response.guests = guests;
  return response;
}
```

### Use horizontal whitespace to show association

- **No** space between function name and opening parenthesis (they are closely related)
- **Yes** space around assignment operators (left and right sides are distinct)
- **Yes** space after commas in argument lists (arguments are separate entities)

### Avoid horizontal alignment

Don't align variable names or types into columns — it draws the eye to the wrong thing and is hard to maintain.

```typescript
// Bad
private socket:          Socket;
private input:           InputStream;
private output:          OutputStream;

// Good
private socket: Socket;
private input: InputStream;
private output: OutputStream;
```

### Don't break indentation

Never collapse short functions or if statements onto one line. Use proper block formatting.

```typescript
// Bad
constructor(parent: ParentWidget) { super(parent); }
render(): string { return ''; }

// Good
constructor(parent: ParentWidget) {
  super(parent);
}

render(): string {
  return '';
}
```

### Follow team rules

Individual style preferences give way to team conventions. The codebase should look like it was written by one person, not a committee of disagreeing individuals.

> **Project convention:** This codebase enforces formatting via `.editorconfig` and ESLint. Follow the established conventions.
