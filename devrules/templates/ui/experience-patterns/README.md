---
title: Reusable Experience Patterns
description: Curated product shells, scene recipes, interaction primitives, and experimental candidates distilled from public design evidence.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Reusable Experience Patterns

Use this library when a project needs a reusable interaction or page structure
that is smaller than a complete Experience Pack. Every checked-in pattern is an
original, platform-neutral contract. Public sources provide evidence and review
prompts; they do not contribute article text, source bytes, branded composition,
fonts, images, copy, or trademarks.

## Levels

| Level | Owns | Typical output |
| --- | --- | --- |
| `product-shell` | information architecture, surfaces, regions, primary journeys | catalog, portfolio, or editorial page skeleton |
| `scene` | a bounded multi-region sequence with explicit entry and exit states | gallery, map story, or page transition recipe |
| `primitive` | one portable interaction contract | menu reveal or semantic WebGL text adapter |
| `experimental` | capability-gated research that is not a default | WebGPU or high-cost 3D scene |

## Selection

1. Start with `catalog.json`; read only the selected pattern file.
2. Prefer `maturity: reusable`. `research` and `experimental` entries are
   evidence, not implementation defaults.
3. Keep document order, navigation, meaning, and primary actions functional
   without animation or an optional rendering library.
4. Record real product content, platform constraints, and asset rights in the
   consuming project. Do not copy the synthetic labels from these contracts.
5. Promote a pattern to an Experience Pack only when it needs a reusable surface
   model, resolving state machine, six acceptance scenarios, and deterministic
   previews. Do not inflate a small interaction merely to satisfy that format.

`experience-pattern.schema.json` defines the checked-in contract. Run
`node devrules/scripts/design-pattern-catalog-selftest.mjs` after changes.

```bash
node devrules/scripts/design-pattern-library.mjs list
node devrules/scripts/design-pattern-library.mjs show --pattern <id> --json
node devrules/scripts/design-pattern-library.mjs apply --pattern <id> --repo <target> --json
node devrules/scripts/design-pattern-library.mjs apply --pattern <id> --repo <target> --apply --json
```

`apply` is dry-run by default, writes only a reusable pattern to
`docs/design/experience/patterns/`, is idempotent for identical content, and
refuses differing targets. Research, experimental, and complete Experience Pack
entries cannot pass through this lighter application lane.
