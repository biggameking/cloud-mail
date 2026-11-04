---
description: Application guidance for the bundled Guardrailed Generative Dashboard Experience Pack.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Guardrailed Generative Dashboard application

## Fit

Use when layout may adapt to a task but every component, data source, and action must remain explicit and validated.

Do not use this pack for: untrusted arbitrary HTML; invented business metrics.

## Composition

The host owns the catalog, schema, handlers, data, and error fallback. Generated specifications may select and compose only registered capabilities.

Select a Design Pack independently. Visual changes must not alter the state machine, action risk, or recovery contract.

## States

Show spec generation, validation, rendering, guarded actions, invalid-spec fallback, retry, and restored state. Synthetic metrics must be labelled and never presented as product truth.

## Accessibility

Preserve keyboard order, visible focus, semantic headings and regions, readable status text, narrow-viewport hierarchy, reduced motion, and non-color state cues. Approval remains reachable without pointer input.

## QA

Validate the pack, build all six scenarios offline, review the happy path plus failure and restoration, confirm high-risk actions require confirmation, inspect narrow and reduced-motion output, and bind visual, interaction, accessibility, rights, and state-coverage evidence separately.
