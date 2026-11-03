---
applyTo: '**/*.css'
paths:
  - '**/*.css'
description: 'Write vanilla CSS only, with class names following the OOCSS or BEM pattern. See https://www.frontendmentor.io/articles/understanding-css-naming-conventions-bem-oocss-smacss-and-suit-css-V6ZZUYs1xz'
---

## Vanilla CSS with OOCSS or BEM naming

All CSS is hand-written vanilla CSS — no preprocessor, no utility framework, no CSS-in-JS. Class names follow the OOCSS or BEM pattern so styles stay predictable, reusable, and free of collisions.

### Vanilla CSS only

- Write plain `.css` files — no Sass/Less, no Tailwind or other utility-first frameworks, no CSS-in-JS
- Keep styles in stylesheets, not in `style` attributes or JS strings
- Keep selectors flat — nest at most one level deep, prefer class names over long descendant chains
- Keep specificity low
- Reserve `!important` for overriding third-party styles

### Naming: OOCSS or BEM

- **Pick one pattern per component and stick to it.**

**OOCSS** — separate structure from skin:

- Structure (layout, sizing, positioning) and skin (colors, borders, backgrounds) live in separate classes
- Example: `class="btn btn-primary"` — `.btn` carries the structure, `.btn-primary` carries the skin
- Reuse the structure class across components instead of repeating layout rules

**BEM** — Block, Element, Modifier:

- `.block` — a standalone component
- `.block__element` — a part of the block, joined with a double underscore
- `.block--modifier` / `.block__element--modifier` — a variant, joined with a double dash
- Example: `.card`, `.card__title`, `.card__body`, `.card--highlighted`, `.card__title--large`
- Reach every component through class names, not bare element selectors or IDs

### Rules

- Class names are lowercase kebab-case; BEM separators are `__` (element) and `--` (modifier)
- Give each class one responsibility — split unrelated styles into separate classes
- Scope component styles to their block or root class so components stay portable
- Name classes after what they are, not how they look (`class="alert"`, not `class="red-box"`) — modifiers carry the variants

### Why this pattern

- Predictability: the name tells you the component, the part, and the variant at a glance
- No collisions: namespaced names keep components from leaking styles into each other
- Reusability: separating structure from skin lets you recombine them across components
- Maintainability: flat, low-specificity selectors are easy to override and refactor

Reference: [Frontend Mentor — Understanding CSS naming conventions: BEM, OOCSS, SMACSS, and SUIT CSS](https://www.frontendmentor.io/articles/understanding-css-naming-conventions-bem-oocss-smacss-and-suit-css-V6ZZUYs1xz)
