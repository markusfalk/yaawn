---
applyTo: '**/*.{ts,mts,tsx}'
paths:
  - '**/*.{ts,mts,tsx}'
description: 'Orchestrate the steps of a flow in parallel at the call site, and pass shared data through the constructor or class members.'
---

## **✅ Keep methods independent of each other**

Orchestrate every step of a flow from one method, so each step can change or be removed without touching the others. Methods are coupled when a change in one forces changes in the others.

❌ **Counter-example** — each method calls the next and threads the same parameter, so removing `findLastChapter()` would also force a change in `openBook()`:

```tsx
export class ReaderService {

  // this is where my journey through middle earth begins
  read(isbn: number) {
    // some extra logic
    this.openBook(isbn);
  }

  openBook(isbn: number) {
    // some extra logic
    this.findLastChapter(isbn);
  }

  findLastChapter(isbn: number) {
    // some extra logic
    this.findLastPage(isbn);
  }

  findLastPage(isbn: number) {
    // some extra logic
    this.startReading(isbn);
  }

  startReading(isbn: number) {
    // some extra logic
  }
}
```

## **✅ Call the steps in parallel**

Call every step from the orchestrating method, so the complete flow is visible in one place and each step stays independently testable.

```tsx
export class ReadBookService {

  // the isbn is passed from another service/component/controller/...
  read(isbn: number) {
    // Now I can see the complete feature in one place 🥳
    // There is no coupling any more between functions.
    this.openBook(isbn);
    this.findLastChapter(isbn);
    this.findLastPage(isbn);
    this.startReading(isbn);
  }

  private openBook(isbn: number) {
    // some logic
  }

  private findLastChapter(isbn: number) {
    // some logic
  }

  private findLastPage(isbn: number) {
    // some logic
  }

  private startReading(isbn: number) {
    // some logic
  }
}
```

## **✅ Reduce repeated arguments with class members**

Inject shared data once through the constructor — or a lifecycle hook such as Angular's `OnInit` — and read it from the class member in every method that needs it.

```tsx
export class ReadBookService {

  constructor(private isbn: number) {}

  read() {
    // No params passed
    this.openBook();
    this.findLastChapter();
    this.findLastPage();
    this.startReading();
  }

  private openBook() {
    // use class member
    console.log(this.isbn);
  }
  // findLastChapter(), findLastPage(), startReading() follow the same shape
}
```
