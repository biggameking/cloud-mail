---
title: Logo IP Mascot Profile
description: Optional project-owned profile for extremely simplified, rounded mascot-logo exploration and target-size QA.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Logo IP Mascot Profile

Use this profile only after `workflows/logo-app-icon-generation.md` selects an
IP mascot as the intended logo direction. It refines that workflow; it does not
own brand approval, model selection, final candidate acceptance, provenance,
platform packaging, or legal clearance.

## Source And Authority Boundary

This native profile independently adapts portable design mechanisms studied in
[`s1dashu/ip-as-logo-skill`](https://github.com/s1dashu/ip-as-logo-skill/tree/acb834c717bcd0a487c49732d08397ba280d690b)
at commit `acb834c717bcd0a487c49732d08397ba280d690b` (MIT). The retained source
notice is in `logo-ip-mascot-profile.MIT.txt`.

The pinned source is evidence and an optional adapter, not a runtime dependency
or update channel. Do not install or update it automatically. If a host already
exposes `ip-as-logo` and the current task selects it, use it only to propose
directions or generate independent raw candidates. Record the exact loaded
revision or digest. Every result still passes the devrules single-master,
critique, selection, rights, target-size, and packaging gates.

The native profile remains fully usable when the external skill is unavailable.
Upstream provider preferences, mandatory confirmation turns, automatic
parallelism, SVG prohibitions, and its deliver-every-draw-without-review policy
are not devrules authority.

## Ground The Mascot In Product Truth

Start from the product promise, audience, personality, current brand authority,
target contexts, and rights constraints. If the user names a subject, preserve
it and vary treatments. Otherwise propose subjects or metaphors that each map
to a different product attribute; do not manufacture novelty with an obscure
creature or arbitrary object.

A useful default exploration is three concise directions and two independent
candidates per direction. Treat three and six as comparison heuristics, not a
hard batch contract. An explicit user quantity, distribution, subject, palette,
or composition wins. Do not add another confirmation turn when the current
request already authorizes candidate generation.

Describe each direction as:

```text
<subject> — <product connection> — <single defining feature>
```

## Native Visual Grammar

- Build one dominant continuous silhouette from roughly four to seven large,
  rounded forms. Merge or remove anything that does not carry identity,
  expression, or recognition.
- Keep at most one dominant species- or object-defining feature. Retain both
  members of paired identifying features when they are semantically required.
- Prefer a large head, compact proportions, broad cheeks, widely spaced simple
  eyes, and a calm friendly expression. Add one tiny mouth only when it improves
  the expression.
- Remove fur strokes, feathers, scales, plates, screws, buttons, labels,
  texture, outlines, highlights, and anatomical explanation that becomes noise.
- Replace sharp points, thin tails, antennae, narrow gaps, fragile smiles, and
  needle-like tips with visibly blunt, stable forms.
- Require an immediately readable black silhouette and recognition at
  `32 × 32`. Enlarge, merge, or remove any feature that disappears at that size.

## Color, Canvas, And Composition

The default palette uses two purposeful character color families and one solid
background family. Reuse character colors for facial marks. Incidental tonal
variation inside a family is not a new semantic color. A user-provided palette
or color count overrides the default when contrast and small-size recognition
remain credible.

Keep the background flat, uniform, and clearly separated from the silhouette.
A restrained background or barely perceptible soft depth may support the form,
but scenery, material rendering, dramatic bevels, gloss, extrusion, external
cast shadows, and decorative frames compete with the mark.

For this profile, lower-left and lower-right emergence are useful default
composition tests: keep the upright character visually dominant, occupying
about 85–95% of the square, and allow deliberate bottom/side cropping. These
are profile heuristics rather than universal logo rules. Use a centered or
different composition when the user or selected concept requires it.

## Model-Neutral Prompt Compilation

Keep product and brand intent in the surrounding brief and provenance record.
The image-model prompt should describe the visual content directly, without
asking the model to draw a presentation board, logo mockup, app-icon frame, or
contact sheet. This is a prompt-focus technique, never a way to conceal intent
from the user, bypass provider policy, or omit rights constraints.

Create a project-owned plan from
`logo-ip-mascot-plan.template.json`, then compile independent prompts:

```bash
node devrules/scripts/logo-ip-mascot-prompt.mjs \
  --file <project-relative-plan.json> --json
```

The compiler validates grounded directions, color roles, variant count, and
corner assignments, then emits one standalone prompt per candidate. It does
not choose a provider, call an image model, inspect outputs, approve a
direction, or create final artwork.

## Profile QA

In addition to the parent logo workflow, inspect each candidate for:

- recognizable subject and product connection at `32 × 32`;
- one retellable defining feature rather than an illustrated feature list;
- a heavy rounded silhouette with no fragile gaps or accidental sharp tips;
- visible paired identifying features where applicable;
- purposeful semantic color masses and clean subject/background separation;
- facial marks that remain subordinate to silhouette and expression;
- composition that feels deliberate rather than merely cropped; and
- survival in black silhouette, monochrome, inverse, and target platform masks.

Candidate generation is stochastic, but final acceptance is not. Preserve all
requested outputs for comparison when useful; reject, refine, or regenerate
only through the parent workflow's evidence-based selection and user/project
authority.
