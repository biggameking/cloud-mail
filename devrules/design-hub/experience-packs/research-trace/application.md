---
description: Application guidance for the bundled Research Trace Experience Pack.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Research Trace application

## Fit

Use when users need to see where an agent went, what changed, which evidence supports a claim, and how to replay the run.

Do not use this pack for: opaque autonomous browsing; uncited reports.

## Composition

Project events into browser, source, trace, and report views. Keep event identity stable and separate raw evidence from derived summaries.

Select a Design Pack independently. Visual changes must not alter the state machine, action risk, or recovery contract.

## States

Cover navigation, streaming evidence, tool execution, guarded external actions, error, replay restoration, and deliverable completion.

## Accessibility

Preserve keyboard order, visible focus, semantic headings and regions, readable status text, narrow-viewport hierarchy, reduced motion, and non-color state cues. Approval remains reachable without pointer input.

## QA

Validate the pack, build all six scenarios offline, review the happy path plus failure and restoration, confirm high-risk actions require confirmation, inspect narrow and reduced-motion output, and bind visual, interaction, accessibility, rights, and state-coverage evidence separately.
