---
description: Reverse-engineer macro art direction and pixel evidence from image, UI screenshot, game art, URL, or directory evidence into a named reusable image, product-UI, and game-art system.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Workflow · design-reconstruct-image-style（视觉反推命名风格）

## Activation and outcome

Use when the user supplies one or more images, screenshots, a local directory,
or an image/community URL and asks to analyze, reverse-prompt, name, save, reuse,
reverse or reproduce a web/App UI, or apply the style to image generation,
product UI, game key art, game concepts, or production assets.

The outcome is a named Design Pack v2 with a redacted source receipt, reviewed
whole-image semantic profile, per-image pixel observations, deterministic Style
DNA v2, separate provider-neutral image, runnable-UI, and production-game-art
prompts, DTCG tokens, offline preview, rights boundary, and fresh cross-target
round-trip evidence. It is not an attempt to identify or imitate an artist, copy
a product, infer gameplay, or preserve source subject matter.

Resolve and read the maintained `visual-style-reconstruction` Skill before
acting. It owns the macro-first evidence method, Style DNA boundary, target
adapters, naming contract, and round-trip acceptance. Pair it with
`ui-fidelity-engineering` for exact UI implementation and `ui-visual-quality`
for fresh product art direction; those Skills do not replace this workflow's
image and game-art evidence gates.

## 1. Resolve evidence through the authorized lane

Local files and directories enter `absorb-image` directly. For a URL, follow
`rules/browser-execution-lane.md` for visible or interactive evidence: use
account-paired Chrome directly for ChatGPT web, and the in-app-first route with
its exact-profile Chrome fallback for other sites.
Download or capture only the authorized image evidence into an isolated local
review location; record the canonical URL, immutable revision or content hash,
rights status, and acquisition receipt. Do not make the local Node script control
a browser or silently crawl a community.

Run `absorb-image` without `--apply`, review its bounded inventory, then write the
private intake report to an empty review directory. Do not publish that private
report because embedded generator metadata can contain exact prompts, identity,
personal data, and source-specific expression.

## 2. Prepare a public analysis workspace

Run `prepare-image` dry first, then with `--apply`. It generates only a redacted
public manifest, a draft analysis JSON, and a checklist. The public manifest
retains image hashes, dimensions, format, tool presence, and metadata digests;
it contains no image bytes, paths, exact prompts, model names, seeds, or parameter
values.

The style id is stable kebab-case. The display name may be bilingual. Describe
the portable language without a creator, brand, product, character, or source
subject name.

## 3. Classify and understand the whole image first

Review `visual-semantic-profile.json` before treating individual pixels as a
style answer. Classify output category, artifact class, visual style, technique,
scene context, mood, keyword family, and—when applicable—game asset role. Record
the whole-image focal hierarchy, composition logic, narrative or product intent,
and how the style is expressed across the frame. Then name only the portable
visual language, its signature mechanisms, exclusions, ambiguities, and separate
fit for image, runnable UI, and production game art.

Use the 24 original semantic presets as discovery aids, not as evidence. A
preset may suggest vocabulary or an industrial recipe; it must not predetermine
the source classification. Record counter-evidence and keep artifact class
separate: a generated UI screenshot is not runnable UI, game key art is not a
production asset, and a poster is an output category rather than an art style.

Change semantic-profile status to `reviewed` only after content identity, artist
or brand identity, trademark or product copy, privacy, and all three target-fit
boundaries are complete.

## 4. Perform evidence-backed pixel decomposition

Inspect every image with the host's native vision capability. For each applicable
axis—medium, composition, color, line/shape, lighting, depth, texture/material,
typography, imagery, motion, UI layout, UI components, camera, silhouette,
worldbuilding, gameplay readability, asset production, and rendering—record:

- a stable visual-mechanism key;
- what is visibly present, without guessing hidden tools or intent;
- a portable implementation or generation mechanism;
- image, UI, and/or game-art target applicability;
- confidence and a full/foreground/midground/background or normalized region;
- `core`, `conditional`, `content`, `identity`, or `unknown` portability.

Populate literal content and identity boundary terms. Subjects, scenes, copy, and
objects do not become style. Artists, brands, people, logos, characters, product
identity, and distinctive trade dress never become portable directives. Compare
all references. Assign crops, near-duplicates, prompt bursts, and closely related
variants to one `evidenceFamily`; strict-majority support is counted across
independent families, never raw file count. The support floor and confidence floor
decide the core; outliers remain visible in exclusions. One independent family
remains provisional even when it contains many images.

Change analysis status to `reviewed` only after every image, rights, privacy,
identity, content-to-style boundary, semantic-profile digest, and applicable
game-production claim is complete.

## 5. Compile and attach without drift

Run `synthesize-image` dry first, then apply. It deterministically binds the
reviewed semantic profile and pixel analysis into Style DNA v2, structured
image/UI/game-art recipes, and rendered prompts. Do not edit those derived files.
Re-run from the reviewed source documents instead.

Independently author the rest of the Design Pack v2: DESIGN rationale, DTCG
tokens, evidence, application guidance, representative preview recipe, and
negative constraints. The pack's `sources` must cite the public manifest's
immutable revision; reference-only evidence requires reference-only pack rights.

Run `attach-image` dry first, then apply. Build, validate, lint, rebuild the
catalog, and review the entire diff. Shared publication remains a separate gate.

## 6. Prove image, UI, and game-art transfer

Use `find` or `show` to resolve the named style. Generate at least one fresh image
with a subject absent from the references and implement at least one fresh UI
surface with representative content. Produce at least one fresh game-art result
for a declared gameplay camera and asset role; where the target is a production
asset, include an asset sheet or other handoff-ready deliverable rather than key
art alone. Preserve the same Style DNA while changing content and target. Compare
reference/current evidence for composition, palette, line/shape, material,
depth, typography, density, camera, silhouette, gameplay readability, and asset
consistency; verify that quarantined identity and content do not reappear.

For UI, inspect exact representative wide and narrow viewports, focus, contrast,
overflow, content stress, component states, and reduced motion. For images,
inspect prompt adherence, subject preservation, negative constraints, and whether
style survives a materially different subject. Record source and output hashes,
review cases, limitations, and a fidelity status. A schema-valid pack without
fresh outputs is not visually accepted.

For game art, inspect camera fit, role silhouette, value grouping, faction or
state signals, worldbuilding grammar, material readability, animation or variant
needs, asset dimensions, pivot/scale, renderer or engine constraints, and the
difference between concept promise and production feasibility. Do not treat an
attractive splash image as proof of gameplay or asset readiness.

For UI reverse/reproduction, first identify whether the source is a concept
image, a browser screenshot, or a running product. Reconstruct product structure,
content hierarchy, components, states, responsiveness, and accessibility—not
only its visible pixels. Any behavior not present in the evidence remains an
explicit project decision rather than an inferred source feature.

For a shared devrules style, add or update a rights-safe case under
`design-hub/evaluation/image-style-cases/`, then run
`node scripts/design-image-style-evaluation.mjs --case <style-id> --json`. The
case must pin original/reference rights, every image and screenshot hash, exact
dimensions, Style DNA and prompt digests, prompt iteration receipts, structured
axis verdicts, wide/narrow browser evidence, contrast, focus, overflow, and
reduced motion. Keep failed iterations as diagnostics. Do not replace these named
gates with an unexplained aggregate fidelity score.

For a shared UI reverse/reproduction claim, add or update an isolated,
rights-safe case under `design-hub/evaluation/ui-reconstruction-cases/`, then run
`node scripts/design-ui-reconstruction-evaluation.mjs --case <case-id> --json`.
The case must prove screenshot-only analysis, isolated runnable code, exact wide
and narrow browser evidence, several recomputed pixel axes, interaction and
accessibility, source isolation, and threshold/geometry/hash tamper rejection.
Passing the image/game-art evaluator does not substitute for this UI case.

## Completion

- URL/local acquisition followed the authorized lane and exact source revision.
- Private metadata stayed private; the public manifest passes its schema and
  contains no raw image, path, exact prompt, or parameter value.
- Every image has reviewed claims and an audited evidence family; core entries
  have independent-family support, confidence, targets, and regional evidence.
- Content, identity, unknowns, and outliers are excluded from both prompts.
- Image, UI, and game-art recipes compile from one macro-and-pixel-bound Style
  DNA v2 and stale edits fail; v1 packs remain readable.
- The named pack builds, validates, catalogs, discovers by name, and applies
  conflict-safely with tokens, DNA, structured recipes, and rendered prompts.
- Fresh image, UI, and game-art round trips pass visual, responsive,
  accessibility, gameplay-readability, production, rights, and identity-leakage
  review before a fidelity claim or shared publication.
- The corresponding image/game-art and UI-reconstruction real-artifact cases,
  plus negative hash/threshold/geometry tamper, boundary-leakage, source-
  isolation, and review-inflation self-tests, pass.
