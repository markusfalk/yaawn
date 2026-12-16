---
applyTo: "**/*.css"
paths:
  - "**/*.css"
description: "Write accessible CSS following the A11Y Project checklist: color contrast, visible focus, reduced motion, zoom and reflow, touch targets. See https://www.a11yproject.com/checklist/"
---

## Accessible CSS

Style content so everyone can perceive and operate it. These rules cover the styling layer of the A11Y Project checklist; they never replace accessible markup — fix the HTML first, then style it.

### Content

- Align body text to the start edge (`text-align: start`) — avoid centered or justified paragraphs
- Never use CSS-generated content (`::before`/`::after`) for information the page needs; keep it in the markup

### Keyboard

- Give every interactive element a clearly visible focus style with `:focus-visible`
- Never remove `outline` without a replacement of equal visibility (`outline: none` alone is forbidden)
- Make the skip link visible when it receives focus
- Do not reorder content visually (`order`, `flex-direction: row-reverse`, grid placement) so that focus order no longer matches what people see

### Controls

- Make links recognizable without color — underline links in body text
- Style hover, focus, and active states for every control

### Appearance

- Size text and containers in relative units (`rem`, `em`, `%`) so content stays readable and does not overlap at 200% text size or zoom
- Do not fix heights on containers holding text; let them grow
- Keep related content, labels, and controls close together so people using screen magnifiers can find them
- Never convey information by color alone — add text, an icon, a pattern, or an underline
- Keep the layout simple and consistent across pages
- Hide content visually but keep it for assistive technology with a visually-hidden class (clip pattern); use `display: none` or `visibility: hidden` only when content must be hidden from everyone

### Animation

- Wrap non-essential animation, transitions, parallax, and smooth scrolling in `@media (prefers-reduced-motion: no-preference)`, or remove them inside `@media (prefers-reduced-motion: reduce)`
- Slow down animation that is essential to understanding instead of removing it
- Never flash content more than three times per second
- Keep animations subtle and short

### Color contrast

- Give normal-sized text a contrast ratio of at least 4.5:1 against its background
- Give large text (24px, or 18.66px bold) at least 3:1
- Give icons, input borders (text inputs, checkboxes, radio buttons), and focus indicators at least 3:1
- Keep text over images or video legible — add a solid or semi-opaque backdrop behind it
- Keep custom `::selection` colors at least 4.5:1 against the selected text
- Respect forced-colors mode: do not convey state only through `background-color` or `box-shadow`, which forced colors remove

### Mobile and touch

- Build layouts that reflow to a 320 CSS px wide viewport without horizontal scrolling (except data tables, maps, and similar 2D content)
- Support portrait and landscape — never hide or rotate content based on `orientation`
- Make touch targets at least 44×44 CSS px, using padding instead of shrinking the hit area
- Leave space between adjacent interactive items so people can scroll past them

Reference: [The A11Y Project — Checklist](https://www.a11yproject.com/checklist/)
