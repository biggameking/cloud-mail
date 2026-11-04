---
title: App Store Poster Rendering Contract
description: Reusable boundary between campaign decisions, project visual configuration, and deterministic screenshot-poster mechanics.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# App Store Poster Rendering Contract

Use this contract when a project needs more than one App Store poster, device
class, or locale. It keeps the campaign's meaning and visual identity in the
project while making the repeated production mechanics deterministic and
reviewable.

## Responsibility split

| Owner | Contract |
| --- | --- |
| Creative workflow | Decides when copy, product truth, captures, visual review, and localization are allowed to advance. |
| Campaign plan | Stores the approved story rows, pain/scenario alignment, evidence links, locale/device matrix, and visual tokens. |
| Rendering script | Reads the plan and raw-capture manifest, validates inputs, composes each poster, and emits outputs plus provenance. |
| Independent verifier | Reconstructs the matrix, checks every output and hash, and reports missing or blocked cells. |

Do not put product-specific marketing judgment in a generic renderer. Do not
put deterministic geometry, file inventory, or locale checks only in prose.

## Input contract

The renderer receives one explicit configuration object or equivalent files
containing:

```text
campaign source locale and target locales
declared device/platform targets and accepted output dimensions
confirmed story IDs in order
headline/subhead and pain -> scenario -> need -> feature -> proof rows
product-truth, raw-capture, build, device, and rights references
project visual tokens: typography, palette, grid, background variants,
  screenshot coverage, corner treatment, shadow, and composition grammar
```

The renderer may select a page's configured background variant or layout grammar,
but it may not choose a new claim, rewrite an approved headline, or substitute
an available screenshot for a missing story.

## Shared mechanical invariants

Every render must:

1. derive page identity and page count from the confirmed story IDs, never from
   the number of ready captures and never from a fixed six/eight-page list;
2. bind each raw frame to the current build, exact device, complete-screen
   status, app UI locale, and visible system UI locale;
3. reject locale mismatches unless the manifest contains an explicit,
   device-scoped exception that names the actual visible system locale and
   reason;
4. preserve the complete portrait or landscape source frame as declared by the
   device contract; do not repair orientation with a crop or black band;
5. keep the submitted poster canvas square and apply rounded corners only to
   the embedded real UI, unless a reviewed complete device shell or intentional
   full-bleed treatment is selected;
6. keep screenshot coverage, headline hierarchy, and safe areas within the
   project visual tokens while rejecting black frames, left accent bars, and
   redundant page numbers;
7. emit deterministic output files, a contact sheet, a provenance/generation
   manifest, source/final hashes, dimensions, color/alpha facts, template ID,
   story order, background variant, locale, build, and device references;
8. run an independent matrix inventory after rendering and fail closed on
   duplicate, missing, stale, unexpected, or sidecar files.

## Production order

1. Approve the complete source-locale copy matrix.
2. Capture and review the source-locale reference set on each required device
   class; fix the template or copy once at this stage.
3. Freeze the accepted visual tokens and renderer version.
4. Capture each target locale's app and system UI from the same release
   candidate; do not wrap translated copy around source-language UI.
5. Batch-render the declared locale × device matrix.
6. Report expected versus actual cells as
   `device/platforms × locales × confirmed stories`, then run full-size,
   thumbnail, and contact-sheet review before any provider upload.

## Project adaptation rule

Projects may choose a different palette, font family, background rhythm,
composition grammar, screenshot scale, or device treatment. Those choices
belong in the campaign plan's `visualSystem` and are reviewed as creative
decisions. The shared mechanics—input validation, locale/build/device binding,
layout math, rounded screenshot treatment, export, hashes, and matrix
accounting—stay deterministic and portable. A new project style should create
new configuration values or a named reviewed grammar, not a silent fork that
weakens the common gates.
