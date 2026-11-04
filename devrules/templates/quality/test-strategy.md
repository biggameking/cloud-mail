---
title: Test Strategy
description: Pattern for selecting unit, integration, contract, E2E, visual, performance, migration, and smoke tests by risk.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - feature work
  - refactors
  - release preparation
  - platform integrations
use_when:
  - A change needs tests or verification beyond manual inspection.
do_not_use_when:
  - The change is documentation-only and has no runtime behavior.
outputs:
  - test layer selection
  - risk-based matrix
  - fixture strategy
  - regression checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/debug-root-cause.md
last_reviewed: 2026-06-11
---

# Test Strategy

Choose tests by risk and boundary.

## Test Layers

- unit: pure logic and small adapters
- integration: service plus storage/provider boundary
- contract: API, IPC, schema, event, import/export, sync
- E2E: critical user journeys
- visual: UI layout and responsive risk
- performance: budgets and regressions
- migration: data shape and rollback assumptions
- smoke: release sanity

## Risk Matrix

High-risk changes need more than one layer:

- auth and permissions
- billing and credits
- data migration
- sync and offline queues
- provider integrations
- native bridge commands
- backup/restore
- AI route costs or prompt publication

## Fixture Strategy

Good fixtures are:

- small
- named by behavior
- versioned when format matters
- safe to share
- easy to regenerate

## Generated Variation Contract

Fixed regression cases preserve known contracts, but they are not the whole
test surface. Every behavior suite should add fresh, seeded variation matched
to its boundary:

- semantic or multilingual paraphrases for intent and routing;
- boundary and malformed values for schemas, configuration, and numeric logic;
- Unicode normalization, whitespace, and safe path shapes for text/filesystem contracts;
- valid, duplicate, interrupted, reordered, and invalid transitions for state machines;
- scheduling interleavings for concurrency only when the harness can observe a
  stable invariant rather than timing luck.

Each run retains its seed, exact input, registered invariant, actual result,
and a minimized failing input. AI-generated packets use
`templates/devrules/ai-generated-test-cases.template.json`: the model proposes
inputs and references an invariant already owned by the suite; it cannot define
`expected` or `actual`. Deterministic identity, schema, hash, and snapshot
anchors remain fixed and receive generated companion cases where meaningful.

## Review Checklist

- Tests cover the boundary being changed.
- Failure modes are tested, not only happy paths.
- Contract tests protect downstream consumers.
- Visual checks exist for layout-sensitive UI.
- Smoke tests match release risk.
- Generated failures can be replayed from their recorded seed and exact input.
- The oracle is independent from the random or AI input generator.
