---
description: Durable acceptance corpus for screenshot-to-code UI reconstruction evaluation.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# UI reconstruction evaluation cases

This directory is the durable acceptance corpus for screenshot-to-code UI
reverse engineering and reproduction. It deliberately separates the reference
pixels from the reconstructed implementation: the case analysis declares
`screenshot-pixels-only`, the implementation lives in an isolated directory,
and the evaluator rejects original-source imports, external URLs, undeclared
files, network dependencies, or stale hashes.

Acceptance combines two kinds of evidence rather than treating either as a
substitute for the other:

- macro interpretation and structured visual review for artifact class,
  communication goal, hierarchy, material logic, responsive recomposition,
  interaction, accessibility, and source isolation; and
- freshly recomputed PNG axes for per-channel error, global structure, coarse
  luminance, edge correlation, and dark-pixel overlap, plus real-browser
  geometry at wide and narrow viewports.

The numeric values are axis-specific test boundaries, never an aggregate
quality score. A case passes only when every named gate passes.

Run the corpus:

```sh
node scripts/design-ui-reconstruction-evaluation.mjs --json
```

Run one case:

```sh
node scripts/design-ui-reconstruction-evaluation.mjs --case field-notes-from-pixels --json
```
