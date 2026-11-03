---
applyTo: '**/*.{html,tsx,jsx}'
paths:
  - '**/*.{html,tsx,jsx}'
description: 'Always use semantic HTML elements instead of meaningless div or span elements. See https://web.dev/learn/html/semantic-html'
---

## Semantic HTML

When creating HTML, always prefer semantic elements over meaningless `<div>` or `<span>` wrappers. Semantic HTML describes the meaning of the content to browsers, assistive technologies, and search engines.

### Use the right element for the job

- `<header>`, `<nav>`, `<main>`, `<article>`, `<section>`, `<aside>`, `<footer>` — for page structure
- `<h1>`–`<h6>` — for headings, in hierarchical order (never skip levels for styling; use CSS instead)
- `<p>` — for paragraphs of text
- `<ul>` / `<ol>` / `<li>` — for lists
- `<a>` — for links (use `href`, not JS click handlers, whenever navigation is the intent)
- `<button>` — for actions (not `<div onclick>`)
- `<form>`, `<label>`, `<input>`, `<select>`, `<textarea>` — for forms, with proper label associations
- `<img>` with meaningful `alt` text — for images
- `<table>`, `<thead>`, `<tbody>`, `<th>`, `<td>` — for tabular data (not for layout)
- `<figure>` / `<figcaption>` — for self-contained content with a caption
- `<time>` — for dates and times
- `<blockquote>` / `<q>` / `<cite>` — for quotations

### Why semantic HTML matters

- **Accessibility**: screen readers and other assistive technologies rely on semantic structure to navigate and announce content
- **SEO**: search engines understand content hierarchy and importance from semantic elements
- **Maintainability**: code is self-documenting — the element name tells you what the content is
- **Resilience**: semantic HTML works without CSS and degrades gracefully

### Rules

- Never use `<div>` or `<span>` when a semantic element exists for the purpose
- Do not choose elements for their default styling — style semantic elements with CSS instead
- Keep a logical heading hierarchy (`h1` → `h2` → `h3`, never skip levels)
- Every `<img>` must have an `alt` attribute (use `alt=""` only for purely decorative images)
- Every form input must have an associated `<label>`

Reference: [web.dev — Learn HTML: Semantic HTML](https://web.dev/learn/html/semantic-html)
