# A01:2025 — Broken Access Control

**Rank:** #1 (100% of applications tested had some form of broken access control)

Access control enforces policy such that users cannot act outside of their intended permissions. Failures typically lead to unauthorized information disclosure, modification or destruction of all data, or performing a business function outside the user's limits.

## You are vulnerable if

- Violation of the principle of least privilege (deny by default) — access available to anyone
- Bypassing access control checks by modifying the URL (parameter tampering, force browsing), internal application state, or the HTML page
- Permitting viewing or editing someone else's account by providing its unique identifier (insecure direct object references / IDOR)
- APIs with missing access controls for POST, PUT, and DELETE
- Elevation of privilege — acting as a user without being logged in, or gaining admin access
- Metadata manipulation — replaying or tampering with JWT tokens, cookies, or hidden fields to elevate privileges
- CORS misconfiguration allowing API access from unauthorized or untrusted origins
- Force browsing (guessing URLs) to authenticated or privileged pages

## How to prevent (OWASP)

- Access control is only effective in trusted server-side code or serverless APIs
- Except for public resources, **deny by default**
- Implement access control mechanisms once and reuse them throughout the application; minimize CORS usage
- Enforce record ownership rather than allowing users to CRUD any record
- Enforce unique business limit requirements via domain models
- Disable web server directory listing; ensure file metadata (e.g. `.git`) and backup files are not in web roots
- Log access control failures; alert admins on repeated failures
- Implement rate limits on API and controller access
- Invalidate stateful session identifiers on logout; use short-lived JWTs
- Use well-established toolkits or patterns for simple, declarative access controls
- Include functional access control in unit and integration tests

## Design phase — silently check and bake in

- Default to deny: new routes, endpoints, and data access are restricted unless the proposal explicitly makes them public.
- If the proposal reads or modifies records by ID, bake in an ownership check.
- If the proposal adds an API endpoint, bake in server-side authorization — not just authentication.
- If the proposal crosses a domain boundary, bake in the access control at the target domain's public API.
- If the proposal touches CORS, URL routing, or redirects, bake in a review step.
- If the proposal introduces client-side access control (hiding buttons, route guards), flag it as insufficient and bake in the server-side equivalent.

## Design phase — escalate when

The proposal requires a permission model the agent cannot infer (e.g. a new role hierarchy, custom RBAC rules) — propose a default role model and ask for confirmation.

## Implementation checks

- Every new endpoint/action checks authorization server-side — not just authentication
- Record access by ID includes an ownership check
- New routes, endpoints, and data access are denied by default unless explicitly public
- Privileged URLs return 403/404 for unauthorized users — no force-browsing
- CORS is not widened to untrusted origins
- Access control failures are logged
- Rate limits are in place on new API endpoints
- Tests cover: unauthorized access denied, cross-user access denied, privilege escalation blocked

## Key CWEs

CWE-200, CWE-201, CWE-352 (CSRF), CWE-639 (IDOR), CWE-862 (Missing Authorization), CWE-863 (Incorrect Authorization), CWE-918 (SSRF), CWE-22 (Path Traversal), CWE-601 (Open Redirect)
