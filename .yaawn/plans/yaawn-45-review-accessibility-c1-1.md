# Review: #45 — Accessibility, part 1 of 1

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The four new rules (plain language, no `title` tooltips, no flashing video, `::selection` contrast) are accurate, match the A11Y Project checklist items, and sit in the right areas. Two small wording gaps could lead an agent to strip a needed `iframe` name or miss flashing GIFs. Good enough to ship.

## Findings

### 1. `title` rule may make agents strip the accessible name of `<iframe>`

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md:28`
- **What is wrong:** The rule says "Do not use the `title` attribute for tooltips". It is meant for tooltips, but an agent applying it to markup may remove every `title` attribute. On `<iframe>`, `title` is the usual accessible name of the frame, and screen reader users rely on it to tell embedded frames apart (WCAG 4.1.2). No other rule in the file says that frames need a name, so nothing stops the agent from removing it.
- **Suggested change:** In `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`, add an exception to line 28, e.g. "… put the information in visible text. Keep `title` on `<iframe>`, where it names the frame for screen readers".

### 2. Flashing rule covers only video and misses animated images

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md:84`
- **What is wrong:** The new rule bans only embedded *video* that flashes more than three times per second. The checklist item it covers ("remove seizure triggers") is about any flashing content. Animated GIF/APNG/WebP images in `<img>` are a common seizure trigger at the markup layer. The CSS file (line 42) covers CSS animation only, so markup that embeds a flashing animated image is covered by neither file.
- **Suggested change:** In `packages/workflow/agents/instructions/yaawn-accessibility.html.instructions.md`, widen line 84 to "Do not embed video or animated images (GIF, APNG, animated WebP) that flash more than three times per second", or add a matching bullet under `### Images`.
