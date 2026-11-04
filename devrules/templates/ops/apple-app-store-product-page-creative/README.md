---
title: Apple App Store Product Page Creative Kit
description: Project-owned plan and local audit interface for conversion-first App Store screenshot and preview campaigns.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
related_workflows:
  - devrules/workflows/apple-app-store-product-page-creative.md
  - devrules/workflows/apple-app-store-aso.md
  - devrules/workflows/apple-app-store-launch.md
---

# Apple App Store Product Page Creative Kit

Initialize one project-owned campaign plan at:

```text
docs/app-store/creative/<campaign-id>/creative-plan.json
```

The plan owns creative evidence, story, assets, composition, preview direction,
review state, and frozen hashes. New plans also carry a copy-first brief: the
approved copy contract freezes an ordered `confirmedStoryIds` matrix, and each
storyboard page uses the matching stable ID and aligns `painPoint`, `scenario`,
`userNeed`, `shippedFeature`, `proofSurface`, `headline`, and `subhead`, followed
by explicit copy and evidence statuses. The number of pages is derived from the
confirmed matrix; the storyboard must contain every approved copy row, including
planned or capture-needed blockers. It never authorizes App Store Connect
changes.

The reusable boundary between this plan and a project renderer is defined in
[`poster-rendering-contract.md`](poster-rendering-contract.md). Keep the
workflow's gates and the renderer's deterministic mechanics shared; keep the
project's copy, product evidence, palette, typography, background rhythm,
composition grammar, and device treatment in the campaign plan/configuration.

```bash
devrules apple creative init --repo <repo> --campaign <campaign-id>
devrules apple creative init --repo <repo> --campaign <campaign-id> --apply
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage capture
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage preflight
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage final
devrules apple creative render --repo <repo> --campaign <campaign-id> --stage capture --apply
devrules apple creative render --repo <repo> --campaign <campaign-id>
devrules apple creative render --repo <repo> --campaign <campaign-id> --apply
```

`init` and `render` default to dry-run. `audit` is read-only. `preflight`
checks truth, copy approval and exact confirmed-copy/storyboard parity,
first-three story, asset fitness, causal hero fit, visual-system and safety
readiness before composition. The copy contract is source-locale-first and requires strict
matching between the campaign locale, overlay copy, app UI, and system UI. A
page marked planned or capture-needed stays visible as a gap and is not
composed as a final poster. Use the `capture` stage to emit an actionable
page-scoped capture queue; `capture-needed` is work to perform, not a failed
capture command. A ready-only subset is an explicitly incomplete evidence
preview, never a complete campaign. `final`
additionally checks review surfaces, self-critique, output files,
alpha/dimensions, hashes, freeze integrity, preview facts plus a media-
inspection receipt, and reproducibility evidence.

The capture route must use the current product build on the declared device
and record complete app/system UI with the campaign locale. Each evidence row
records `buildRef`, `deviceRef`, `screenCoverage=complete-screen`, the exact
page `proofSurface`, and a concrete `featureState`; a generic settings panel or
partial screen is not feature proof. The capture stage also resolves every
accepted capture reference as a repository-local regular file, so a stale or
missing file becomes a recapture queue item instead of a false pass. The creative gate
reports missing evidence; the device resource gate separately admits the
actual build/install/capture process from a fresh live snapshot. Missing
evidence must never be relabeled as resource pressure, and `final` remains
strict until every confirmed story row has current evidence.

The starter visual system is screenshot-led: keep the submitted poster canvas
square, use real product UI at a readable hero scale, and apply rounded corners
only to the embedded screenshot (or use a complete device shell). Keep the
treatment free of arbitrary black frames, left accent bars, and redundant page
numbers. Projects may replace the inner treatment only with an explicitly
reviewed, coherent alternative such as intentional full bleed; the outer
submitted canvas remains square.

The renderer is executable code, not prose: it validates the frozen copy and
raw-capture manifests, composes the configured visual system, emits one
record per locale × device × confirmed story, and writes hashes, dimensions,
contact sheets, and provenance. The plan/workflow remains the authority for
why a page exists and whether it may advance; the renderer must never infer
page count from available screenshots or make a six/eight-page list its hidden
authority.

`render` writes only deterministic audit views under:

```text
docs/app-store/creative/<campaign-id>/generated/
```

It does not create artwork, launch a simulator, call an image model, modify the
product, or upload media. An Agent executes the workflow's bounded capture and
creative-production actions, then uses this kit to prove readiness.
