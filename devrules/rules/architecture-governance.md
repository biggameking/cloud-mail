---
description: Core rule for architecture-first feature development and cross-boundary change control.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Architecture Governance

This rule applies before adding any medium or larger feature, broad behavior change, shared capability, or cross-boundary implementation.

Use it together with `modularity-and-dependencies.md` for dependency direction and public surfaces, and `change-health.md` for the no-new-debt ratchet. The ordinary implementation path remains `workflows/code-change.md`.

## Advisory Boundary

This rule is a thinking prompt, not a universal architecture gate. After a
short review, the Agent chooses the best project-native approach and continues.
This rule cannot block work because a file is large, a document or module
manifest is absent, a change crosses modules, the repository uses a different
directory or layering pattern, or the chosen design differs from a devrules
example.

Do not require a new architecture document, schema, manifest, ADR, approval,
directory layout, layer count, service pattern, or framework convention.
Existing project architecture, constraints, and native verification remain
authoritative. Numeric size and complexity signals only prompt a check for
mixed responsibilities or boundary pressure.

Routing is a candidate signal, not the final classification. After reading the
actual owner, callers, side effects, and tests, the Agent may downgrade a
matched reminder to Local or upgrade an apparently local task to Structural.
No waiver, approval, or applicability artifact is required. Reclassify again
if implementation evidence changes the boundary.

Only a separately applicable specialist workflow with `gate` or `hard`
enforcement may pause its exact protected action, such as a material product
decision, data migration, auth or permission boundary, public contract,
Production mutation, or irreversible operation. The advisory architecture
review cannot manufacture that blocker.

## Core Policy

New features must be designed in relation to the existing system before implementation. Do not default to stacking local patches when the request exposes a structural problem.

When a PRD, product brief, requirements document, research package, or redesign
defines user-facing capabilities, product domains, primary navigation, broad
journeys, ownership, or visible states, product architecture comes before
technical architecture. Run `workflows/product-architecture-review.md` and use
`templates/product-architecture-brief.md` before mapping the product into code
boundaries.

The product gate separates capability role from surface role, compares plausible
information architectures for broad product work, traces requirements through
capabilities, journeys, surfaces, and acceptance, and issues one
product-readiness verdict:

- `ready`
- `ready_with_reversible_assumptions`
- `blocked`

Do not enter Design Read, screen or surface specification, technical
architecture, or structural implementation when the verdict is `blocked`.
Technical architecture must not compensate for an undefined product model.

When an iOS/iPadOS change creates or materially changes persistence,
iCloud/CloudKit, authentication, data ownership, collaboration, sync, recovery,
deletion, or a server-owned user-data boundary, run
`workflows/ios-account-data-architecture.md` before committing to the affected
schema, identity, or migration contract. The project or user selects the data
topology; devrules does not prefer local-first, account-backed, or any provider
or key strategy. Block only the affected implementation while a material
ownership, privacy, data-integrity, migration, rollback, or recovery risk is
unresolved. A missing decision document is not itself a blocker, and purely
visual, copy-only, test-only, or mechanical changes need not create one.

Pure backend, infrastructure, protocol, or internal specifications that do not
change user capabilities, entry points, journeys, ownership, or visible states
use the ordinary architecture path. They do not need to create or record a
product-architecture artifact merely to declare the specialist gate
inapplicable.

Apply `first-principles-development.md` before choosing the architecture path. If the request starts from a failure, confusing behavior, or pressure to add a fallback, first identify the real problem and the boundary that should own the fix. A fallback or rollback is not an architecture solution unless the root cause is understood and explicit containment is the intended product or operational behavior.

Before implementation, classify the feature's relationship to current behavior:

- Reuse an existing module or service.
- Extend an existing boundary.
- Replace an obsolete path.
- Merge duplicated behavior.
- Isolate a platform, adapter, or integration concern.
- Refactor a boundary before adding the feature.

Check whether the current architecture can support the feature:

- Module boundaries and ownership.
- Data flow, state management, caching, and persistence.
- Auth, permissions, privacy, and safety boundaries.
- Platform differences and adapter seams.
- Existing reuse points and duplicate implementations.
- Public contracts, migrations, and compatibility needs.
- Test surface and verification cost.

Reuse healthy project-native patterns by default, but do not copy the pattern
that current evidence identifies as the source of mixed ownership, unsafe
coupling, hidden side effects, or difficult verification. Choose the cheapest
responsible move: keep the healthy boundary, isolate only the new
responsibility, or perform the smallest prerequisite refactor.

If the feature crosses multiple modules, increases coupling, duplicates a core concept, or makes an overloaded module heavier, propose the smallest architecture adjustment first and then implement the feature through that shape.

If the product is already released and the change touches persistent state, public contracts, deployed clients, migrations, rollout, or recovery, also apply `production-change-governance.md` and `workflows/production-change.md`. Architecture fit does not by itself prove existing-user safety.

Only implement locally without an architecture review when the change is small, the boundary is clear, and the implementation does not add structural debt.

## Compact Architecture Judgment

Before editing, consider these dimensions internally:

1. Which existing module should own this behavior?
2. Is the change reusing, extending, replacing, merging, isolating, or first
   refactoring that boundary?
3. Who owns the affected data, state, and side effects?
4. Will the change add pressure to an already overloaded or
   mixed-responsibility core?
5. Which project-native test or check will prove the boundary is correct?

Do not answer them as a fixed questionnaire. Emit one compact architecture
decision only when the judgment changes the implementation path—for example a
new boundary, a prerequisite refactor, isolated side effects, rejection of an
unhealthy existing pattern, a deliberately bounded debt choice, or escalation
to a specialist workflow. Include the owner, the material choice, and its
project-native proof in one short paragraph. If the established boundary stays
correct, proceed without an architecture note.

Do not create an artifact for this judgment. If an independently routed
specialist workflow applies, include only the additional evidence that
workflow actually requires.

## Boundary-led Execution Planning

For a new product or major implementation phase, translate approved product
inputs into work by current outcome and responsibility rather than by PRD
section, screen count, frontend/backend/database buckets, or an anticipated
file list. In the existing task plan or commentary, identify only what the
current phase needs:

- user or operational outcome;
- current owner or justified new boundary;
- data, state, side-effect, and external-integration ownership;
- permitted dependency direction;
- project-native acceptance evidence.

Do not design future modules without present pressure, and do not create a new
architecture document merely to hold this mapping. Update an existing
project-native plan or technical decision only when the project already uses
one and the durable architecture actually changes.

## Anti-Patterns

- Converting product-input sections or feature numbers directly into code
  modules, screens, or primary navigation.
- Using technical architecture to postpone an unresolved product model,
  ownership, scope, journey, or navigation decision.
- Adding another condition, fallback, or side path when the root issue is a confused boundary.
- Treating fallback, rollback, broad tolerance, or silent degradation as a substitute for solving the underlying design or contract problem.
- Copying feature logic into a second surface instead of extracting the shared behavior.
- Hiding new state in UI components when the domain or data layer owns it.
- Expanding a central module because it is convenient rather than correct.
- Treating broad feature work as a sequence of unrelated file edits.

## When Not To Use

Do not run a full architecture review for typo fixes, copy edits, isolated tests, dependency metadata, or narrow bug fixes with a known local root cause. If a small bug reveals a larger structural issue, escalate to this rule before the fix grows.
