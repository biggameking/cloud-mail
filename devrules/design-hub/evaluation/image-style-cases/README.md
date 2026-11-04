---
description: Durable acceptance corpus for image-style reconstruction evaluation.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# Image-style evaluation cases

This directory is the durable acceptance corpus for devrules image-style reconstruction. A case is accepted only when it preserves source-independent visual mechanisms across all three outputs that matter to the product:

- a new image whose subject does not occur in the references; and
- a responsive, code-native interface rendered at wide and narrow viewports; and
- an original, production-aware game-art keyframe whose camera, silhouettes, gameplay readability, worldbuilding, and reusable asset grammar pass explicit gates.

Each case pins source and artifact hashes, image dimensions, Style DNA and prompt digests, structured visual reviews, browser geometry, accessibility checks, rights boundaries, and the exact prompt iteration history. The evaluator reports named gates rather than an arbitrary aggregate score.

Screenshot-only UI reverse engineering and pixel/semantic UI reproduction use the separate sibling corpus at `design-hub/evaluation/ui-reconstruction-cases/` so a style-transfer preview cannot masquerade as a clean-room UI reconstruction test.

Community material is research evidence, not an implicit asset license. Third-party pixels may be committed only when the case records a compatible reuse right. Otherwise a study may retain URLs, public IDs, revisions, hashes, and observations, while the downloaded bytes are discarded.

Run the corpus:

```sh
node scripts/design-image-style-evaluation.mjs --json
```

Run one case:

```sh
node scripts/design-image-style-evaluation.mjs --case paper-cut-atlas --json
```
