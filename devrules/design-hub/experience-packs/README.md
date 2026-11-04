---
description: Contract and catalog for reusable executable Experience Packs.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# devrules Experience Pack Library

Experience Packs make interaction architecture executable. They complement Design Pack v2 rather than replacing it:

- Surface Contract owns journeys, regions, and primary actions.
- Experience Pack owns states, transitions, actions, renderers, recovery, and scenarios.
- Design Pack v2 owns visual language and semantic tokens.
- UI Blueprint binds one experience to one visual system without mixing their responsibilities.

For a product shell, bounded scene, or interaction primitive that does not need
the full state/scenario contract, start with
`templates/ui/experience-patterns/README.md`. Promote it here only when the
complete Experience Pack contract adds real reusable behavior.

## Pack contract

Each published pack contains:

- `experience.json` — identity, fit boundaries, surfaces, state model, rights, and file map;
- `catalog.json` — allowed semantic components, host actions, confirmation policy, and artifact renderers;
- `scenarios/*.json` — explicitly synthetic happy, streaming, approval, denial, retry, and restoration fixtures;
- `application.md` — fit, composition, states, accessibility, and QA guidance;
- `evidence.json` — immutable reference receipts and editorial retain/reject decisions;
- `dist/` — deterministic, offline, script-free UI Blueprint and one static preview per scenario.

A valid pack is not automatically a good product choice. Select it from product truth, journey, information architecture, target platform, and reachable states. Apply is dry-run first and never overwrites differing target files.

## Authorship and rights

The bundled packs are original devrules templates. External repositories supplied architectural evidence only. No upstream code, tokens, product copy, brand assets, screenshots, icons, or distinctive identity are included. License discovery never authorizes copying; `reference-only` remains the intake default.

## Bundled experiences

- `agent-workspace`
- `copilot-canvas`
- `approval-operations`
- `generative-dashboard`
- `research-trace`
- `artifact-studio`
- `narrative-scroll`

Dynamic web intake may use the strict Design Evidence Bundle under
`templates/devrules/`. Experience Packs retain triggers, states, checkpoints,
interruption, recovery, and fallback outcomes. They do not bind a reusable
experience to GSAP, Three.js, WebGPU, or another implementation library.
