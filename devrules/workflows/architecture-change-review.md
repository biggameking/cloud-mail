---
description: Workflow for evaluating medium+ features and cross-boundary changes before implementation.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Architecture Change Review

Use this workflow before adding a medium or larger feature, changing behavior across modules, introducing shared infrastructure, or touching a boundary that other features depend on.

## Inputs

- User request and desired outcome.
- Product-architecture artifact and verdict only when that independently
  applicable specialist workflow has already been selected.
- Current project profile and nearest README anchors.
- Relevant module boundaries, contracts, workflows, and tests.
- Any known constraints from product, platform, data, auth, i18n, release, or deployment rules.

Use `structured-review-exchange.md` only when this architecture decision needs
asynchronous annotation, revision recovery, or an execution-owner handoff.
Routine architecture quality remains project/Agent-owned and does not require
human acceptance. Mark a protected decision class only for a real material
product choice, irreversible/Production/credential/financial boundary, an
explicit per-plan approval request, or a user-owned decision point that the
governing workflow names. A `decision_owner: user` label alone is attribution,
not an approval gate (`rules/workflow-management.md`).

## Steps

1. Check whether a separate product-architecture gate actually applies.
   - If product inputs define user-facing capabilities, domains, navigation,
     broad journeys, ownership, or visible states, run
     `product-architecture-review.md` first.
   - When its verdict is `blocked`, apply the blocker-resolution contract in
     `rules/first-principles-development.md`. Resolve safe in-scope causes and
     rerun the affected gate. While a material project/user decision remains
     unresolved, stop only the affected structural implementation; continue
     independent reversible in-scope analysis or work whose boundary is
     explicit.
   - Otherwise continue without creating or recording a product-architecture
     applicability artifact.
2. Apply the compact architecture judgment in
   `rules/architecture-governance.md`.
3. Choose the smallest architecture move that keeps the system clean.
   - Prefer existing patterns.
   - Add an abstraction only when it removes real duplication, isolates changing behavior, or makes extension safer.
   - Keep broad rewrites out of scope unless the feature cannot be implemented safely otherwise.
4. Implement through the chosen boundary.
5. Verify behavior with the closest relevant project-native tests, lint,
   typecheck, build, or smoke checks.
6. Update an existing README anchor or durable decision only when the
   architecture shape or command surface materially changed.

## Output

Emit a short decision only when the architecture judgment changes the
implementation path:

```text
Architecture decision: <owner>; <material reuse/isolation/refactor/debt choice>;
prove it with <project-native evidence>.
```

If the established boundary remains correct, emit no architecture note and
proceed. The complete advisory and specialist-gate boundary is owned only by
`rules/architecture-governance.md`.

## When Not To Use

Skip this workflow for tiny local fixes, mechanical formatting, isolated documentation edits, and tests that do not change production structure. Use `debug-root-cause.md` first when the task is primarily a failure investigation.
