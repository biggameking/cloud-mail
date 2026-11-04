---
description: Application guidance for the bundled Copilot Canvas Experience Pack.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Copilot Canvas application

## Fit

Use when assistance should remain subordinate to an existing editor, canvas, record, or document.

Do not use this pack for: agent-only chat products; unbounded autonomous control.

## Composition

The canvas owns identity and product state. The copilot receives a narrow context contract and returns proposals through allowed actions.

Select a Design Pack independently. Visual changes must not alter the state machine, action risk, or recovery contract.

## States

Distinguish suggestion generation, preview, guarded apply, rejection, retry, and restoration of shared selection.

## Accessibility

Preserve keyboard order, visible focus, semantic headings and regions, readable status text, narrow-viewport hierarchy, reduced motion, and non-color state cues. Approval remains reachable without pointer input.

## QA

Validate the pack, build all six scenarios offline, review the happy path plus failure and restoration, confirm high-risk actions require confirmation, inspect narrow and reduced-motion output, and bind visual, interaction, accessibility, rights, and state-coverage evidence separately.
