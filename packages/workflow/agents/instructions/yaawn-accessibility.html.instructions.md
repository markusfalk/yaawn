---
applyTo: "**/*.{html,tsx,jsx}"
paths:
  - "**/*.{html,tsx,jsx}"
description: "Write accessible markup following the A11Y Project checklist: alt text, one h1, labelled inputs, table headers, captions, lang. See https://www.a11yproject.com/checklist/"
---

## Accessible HTML

Write markup that assistive technology can read, understand, and operate. These rules cover the markup layer of the A11Y Project checklist; they build on the semantic HTML instruction — pick the semantic element first, then apply the rules below.

### Content

- Use plain language — avoid figures of speech, idioms, and complicated metaphors
- Give every `<a>`, `<button>`, and `<label>` text that is unique on the page and describes its destination or action — never "click here" or "read more" alone
- Write instructions that name the element or section, not only its position, shape, color, or sound ("use the Search button", not "the button on the right")

### Global code

- Write valid HTML — no duplicate `id`s, no unclosed or misnested elements
- Set the page language on the root element (`<html lang="en">`) and mark passages in another language with `lang` on their element
- Give every page or view a unique, descriptive `<title>`
- Never disable zoom in the viewport meta tag — no `user-scalable=no`, no `maximum-scale=1`
- Wrap page regions in landmark elements: `<header>`, `<nav>`, `<main>` (exactly one), `<aside>`, `<footer>`
- Keep DOM order equal to visual order so content flows linearly
- Use `tabindex` only with `0` or `-1` — never a positive value; do not add it to natively focusable elements
- Do not use the `autofocus` attribute
- Do not use the `title` attribute for tooltips — keyboard and touch users cannot reach it; put the information in visible text. Keep `title` on `<iframe>`, where it names the frame for screen readers

### Keyboard

- Make every interactive element reachable by keyboard by using native controls (`<a href>`, `<button>`, form fields)
- Mark content that is hidden from view as `hidden` or `inert` so its controls cannot receive focus (closed menus, off-screen navigation, closed dialogs)

### Images

- Give every `<img>` an `alt` attribute
- Use `alt=""` for decorative images; describe the content and purpose for informative ones
- Include any text shown in the image in its `alt` (a logo's alt is the brand name)
- Provide a full text alternative for complex images (charts, graphs, maps) next to the image, linked via `<figure>`/`<figcaption>` or `aria-describedby`
- Give inline `<svg>` that conveys meaning `role="img"` and an accessible name (`<title>` or `aria-label`); give decorative `<svg>` `aria-hidden="true"`

### Headings

- Use exactly one `<h1>` per page or view, describing its purpose — not the site name repeated on every page
- Introduce each content section with a heading; never use headings only for their look
- Nest headings in order and never skip a level (`h2` → `h3`, not `h2` → `h4`)

### Lists

- Mark up related items as `<ul>`, `<ol>`, or `<dl>` — including navigation links and card grids

### Controls

- Use `<a href="…">` for navigation, always with an `href` — also in single-page apps
- Use `<button>` for actions and set `type="button"` on buttons that do not submit a form
- Provide a skip link to `<main>` as the first focusable element on the page
- Avoid opening links in a new tab or window; when one must, say so in the link text or an accessible hint
- Give icon-only controls an accessible name (visually hidden text or `aria-label`)

### Tables

- Use `<table>` for tabular data only, never for layout
- Mark header cells as `<th>` with `scope="col"` or `scope="row"`
- Give every table a `<caption>` that names its content

### Forms

- Associate every input with a `<label>` via `for`/`id`
- Group related inputs with `<fieldset>` and name the group with `<legend>`
- Set `autocomplete` on fields that ask for personal data (name, email, address, phone)
- After submission, show an error summary above the form that lists each error and links to its field
- Link each error message to its input with `aria-describedby` and mark the input `aria-invalid="true"`
- State errors, warnings, and success in text or an icon with a text alternative — never by color alone

### Media

- Do not set `autoplay` on `<video>` or `<audio>`
- Use the `controls` attribute or an accessible custom player so every media element can be paused

### Video

- Provide captions for every video with speech or meaningful sound via `<track kind="captions" srclang="…" label="…">`
- Do not embed video or animated images (GIF, APNG, animated WebP) that flash more than three times per second

### Audio

- Provide a text transcript for every audio file and link it next to the player

### Mobile and touch

- Do not lock the page to one orientation
- Keep space between adjacent links and buttons so people can scroll without activating them

Reference: [The A11Y Project — Checklist](https://www.a11yproject.com/checklist/)
