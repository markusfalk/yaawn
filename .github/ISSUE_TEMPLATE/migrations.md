---
about: For Migration Scripts we need to run.
assignees: ''
labels: ['Migration', 'To Be Refined']
name: Migration
projects: ['meddevo/4']
title: ''
---

## Goal

<!-- If this issue has a risk-relevant process, document the necessary steps here. -->

## Tasks

- [ ] Check if Acceptance Criteria provided by RA is necessary
- [ ] Write Migration Script
- [ ] Make sure it's agreed upon who will run the migration. For these Migrations the executor is: @...
- [ ] [Clean Code](https://gpcoder.gitbook.io/clean-code)
- [ ] Check with [Definition of Done](docs/definition-of-done.md)

## Risk Mitigation Tasks

- [ ] Test migration on dev
- [ ] Load test migration on dev
- [ ] Check if healthcheck for workspacemanager-server is deactivated before migration
- [ ] Create backup before migration on app
- [ ] Check if a canary release is helpful
