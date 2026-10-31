---
status: accepted
date: 2026-10-31
---

# Create-plan keeps the website in sync

## Context and Problem Statement

The website at the repository root (`index.html`, styled by `styles.css`) documents the workflow and the skills. If a change to the workflow's concepts — what the user experiences, not how it is built — does not update the website in the same change, the site drifts from reality. The rule in `AGENTS.md`: whenever `/yaawn-create-plan` works on an issue that changes a concept, `index.html` is added to the plan's `### Files to Change` (`styles.css` only when the design is part of the issue). `/yaawn-implement-plan` never considers the website, because the files list is fixed once the plan is saved.

## Considered Options

- Any skill that changes a concept also updates the website: risks drift when the change happens outside a plan
- Website updated manually or at release time: simple, but the site lags behind shipped changes
- Website updated only in `/yaawn-create-plan`, while the plan's file list is being written: one place owns the website sync

## Decision Outcome

Chosen option: "Website updated only in `/yaawn-create-plan`, by adding `index.html` to the plan's files to change when a concept changes", because the plan's file list is fixed at save time, so the website ships in the same change as the concept it documents and implementation sessions stay focused on the plan.

### Consequences

- Good, because the website and the workflow concept change in the same commit, so the site never documents a concept the repo no longer has.
- Good, because under-the-hood changes that leave the concept untouched do not touch the website.
- Bad, because a concept change missed at plan time is not caught later — `/yaawn-implement-plan` never revisits the website.
