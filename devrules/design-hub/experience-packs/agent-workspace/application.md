---
description: Application guidance for the bundled Agent Workspace Experience Pack.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Agent Workspace application

## Fit

Use when users must understand what an agent plans, what it is doing now, which tools ran, and what was produced.

Do not use this pack for: single-turn marketing chat; purely decorative demos.

## Composition

Keep navigation, plan, working canvas, context, and deliverables separate. Compose with any Design Pack without changing the run lifecycle.

Select a Design Pack independently. Visual changes must not alter the state machine, action risk, or recovery contract.

## States

Expose connection, partial arguments, execution, approval, completion, failure, cancellation, and restoration. Never collapse them into one loading state.

## Accessibility

Preserve keyboard order, visible focus, semantic headings and regions, readable status text, narrow-viewport hierarchy, reduced motion, and non-color state cues. Approval remains reachable without pointer input.

## QA

Validate the pack, build all six scenarios offline, review the happy path plus failure and restoration, confirm high-risk actions require confirmation, inspect narrow and reduced-motion output, and bind visual, interaction, accessibility, rights, and state-coverage evidence separately.
