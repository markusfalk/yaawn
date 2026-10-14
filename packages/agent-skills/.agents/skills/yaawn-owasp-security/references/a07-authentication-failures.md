# A07:2025 — Authentication Failures

**Rank:** #7 (maintained position; renamed to reflect 36 CWEs)

When an attacker can trick a system into recognizing an invalid or incorrect user as legitimate.

## You are vulnerable if the application

- Permits automated attacks: credential stuffing, hybrid password attacks (password spraying)
- Permits brute force or scripted attacks that are not quickly blocked
- Permits default, weak, or well-known passwords
- Allows account creation with known-breached credentials
- Uses weak credential recovery/forgot-password processes (knowledge-based answers)
- Uses plain text, encrypted, or weakly hashed password stores (see A04)
- Has missing or ineffective multi-factor authentication
- Allows weak fallbacks when MFA is not available
- Exposes session identifiers in the URL, hidden fields, or other insecure locations
- Reuses the same session identifier after successful login
- Does not correctly invalidate sessions/tokens (including SSO tokens) on logout or inactivity
- Does not correctly assert the scope and intended audience of provided credentials

## How to prevent (OWASP)

- Implement and enforce MFA where possible
- Encourage and enable password managers
- Do not ship or deploy with any default credentials, especially for admin users
- Implement weak password checks (test against top 10,000 worst passwords list)
- During account creation and password changes, validate against known breached credentials
- Align password policies with NIST 800-63b — no forced rotation unless breach is suspected
- Harden registration, credential recovery, and API pathways against account enumeration
- Limit or increasingly delay failed login attempts; log all failures and alert on attacks
- Use a server-side, secure, built-in session manager with high-entropy session IDs after login
- Prefer premade, well-trusted systems for authentication, identity, and session management
- For JWTs, validate `aud`, `iss` claims and scopes

## Design phase — silently check and bake in

- Authentication mechanism: bake in a well-established library/framework — never custom crypto or hand-rolled auth.
- Failed logins: bake in rate limiting (increasing delay) and logging.
- Account enumeration: bake in uniform responses ("invalid username or password" for all outcomes).
- Password validation: bake in checks against breached credential lists.
- Password policy: bake in NIST 800-63b alignment.
- Sessions: bake in server-side session management, high-entropy IDs after login, invalidation on logout/timeout, secure cookie flags.
- JWTs: bake in validation of `aud`, `iss`, `exp`, signature — algorithm not user-controllable.
- Password reset: bake in secure, time-limited, single-use tokens.

## Design phase — escalate when

The proposal requires an MFA decision (whether to add MFA, which method) — propose enabling MFA and ask for confirmation.

## Implementation checks

- No hard-coded passwords, default credentials, or backdoor accounts
- Authentication uses a well-established library/framework — no custom crypto or hand-rolled auth
- Failed login attempts are rate-limited and logged
- Account enumeration is prevented: same response for "user not found" and "wrong password"
- Password validation checks against breached credential lists
- Password policy follows NIST 800-63b
- Session IDs are generated server-side with high entropy after login; old session IDs are invalidated
- Sessions are invalidated on logout, idle timeout, and absolute timeout
- Session cookies are `Secure`, `HttpOnly`, `SameSite`
- JWTs validate `aud`, `iss`, `exp`, and signature — algorithm is not user-controllable (`alg: none` rejected)
- MFA is enforced where required by the plan
- Password reset uses secure, time-limited, single-use tokens — no knowledge-based answers

## Key CWEs

CWE-259 (Hard-coded Password), CWE-287 (Improper Authentication), CWE-307 (Improper Restriction of Excessive Auth Attempts), CWE-384 (Session Fixation), CWE-521 (Weak Password Requirements), CWE-613 (Insufficient Session Expiration), CWE-798 (Hard-coded Credentials), CWE-1392 (Default Credentials)
