# A03:2025 — Software Supply Chain Failures

**Rank:** #3 (top-ranked in the community survey with 50% of respondents ranking it #1)

Software supply chain failures are breakdowns or compromises in the process of building, distributing, or updating software — caused by vulnerabilities or malicious changes in third-party code, tools, or other dependencies.

## You are vulnerable if

- You do not carefully track versions of all components (client-side and server-side), including transitive dependencies
- The software is vulnerable, unsupported, or out of date (OS, server, DBMS, applications, APIs, libraries)
- You do not scan for vulnerabilities regularly or subscribe to security bulletins
- You lack a change management process tracking changes across your supply chain
- Your supply chain is not hardened — especially access control and least privilege
- Your supply chain systems have no separation of duty
- Components from untrusted sources are used in or can impact production environments
- You do not fix or upgrade in a risk-based, timely fashion
- You do not test compatibility of updated/patched libraries
- Your CI/CD pipeline has weaker security than the systems it builds and deploys

## How to prevent (OWASP)

- Centrally generate and manage the Software Bill of Materials (SBOM)
- Track direct and transitive dependencies
- Reduce attack surface by removing unused dependencies, features, components, files, and documentation
- Continuously inventory versions using tools like OWASP Dependency-Track, OWASP Dependency-Check, retire.js
- Continuously monitor CVE, NVD, OSV for vulnerabilities in your components
- Only obtain components from official (trusted) sources over secure links; prefer signed packages
- Deliberately choose which version of a dependency you use; upgrade only when there is need
- Monitor for unmaintained libraries; migrate or deploy virtual patches
- Update CI/CD, IDE, and developer tooling regularly
- Use staged rollouts or canary deployments
- Harden: code repository, developer workstations, build server & CI/CD, artifacts, infrastructure as code

## Design phase — silently check and bake in

- New dependency: bake in exact version pinning, official registry source, and a step to run `npm audit` / `pnpm audit` / equivalent.
- CI/CD changes: bake in a review step — no new secrets in pipeline files, no `curl | bash`, pin action versions.
- Build scripts: bake in a step to verify no untrusted sources are pulled.
- If existing dependencies in the affected area are outdated: note it as a separate follow-up, don't silently include it.

## Design phase — escalate when

A dependency has known CVEs and no patched version exists — propose alternatives and ask which to use.

## Implementation checks

- New dependencies are pinned to exact versions
- New dependencies come from the official registry — no URLs, git repos, or untrusted sources
- `npm audit` / `pnpm audit` / equivalent passes with no high/critical vulnerabilities in new dependencies
- No unused dependencies added
- CI/CD changes reviewed: no new secrets in pipeline files, no `curl | bash`, actions pinned to versions
- Lockfile is updated and committed

## Key CWEs

CWE-477 (Use of Obsolete Function), CWE-1104 (Unmaintained Third Party Components), CWE-1329 (Reliance on Component That is Not Updateable), CWE-1357 (Reliance on Insufficiently Trustworthy Component), CWE-1395 (Dependency on Vulnerable Third-Party Component)
