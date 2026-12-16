# Review: #45

## Verdict

blocking: 0
findings: 2

- Correctness & robustness, cycle 1, part 1 of 1: The four added bullets (plain language, no `title` tooltips, no flashing video, `::selection` contrast) match the A11Y Project checklist items they close, sit in the right checklist areas, and contradict no existing rule. Plan step 10 and AC-2/AC-3 hold for these files. Good enough to ship.
- Security & privacy, cycle 1, part 1 of 1: The four added bullets are accessibility guidance in Markdown only. They add no code, input handling, secrets, personal data, dependencies, or error paths, and they contain no text that tries to steer an agent. No OWASP risk applies. From a security standpoint the change is good enough to ship.
- API & contract design, cycle 1, part 1 of 1: Both files only gain one to three guidance bullets in existing sections. The file names, the frontmatter (`applyTo`), and the section headings stay the same, so no public interface, file format, or contract changes. Nothing here falls under API & contract design.
- Performance & scalability, cycle 1, part 1 of 1: Both files gain only four short Markdown rule bullets (`::selection` contrast, plain language, `title` tooltips, flashing video). There is no code, hot path, or data-growth behaviour to judge, and the extra instruction text adds a negligible number of tokens. Good enough to ship from this perspective.
- Accessibility, cycle 1, part 1 of 1: The four new rules (plain language, no `title` tooltips, no flashing video, `::selection` contrast) are accurate, match the A11Y Project checklist items, and sit in the right areas. Two small wording gaps could lead an agent to strip a needed `iframe` name or miss flashing GIFs. Good enough to ship.
- Maintainability & clean code, cycle 1, part 1 of 1: The four added bullets go into the existing checklist sections and follow the files' dash-and-imperative style. They repeat no rule from the sibling instructions: the HTML flashing rule covers embedded media and the CSS one covers CSS animation, so they don't overlap. Good enough to ship.

## Blocking findings

No findings.

## Non-blocking findings

### 1. `title` rule may make agents strip the accessible name of `<iframe>`

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md:28`
- **What is wrong:** The rule says "Do not use the `title` attribute for tooltips". It is meant for tooltips, but an agent applying it to markup may remove every `title` attribute. On `<iframe>`, `title` is the usual accessible name of the frame, and screen reader users rely on it to tell embedded frames apart (WCAG 4.1.2). No other rule in the file says that frames need a name, so nothing stops the agent from removing it.
- **Suggested change:** In `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`, add an exception to line 28, e.g. "… put the information in visible text. Keep `title` on `<iframe>`, where it names the frame for screen readers".
- **Action:** fixed — added the exception to keep `title` on `<iframe>`, where it names the frame for screen readers, `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`

### 2. Flashing rule covers only video and misses animated images

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md:84`
- **What is wrong:** The new rule bans only embedded *video* that flashes more than three times per second. The checklist item it covers ("remove seizure triggers") is about any flashing content. Animated GIF/APNG/WebP images in `<img>` are a common seizure trigger at the markup layer. The CSS file (line 42) covers CSS animation only, so markup that embeds a flashing animated image is covered by neither file.
- **Suggested change:** In `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`, widen line 84 to "Do not embed video or animated images (GIF, APNG, animated WebP) that flash more than three times per second", or add a matching bullet under `### Images`.
- **Action:** fixed — widened the flashing rule to video and animated images (GIF, APNG, animated WebP), `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`
