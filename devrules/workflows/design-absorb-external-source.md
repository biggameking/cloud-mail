---
description: Inspect an external design source and synthesize it into an original, rights-aware, validated devrules Design Pack.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Workflow · design-absorb-external-source（吸收外部设计来源）

## Activation and outcome

Use when the user provides a repository, URL, archive, document collection, or
other external source and asks to “吸收”, learn from it, or turn it into reusable
design templates. This workflow owns intake and synthesis. Ordinary extraction
from the user's own products remains the Extract mode of `design-system-adoption.md`.

First classify the intended reusable asset. If the source contributes visual
language and semantic tokens, continue with this Design Pack workflow. If it
contributes Agent/UI states, Surface contracts, actions, HITL, renderers,
generative catalogs, trace/replay, artifact lifecycle, or complete interaction
templates, route to `design-experience-system.md`. Mixed sources may produce both
packs, but the visual and experience contracts remain independently selectable.

The outcome is not a copy of the source. It is one or more independently authored
Design Pack v2 candidates with traceable evidence, explicit rights boundaries,
semantic DTCG tokens, an offline preview, application guidance, and validation
evidence. The external source remains unchanged.

## 0. Freeze scope and acceptance

Record the source URL or receipt, immutable revision or content hash, requested
template breadth, intended audience/surfaces, and whether shared publication is
in scope. Define acceptance before authoring:

- the source inventory and rights review are reproducible;
- portable principles are separated from trademarks, product copy, assets, and
  implementation accidents;
- every pack follows the current library contract and has visually distinct,
  representative fixtures;
- generation is deterministic and offline; validation, preview, and conflict
  checks pass;
- source repositories and existing shared style ids are not overwritten.

## 1. Acquire an immutable, read-only source

For a URL, follow the host's browser/source-access lane and record the exact
revision. Prefer a repository API or a shallow isolated checkout over browser
scraping. Do not run install, build, postinstall, preview, or source-provided
scripts. Do not grant the source access to credentials or project files.

The intake scanner ignores dependencies, builds, caches, vendor folders, large
files, and symlinks. Its report may identify relevant design documents, token
files, CSS custom properties, previews, assets, remote dependencies, and repeated
package shapes; counts are evidence, not design decisions.

Browser-backed sources use a Design Evidence Bundle as the handoff between
acquisition and synthesis. The browser lane records visible states and triggers;
the local script validates and consumes that evidence but never controls a
browser. The bundle references, and never replaces, the canonical External
Acquisition Receipt. Use
`templates/devrules/design-evidence-bundle.template.json` and validate against
`design-evidence-bundle.schema.json`. Store observations and fit decisions only,
not article bodies, screenshots, source code, credentials, personal data, URL
queries, or local absolute paths.

```bash
# Read-only preview. No review workspace is created.
node devrules/scripts/design-style-library.mjs absorb \
  --source <isolated-source> --source-url <canonical-url> \
  --revision <immutable-revision> --id <candidate-id> --json

# Write only the deterministic report and synthesis checklist after review.
node devrules/scripts/design-style-library.mjs absorb \
  --source <isolated-source> --source-url <canonical-url> \
  --revision <immutable-revision> --id <candidate-id> \
  --out <empty-review-directory> --apply

# Browser observation only; a local source directory is optional.
node devrules/scripts/design-style-library.mjs absorb \
  --evidence <design-evidence-bundle.json> --id <candidate-id> --json
```

## 2. Complete rights, identity, and privacy review

License discovery is not permission inference. Record license scope, attribution,
trademark/brand constraints, font and asset licenses, privacy risk, and any
uncertainty. Use `reference-only` when reuse rights are absent or unresolved.

Reference-only intake permits learning high-level composition, semantic roles,
workflow structure, and recurring design-system mechanisms. It does not permit
copying logos, icons, images, source bytes, distinctive brand treatments, product
copy, personal data, or close token-by-token reconstruction. Unresolved rights
block licensed reuse, not independent synthesis.

### Image, screenshot, and image-directory intake

For local PNG, JPEG, or WebP evidence, use `absorb-image` instead of repository
intake. The command accepts a file or directory and can repeat `--source`. It
inspects signatures, dimensions, hashes, and embedded A1111, ComfyUI, Fooocus,
NovelAI, or generic generation metadata without executing source content. The
review workspace is private because exact embedded prompts may contain creator
identity, personal data, copyrighted expression, or source-specific content.

Before shared publication, derive `image-source-manifest.public.json`: retain
only image hashes, dimensions, format, generator/tool presence, and digests of
embedded evidence. Exact prompts, parameter values, image bytes, source-relative
paths, and absolute paths must be absent. Bind `image-style-analysis.json` to the
canonical public-manifest digest.

Before claim decomposition, review `visual-semantic-profile.json`: classify the
artifact, read the whole-image hierarchy and intent, separate source content
from portable visual language, and record distinct image, runnable-UI, and
game-art fit. For each image, then observe only visible evidence and record
claims on the governed axes: medium, composition, color, line/shape, lighting,
depth, texture/material, typography, imagery, motion, UI layout, UI components,
camera, silhouette, worldbuilding, gameplay readability, asset production, and
rendering. Every claim requires a stable key, observation, portable mechanism,
image/UI/game-art targets, normalized
region or visual plane, confidence, and an explicit portability class. Mark
subjects and scene facts as `content`; artists, people, brands, characters,
products, logos, and distinctive source identity as `identity`; uncertain claims
as `unknown`. Those classes are retained for audit but excluded from Style DNA.

Multi-image synthesis uses strict-majority support and a mean-confidence floor.
Outliers cannot enter the core. One-image synthesis is allowed but remains
`single-reference`; it cannot support a verified fidelity claim until round-trip
evidence exists. Compile image-generation, runnable-UI, and production-game-art
recipes from the same macro-and-pixel-bound Style DNA v2 so target adapters stay
traceable and cannot drift independently.

## 3. Reconcile patterns into template archetypes

Cluster sources by user need and visual grammar rather than by brand name. For
each proposed archetype, record:

- audience, job, content density, hierarchy, and representative surfaces;
- semantic colors, typography jobs, spacing rhythm, grid, shape/depth, motion,
  states, accessibility constraints, and negative rules;
- which source signals were retained as portable principles, rejected as
  implementation accidents, or excluded as identity-specific;
- `suitableFor` and `notFor` boundaries so application remains intentional.

When motion is material, describe a motion language rather than naming a
library: trigger, state sequence, changed properties, duration or continuous
mapping, easing, spatial path, interruptibility, reduced-motion fallback, and
narrow-viewport fallback. Design Packs own the visual rhythm and motion tokens.
Experience Packs own stateful interaction and navigation outcomes. GSAP,
Three.js, WebGPU, native animation APIs, and similar tools belong to platform
adapters and remain replaceable.

Do not mechanically average unrelated systems. Prefer a small set of coherent,
visually distinct templates over a large set of near-duplicates.

## 4. Author Design Pack v2 independently

Follow `design-hub/styles/README.md`. Author original values and examples; do not
copy source files into the pack. A candidate contains:

- `style.json` identity, rights, suitability, file map, and source receipts;
- `DESIGN.md` rationale and rules pointing to `design.tokens.json`;
- DTCG `design.tokens.json` with primitive and semantic aliases;
- `evidence.json` with immutable receipts and editorial decisions;
- `application.md` with fit, mapping, exclusions, and QA;
- `preview/recipe.json` and optional authored preview styling;
- deterministic generated `dist/` artifacts.

Build and validate before publication. Visually inspect representative content,
components, forms, states, responsive behavior, contrast, focus, overflow, and
reduced motion. A valid JSON file or exit code alone is not visual acceptance.

## 5. Publish and apply through separate gates

Publishing into the shared library is a distinct write. Review the complete diff,
rights conclusion, generated manifest, screenshots, and validation evidence.
Dry-run publication first; never overwrite an existing id. Applying a published
style to a project is another dry-run-first operation and must preserve differing
project files as conflicts.

## Completion evidence

- exact source receipt and deterministic absorption report;
- validated observation bundle when runtime behavior informed the result;
- rights/identity/privacy conclusion and explicit excluded materials;
- independently authored Design Pack v2 source files;
- for image-derived packs, redacted public manifest, reviewed macro semantic
  profile, per-image observations, deterministic Style DNA v2, and image, UI,
  and game-art prompt recipes;
- byte-stable build, lint, package validation, and offline preview evidence;
- representative visual review with any limitations recorded;
- unchanged source and overwrite/conflict protection evidence;
- publication/application status stated separately from local readiness.
