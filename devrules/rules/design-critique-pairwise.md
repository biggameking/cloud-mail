---
description: Phase 4 byte-verified evidence-bound Critic Ensemble, blind candidate-level Pairwise Decision, and cloud/local validation boundary.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
maturity: validated
evidence_basis: rules/delivery-validation-lanes.md
review_after: 2026-12-19
escape_condition: Applies only to the documented owner boundary; unrelated work continues.
escape_scope: rule-applicability
---

# Design Critique and Pairwise Decision — Phase 4

## Implemented capabilities

```text
design.critique@1
design.pairwise-preference@1
```

These capabilities operate only on an accepted Phase 3 `direction-candidate-set`. They do not generate candidates, write production UI, promote project design authority, or persist long-term preferences.

## Evidence before opinion

Every observed visual, interaction, platform, accessibility, rights, engineering, or product claim must bind to current evidence. A filename suffix, source file, design description, model assertion, stale screenshot, mismatched viewport, or another candidate's capture cannot support a verdict. When visual execution is unavailable, visual roles return `not-observed`; they do not infer visual quality from code or prose.

## Critic Ensemble

Canonical roles are:

```text
product-ia
art-direction
typography
color-material
interaction
platform
accessibility
product-specificity
anti-template
asset-rights
engineering
evidence-auditor
```

Risk selects the required subset. The candidate generator cannot be the sole evaluator. Each role is limited to its declared questions, dimensions and veto classes. There is no aggregate aesthetic score. Contradictory findings from distinct roles remain visible rather than being averaged.

## Critical veto

A veto must be an observed critical concern, issued by an authorized role and bound to current verified evidence. It makes that candidate ineligible and cannot be offset by strengths, average score, critic majority, Agent preference, user preference or pairwise choice.

Before a Pairwise Board is created or used, the gate independently derives the expected veto set from evidence-bound Critic Findings. Removing, inserting or altering a summarized veto is a contract failure even when the caller recalculates outer digests.

## Blind Pairwise Decision

A pairwise board compares exactly two candidates from one candidate set and one immutable context lock. It hides candidate identities and supports:

```text
A
B
tie
reject-both
```

A/B order is derived from immutable candidate-set, critique, context and candidate-identity digests. Recording a decision requires the exact Board, Critique Bundle, Pairwise Request and Decision Input. The original `selectionOwner` cannot be substituted later. A vetoed candidate cannot be selected; `tie` requires both candidates to be eligible; when both are blocked only `reject-both` is valid.

The receipt remains:

```text
promotion = candidate-observation-only
preferencePersistence = forbidden-phase-4
```

## Repair loop and input immutability

One repair iteration changes one dominant residual family and requires fresh evidence. Helpers deriving repair requirements or reject-both changes treat validated inputs as immutable. Sorting, filtering and normalization operate on copies.

## Cloud development continuity

`rules/delivery-validation-lanes.md` owns cloud-development continuation,
source-contract exceptions, deferred-local-validation and stacked Draft order.
Apply that contract without adding a second local-acceptance veto. The Design
Hub-specific local matrix and handoff procedure are in
`workflows/design-critique-pairwise.md` §§6–9.

## Workspace and writes

Review artifacts may be written only under:

```text
<device-private>/design-hub/reviews/<workspace-id>/
```

```text
projectWriteCount = 0
preferenceWriteCount = 0
authorityPromotion = forbidden
dataEgress = none
background = forbidden
```

## Still unavailable

```text
design.project-compilation@1
design.portfolio-evolution@1
persistent preference learning
automatic design selection
```

Runtime implementation and final acceptance remain with project-native owners, `ui-visual-quality`, platform tooling, runtime evidence, and the project/user decision owner.
