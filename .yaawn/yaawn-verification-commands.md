# Verification Commands

Commands `/yaawn-verify-executed-plan` runs from the repo root, in this order. The run stops at the first failure, so list the cheap ones first (lint, typecheck, unit tests) and e2e last. One command per bullet, wrapped in backticks:

- `npm ci`
- `npm ci --prefix packages/workflow`
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build:workflow`
