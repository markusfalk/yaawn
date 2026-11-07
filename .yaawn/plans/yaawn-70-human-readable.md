Think of yaawn as a factory assembly line that turns ideas into finished work. Today the line accepts five kinds of work orders: stories, refactors, spikes, bug reports, and other changes. This plan adds a sixth kind: **prototypes** — throwaway experiments you build to test a feature idea with real customers before committing to the full build.

#### What changes

A prototype is like a cardboard mock-up of a house: you build just enough to walk customers through it, learn what works, and then throw it away. The prototype never ships. Its code lives on a branch that starts with `prototype/` and is never merged.

The plan adds four new pieces and updates six existing ones:

- **New issue template** — when you create a prototype issue, it asks for two things: the experiment's goal (what you want to learn, your hypothesis, how long you'll spend, and what success looks like) and what you'll actually build to test it.
- **New writer skill** (`/yaawn-write-prototype`) — helps you write those two fields in plain words, checks them for clarity, and saves the issue with a `Yaawn: Prototype` label.
- **New grill skill** (`/yaawn-grill-prototype`) — asks sharp questions about what the experiment teaches: is the goal a real learning goal, can the hypothesis be proven wrong, is the timebox fixed, are the success criteria measurable.
- **New learnings skill** (`/yaawn-extract-learnings`) — after the overnight build finishes, this reads the prototype's branch, summarizes what was learned, and offers to turn those learnings into a real story.

#### How the pipeline treats prototypes differently

Every skill in the pipeline reads the issue's `Yaawn: Prototype` label and adjusts:

- **Prepare-plan** shows "Prototype" as a sixth option in the type picker and routes it to the new writer and grill.
- **Create-plan** writes a plan with no test steps and no code-quality requirements — prototype code never goes to production, so testing it would be wasted effort.
- **Implement-plan** puts the work on a `prototype/yaawn-<issue>-<slug>` branch in a `prototype/` worktree directory, and its final message points to `/yaawn-extract-learnings` instead of `/yaawn-verify-executed-plan`.
- **Verify-executed-plan** refuses to run on prototypes — it stops with a clear message: prototypes are never verified or merged.

#### Rollout

Ships directly with no feature flag. The prototype type is brand new — no existing issues carry the label — so nothing changes until someone creates their first prototype. If something goes wrong, a revert undoes it.

#### Files

30 files across the working copy and the published package mirror: 1 new template, 3 new skills (writer, grill, learnings), 6 edited skills, 3 script files (branch naming + tests + call sites), 2 glossaries, 1 persona, 1 project glossary, and the website.
