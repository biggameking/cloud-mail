---
description: Read-only compilation workflow from an authority-bound Design Brief to a deterministic Design Intent Graph.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Intent Compilation Workflow

## Purpose

Compile current product truth, approved project design authority, authentic content and states, project-native owners, explicit constraints, and unresolved decisions into a deterministic Design Intent Graph before design execution begins.

The workflow is read-only. Its output is coordination evidence, not a replacement product or design authority.

## Entry conditions

Use this workflow when:

- a new or materially changed surface needs a stable intent contract;
- a repeated UI-adjustment loop suggests that task, hierarchy, state, or owner decisions are underspecified;
- open/high-impact work needs an authority-bound input before later direction exploration;
- established UI work needs a compact, deterministic contract without generating alternatives;
- exact reproduction needs product and behavior boundaries before the fidelity workflow executes.

Do not use it to generate visual candidates, evaluate aesthetics, learn preferences, or write project design authority.

## Required sequence

### 1. Inspect current Hub and project authority

```bash
devrules design-hub status --repo <repo> --json
```

Stop on equal-priority product/design authority conflicts. A coarse result must remain visible and must not be silently upgraded to ready.

### 2. Author and validate the Design Brief

The Brief must bind:

- the current `projectRef`;
- current project, product, and design authority digests;
- mode and risk;
- affected Surface IDs;
- primary task and P1/P2/P3 content hierarchy;
- authentic default and reachable state fixtures;
- viewports and platforms;
- constraints and protected behavior;
- current component/design owners;
- unresolved questions;
- required success evidence.

```bash
devrules design-hub validate \
  --kind design-brief \
  --input <brief.json> \
  --json
```

### 3. Inspect Brief sufficiency

```bash
devrules design-hub brief \
  --repo <repo> \
  --input <brief.json> \
  --json
```

Resolve stale bindings, product-authority gaps, high-risk design-authority gaps, truncated discovery, and explicit blocking questions before treating the intent as implementation-ready.

### 4. Compile the Design Intent

```bash
devrules design-hub intent compile \
  --repo <repo> \
  --input <brief.json> \
  --json
```

An optional preference context may provide previously reviewed record digests only:

```bash
devrules design-hub intent compile \
  --repo <repo> \
  --input <brief.json> \
  --preference-input <preference-context.json> \
  --json
```

Phase 1 neither reads raw preference bodies nor writes a preference store.

### 5. Review the result

Verify:

- `inputDigest` and authority digests are current;
- authentic content fixtures are bound to product evidence or the reviewed Brief;
- each Surface retains primary task, states, viewports, platforms, and protected behavior;
- project-native component, token, asset, and design-authority targets remain owners;
- unresolved decisions are explicit and correctly blocking or non-blocking;
- mode-specific direction policy is correct;
- output policy remains `writes=none`, promotion forbidden, and candidate generation forbidden.

A compact projection is available with:

```bash
devrules design-hub intent compile \
  --repo <repo> \
  --input <brief.json> \
  --markdown
```

### 6. Hand off without crossing capability boundaries

- `established`: continue through the existing project-native UI execution route; no alternatives are required.
- `open` or `audit-repair`: use the intent as input to later direction work, but do not claim the Hub generated candidates until `design.direction-synthesis@1` exists.
- `reference-study`: continue through Design Read and clean-room mechanism extraction.
- `exact-reproduction`: hand off to `ui-fidelity-engineering`; do not reinterpret the reference as an open art-direction task.

## Completion evidence

Completion requires:

1. strict Intent contract tests;
2. repeated-run byte stability;
3. stale-authority and equal-priority conflict failures;
4. explicit unresolved-decision preservation;
5. established and exact-reproduction mode isolation;
6. no project writes or authority promotion;
7. metadata-only pilot evidence from both a mature design-authority shape and a coarse/pinned-authority shape;
8. current module, routing, CLI, host-capability, delivery-packet, and diff validation.

## Prohibited shortcuts

- Do not infer missing product behavior from current UI prevalence.
- Do not select a common SaaS pattern as a hidden default.
- Do not treat legacy or historical PRDs as current when an explicit authority index exists.
- Do not convert an Intent projection into `DESIGN.md` or `docs/design-materials/` automatically.
- Do not generate candidates, run critics, store preferences, or declare visual acceptance in this phase.
