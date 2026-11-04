---
title: Design Pack v2 Review
description: Review form for turning project evidence or external-source intake into a rights-aware, executable Design Pack v2.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Design Pack v2 Review

## Identity

- Proposed id / name / version:
- One-sentence concrete reference:
- Suitable products and surfaces:
- Explicit `notFor` cases:

## Evidence boundary

| Source | Immutable revision / receipt | Relationship | Included signals | Excluded identity/assets | Why |
| --- | --- | --- | --- | --- | --- |
|  |  | internal / reference-only / licensed |  |  |  |

Privacy check: no product copy, routes, credentials, customer data, private
absolute paths, business logic, or source component code enters the pack.

## Rights review

- Rights mode: `original` / `reference-only` / `licensed-reuse`
- License scope and attribution:
- Trademark and brand-identity boundary:
- Font, icon, image, and media rights:
- Unresolved questions and blocked reuse:
- Independent-authorship evidence:

## Shared design language

For each row, cite at least two source files or explain why a single-source claim
is sufficiently repeated across three representative screens.

| Area | Portable decision | Evidence | Semantic reason | Confidence |
| --- | --- | --- | --- | --- |
| Typography roles |  |  |  |  |
| Color roles |  |  |  |  |
| Layout and density |  |  |  |  |
| Spacing and shape |  |  |  |  |
| Depth and imagery |  |  |  |  |
| Motion |  |  |  |  |
| Components and states |  |  |  |  |

For image-derived packs, complete the structured observation contract instead of
relying on this summary table:

- Public image-manifest digest:
- Analysis inventory / image ids:
- Consensus policy and effective support count:
- Content terms quarantined:
- Identity terms quarantined:
- Outliers and low-confidence claims excluded:
- Image-generation target reviewed:
- UI-generation target reviewed:

## Motion language

Use `N/A` when motion is not material. Do not put framework APIs in this table.

| Trigger | State sequence | Properties and timing | Spatial path | Interruptible | Reduced-motion / narrow fallback |
| --- | --- | --- | --- | --- | --- |
|  |  |  |  | yes/no |  |

- Design Evidence Bundle / receipt:
- Experience behavior deliberately excluded from this Design Pack:
- Platform adapters expected to implement the language:

## Divergence decisions

| Difference | Common rule / optional variant / exclusion | Reason |
| --- | --- | --- |
|  |  |  |

## Negative constraints

- This style never:
- Brand/source-specific patterns deliberately omitted:
- Misapplication signals that should stop adoption:

## Pack and verification

- [ ] `style.json` declares schema v2, DTCG format, rights, suitability, sources, and every file.
- [ ] `DESIGN.md` points to `design.tokens.json` and contains rationale, rules, and prohibitions.
- [ ] `design.tokens.json` uses structured DTCG values and semantic aliases; no broken/circular refs.
- [ ] `evidence.json` records immutable receipts, rights, signals, divergences, exclusions, and decisions.
- [ ] `application.md` defines fit, mapping, conflicts, and representative QA.
- [ ] `preview/recipe.json` exercises representative content, components, forms, and states.
- [ ] Material motion is represented by an inert multi-frame storyboard and remains understandable with motion removed.
- [ ] `design-style-library build` is byte-stable and writes only declared `dist/` files.
- [ ] Generated preview is offline, script-free, token-driven, responsive, and visually reviewed.
- [ ] Generated manifest binds every source and artifact hash; stale edits fail validation.
- [ ] Image-derived packs publish no raw images, local paths, exact embedded prompts, or generator parameter values.
- [ ] Image-derived packs bind public manifest → per-image analysis → Style DNA → image/UI recipes → rendered prompts.
- [ ] Every Style DNA core claim has support count, total, ratio, confidence, targets, and regional evidence; content/identity/outliers are excluded.
- [ ] `design-style-library validate` and `design-lint --offline` pass with zero errors/warnings.
- [ ] Source repositories remain unchanged.
- [ ] Publish and project apply were separately dry-run and preserved existing-id/file conflicts.
