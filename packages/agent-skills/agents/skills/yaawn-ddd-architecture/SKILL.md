---
name: yaawn-ddd-architecture
description: "Architecture knowledge base from Manfred Steyer's Angular Architectures book. Use when: [DDD] bounded contexts, context mapping, sub-domains, strategic/tactical design, aggregates, entities, value objects; [Nx & build] incremental builds, build performance, distributed cache, parallelization, enforce-module-boundaries, tags, scope, workspace plugins, generators; [Micro frontends] module federation, native federation, host/remote, dynamic loading, plugin systems, multi-framework, version mismatches, standalone components; [Signal Store] NGRX signal store placement, custom features, store flavors, typing, architecture integration. NOT for: runtime debugging, Nx CLI issues, webpack/esbuild config problems, or code review of existing implementations."
context: fork
---

# DDD Architecture Knowledge Base

Provides architecture advice and compliance validation based on Manfred Steyer's _Angular Architectures_ book — the theoretical basis for this codebase's structure.

Also consult [ARCHITECTURE.md](../../../ARCHITECTURE.md) for this codebase's concrete domain map, tag system, and boundary rules.

## When to Use

- **Architecture advice**: Questions about DDD patterns, domain boundaries, library classification, state management placement, micro frontend strategies
- **Compliance validation**: Checking if code/design follows the architectural rules from the book
- **Design decisions**: Choosing between approaches (e.g., signal store vs. traditional store, monorepo vs. multi-repo, static vs. dynamic federation)

## Topic Routing Table

Identify which chapter(s) are relevant to the user's question, then load **only** the matching reference file(s).

| Topic Keywords                                                                                                     | Reference File                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| DDD, strategic design, bounded context, context mapping, sub-domains, ubiquitous language                          | [strategic-ddd.md](./references/strategic-ddd.md)                                                                               |
| architecture matrix, library types, feature/ui/data-access/util, Sheriff, standalone components, project structure | [architectures-with-sheriff-and-standalone-components.md](./references/architectures-with-sheriff-and-standalone-components.md) |
| Nx, incremental builds, build performance, distributed cache, Nx Cloud, parallelization                            | [build-performance-with-nx.md](./references/build-performance-with-nx.md)                                                       |
| Nx + Sheriff, module boundaries, enforce-module-boundaries, tags, scope, type                                      | [nx-and-sheriff.md](./references/nx-and-sheriff.md)                                                                             |
| micro frontends concepts, deployment monolith, UI composition, shell, when to use MFE                              | [from-domains-to-micro-frontends.md](./references/from-domains-to-micro-frontends.md)                                           |
| module federation, Angular MFE, host, remote, shared dependencies                                                  | [module-federation-with-angular.md](./references/module-federation-with-angular.md)                                             |
| dynamic module federation, runtime remotes, dynamic loading                                                        | [dynamic-module-federation.md](./references/dynamic-module-federation.md)                                                       |
| plugin systems, extensible workflow designer, dynamic components                                                   | [plugin-systems-with-module-federation.md](./references/plugin-systems-with-module-federation.md)                               |
| monorepo micro frontends, Nx + module federation, shared libs, isolating MFEs                                      | [module-federation-with-nx-monorepos.md](./references/module-federation-with-nx-monorepos.md)                                   |
| version mismatches, semantic versioning, singletons, fallback modules                                              | [version-mismatches-in-module-federation.md](./references/version-mismatches-in-module-federation.md)                           |
| multi-framework, web components, different Angular versions                                                        | [multi-framework-micro-frontends.md](./references/multi-framework-micro-frontends.md)                                           |
| pitfalls, NullInjectorError, secondary entry points, peer dependencies, sharing issues                             | [pitfalls-with-module-federation.md](./references/pitfalls-with-module-federation.md)                                           |
| standalone components + module federation, router configs                                                          | [module-federation-with-standalone-components.md](./references/module-federation-with-standalone-components.md)                 |
| native federation, esbuild, migration from module federation                                                       | [native-federation-with-esbuild.md](./references/native-federation-with-esbuild.md)                                             |
| NGRX signal store, signalState, signalStore, entity management, signal store flavors                               | [ngrx-signal-store-flavors.md](./references/ngrx-signal-store-flavors.md)                                                       |
| signal store custom features, DataService feature, undo/redo, generic features                                     | [ngrx-signal-store-custom-features.md](./references/ngrx-signal-store-custom-features.md)                                       |
| signal store typing, dynamic properties, type-safe extensions                                                      | [ngrx-signal-store-deep-dive.md](./references/ngrx-signal-store-deep-dive.md)                                                   |
| signal store placement, architecture, combining with traditional store, store size, store cycles                   | [ngrx-signal-store-and-architecture.md](./references/ngrx-signal-store-and-architecture.md)                                     |
| Nx workspace plugins, generators, templates, automation, scaffolding                                               | [nx-workspace-plugins.md](./references/nx-workspace-plugins.md)                                                                 |
| DDD core, tactical design, aggregates, entities, value objects, FP vs OOP in DDD                                   | [core-of-ddd.md](./references/core-of-ddd.md)                                                                                   |

## Updating Reference Files

When the epub changes, re-extract all chapters by running the extraction script:

```bash
pnpm exec tsx .agents/skills/yaawn-ddd-architecture/scripts/extract-chapters.ts
```

This reads `./references/enterprise-angular.epub` and overwrites all 20 chapter markdown files.

## Procedure

### Mode 1: Architecture Advice

1. Read the user's question and match keywords against the **Topic Routing Table** above.
2. Load the matching reference file(s) — typically 1–2 files.
3. Also load [ARCHITECTURE.md](../../../ARCHITECTURE.md) if the question relates to this specific codebase's domains, tags, or boundaries.
4. Synthesize an answer grounded in the book's guidance, citing specific concepts and page numbers where available.
5. When the book offers multiple approaches, present the trade-offs and recommend the approach that matches existing codebase conventions (check `ARCHITECTURE.md` and current usage). Only prefer a different approach when trade-offs strongly favour it — explain why.

### Mode 2: Compliance Validation

1. Identify the architectural rule in question (e.g., domain boundary, library type, state placement).
2. Load the matching reference file(s) from the routing table.
3. Load [ARCHITECTURE.md](../../../ARCHITECTURE.md) for the codebase-specific rules.
4. Compare the code or design under review against this checklist:
   - [ ] Import only from domains that expose an `api/` library
   - [ ] Library has correct `scope`, `type`, and `layer` tags in `project.json`
   - [ ] Avoid `ui` → `data-access` dependencies where possible (data should flow through `feature` libs). ESLint allows this per team decision ([Scholar Day 50](https://www.notion.so/dytab/Scholar-Day-50-2b2c400f919980f9aa66ebcb4248cc35)), but it is not the preferred pattern.
   - [ ] No cross-domain imports bypassing the `api` barrel (`index.ts`)
   - [ ] State management is contained within the owning domain's `data-access` lib
   - [ ] Shared utilities are in `libs/shared/` with the matching `type:*` tag (`util`, `ui`, `model`, …)
5. Report compliance status with specific references to the violated or satisfied rules.
6. If non-compliant, suggest the minimal change to achieve compliance.
7. **Validation loop**: After suggesting a fix, run the linter to confirm the violation is resolved before declaring compliance:
   ```bash
   pnpm exec nx affected:lint --base=main --head=HEAD
   ```
   If violations remain, revise the suggestion and re-validate.

### Output Template (Mode 2)

| Rule                      | Status                    | Evidence                      | Fix                                 |
| ------------------------- | ------------------------- | ----------------------------- | ----------------------------------- |
| Domain boundary respected | Compliant / Non-compliant | File path or import statement | Suggested change (if non-compliant) |

### Done When

- **Mode 1**: The user's architecture question is answered with a concrete recommendation grounded in the book, and the user has no follow-up.
- **Mode 2**: All checklist items are evaluated, the output table is complete, and any suggested fixes pass the linter validation loop.

## Gotchas

- **`shared` libs are not a cross-domain shortcut**: Placing code in `libs/shared/` does not automatically make it importable everywhere. It must still have the correct `type` tag and the consuming library must have a tag rule that permits imports of that type.
- **`api` subfolder ≠ `api` library type**: A domain having an `api/` folder means it exposes a public API. But the library's `type` tag in `project.json` must also be `api` for the module boundary rules to recognise it. Check both.
- **Cross-domain imports through barrel files**: Importing from a domain's `index.ts` barrel does not bypass the boundary rules — ESLint resolves the actual source path. Always check the `libs/<domain>/api/src/index.ts` exports to confirm what is actually public.
- **Avoid `ui` → `data-access` dependencies**: The book's architecture matrix forbids this. ESLint allows it per team decision ([Scholar Day 50](https://www.notion.so/dytab/Scholar-Day-50-2b2c400f919980f9aa66ebcb4248cc35)), but it should be avoided where possible. Prefer passing data into `ui` libs via `@Input()` from a `feature` lib rather than injecting stores or services directly.
