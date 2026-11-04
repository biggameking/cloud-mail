---
description: Application guidance for the bundled Approval Operations Experience Pack.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Approval Operations application

## Fit

Use when a user must make an informed decision before an agent performs an impactful action.

Do not use this pack for: zero-risk read-only actions; decorative confirmation dialogs.

## Composition

Pair queue context with a dedicated detail surface. Keep risk, evidence, target, reversibility, and available decisions visible together.

Select a Design Pack independently. Visual changes must not alter the state machine, action risk, or recovery contract.

## States

Every approval branch resolves. Denial and request-changes are first-class outcomes, and stale or disconnected decisions fail closed.

## Accessibility

Preserve keyboard order, visible focus, semantic headings and regions, readable status text, narrow-viewport hierarchy, reduced motion, and non-color state cues. Approval remains reachable without pointer input.

## QA

Validate the pack, build all six scenarios offline, review the happy path plus failure and restoration, confirm high-risk actions require confirmation, inspect narrow and reduced-motion output, and bind visual, interaction, accessibility, rights, and state-coverage evidence separately.
