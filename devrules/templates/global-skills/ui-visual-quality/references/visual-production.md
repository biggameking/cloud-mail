---
description: Region-level visual production routing, asset decisions, and sample gating for UI work.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Visual production

Use this reference before implementing a surface whose quality depends on a
recognizable subject, image, illustration, model, material, texture, lighting,
or atmosphere. It also applies when a reference image is supplied and when the
implementation route could change the perceived identity of the product.

The goal is to choose a production method that can produce the visible result.
It is not a requirement that every interface use 3D, an external asset, or a
specialist tool. Ordinary controls and genuinely geometric visual languages can
remain native and semantic.

## Decompose the visual work

Start with the active visual authority: an approved design, a supplied
reference, an existing product direction, or an explicitly authored brief.
Separate the surface into named regions before choosing a renderer. A page-wide
label such as “3D style” or “illustrated” is not enough; the hero subject,
background, supporting imagery, controls, data views, and state feedback may
need different methods.

For each region, make these decisions in the compiler's `visualProduction`
contract:

- **Role:** `core-asset` when the region carries the product's identity,
  narrative subject, recognizable object, or essential material; `interface`
  for controls, navigation, labels, ordinary data views, and supporting UI.
- **Visual demand:** `complex` when recognizable form, organic detail, spatial
  construction, material response, lighting, texture, or atmosphere is part of
  what the user is meant to perceive; `simple` when a small, intentional
  geometric vocabulary is the visual language or the region is an ordinary
  control.
- **Route:** choose one production route from the table below, with a concrete
  reason tied to the region's visible job.
- **Behavior:** distinguish a settled image or model from a timeline or live
  spatial interaction when the contract requests it.
- **Capability:** record the required route capability as `available`,
  `unavailable`, or `unverified` from current observation. Do not infer tool
  availability from a name, an installed package, or a proposed future setup.

Classifying a region as simple is a design decision that must be observable in
the reference or brief. It is not a shortcut for an unavailable asset workflow.
Classifying a region as interface does not make a complex identity asset safe to
omit.

## Use the governed entry when available

In a repository governed by devrules, locate the canonical input and contract
before implementation:

- `devrules/templates/devrules/ui-task-contract.template.json`;
- `devrules/templates/devrules/ui-task-contract.schema.json`; and
- `devrules/docs/ui-visual-production.md`.

When working in the template source repository itself, use
`templates/devrules/ui-task-contract.template.json`,
`templates/devrules/ui-task-contract.schema.json`, and the corresponding
`docs/ui-visual-production.md` path. Create the repository-relative task input
from the current template and validate it against the current schema. Compile
it through the existing UI owner:

```text
devrules ui contract --repo <repo> --input <repo-relative-json> --apply --json
```

Use the returned `visualProductionDigest` for every later sample review. The
compiler and its current route-specific, platform-bound artifact checks are the
authority; do not copy or invent a second schema in this Skill.

For a project without devrules or its compiler, record the same region decisions
in the existing brief or project contract and inspect the actual rendered
pixels yourself. Do not install tools automatically to manufacture a route, and
do not claim that an equivalent record has machine-enforced gates.

## Choose the route by visible requirement

| Route | Use when | Required evidence and boundary |
| --- | --- | --- |
| `existing-asset` | An approved or explicitly licensed raster image or vector asset is consumed directly as the visible content and already supplies the required subject and finish. | Record the exact source, license or permission, modifications, and why its crop, proportion, and material fit this region. |
| `generated-image` | A fixed illustration, organic subject, atmosphere, or art-directed composition can be delivered as a raster asset. | Generate or edit for the actual composition and inspect the result in context; do not use it when users must rotate, inspect, or change the spatial model at runtime. |
| `offline-3d` | Geometry, camera, lighting, material, or texture need authoring and a rendered 2D result is sufficient. | Build and render the asset through Blender or an equivalent route, then inspect the rendered subject and the target-size page composition. |
| `realtime-3d` | The user must rotate, zoom, inspect, or change a spatial scene, or runtime state changes the model or camera. | Use a real runtime asset with performance, input, accessibility, reduced-motion, and fallback evidence; a still image or offline render cannot prove live manipulation. |
| `native-geometry` | The reference intentionally uses simple geometric forms, diagrams, data marks, controls, or a coherent shape vocabulary. | Keep the geometry deliberate and semantic. This route cannot stand in for a complex required subject or material in delivery work. |

An existing model file used for modeling, offline rendering, or runtime spatial
manipulation is not an `existing-asset` route. Use `offline-3d` or `realtime-3d`
as appropriate, and record the existing model's source and provenance there.

Do not select a route because it is the quickest renderer. A Three.js scene
made from default primitives can still be a shape substitute, and a Blender
render can still be visually unfinished. The route must explain how the needed
silhouette, proportion, texture, material response, lighting, crop, and motion
will be produced.

## Enforce the delivery boundary

For `delivery` intent, a complex required subject or core asset must use a route
that can provide its identity and material detail. Do not ship assembled circles,
rounded rectangles, gradients, default materials, empty canvases, wireframes,
or other placeholders as a substitute. This rule applies regardless of whether
the output is written in CSS, SVG, Canvas, WebGL, Three.js, Blender, or another
renderer. Changing the renderer does not change the visual demand.

The allowed geometry cases are narrow and explicit:

- a `simple` region whose reference is intentionally geometric;
- ordinary interface controls, layout primitives, icons, and data marks whose
  semantics remain native; and
- an explicit `technical-prototype` whose sole purpose is implementation
  feasibility and whose exception records what will replace the stand-in and
  when that replacement is required.

The last case is not a general visual-quality waiver. A prototype with
`look_and_feel` or role validation in scope must meet the same complex-asset
standard as delivery work. Do not relabel a visual exploration as a technical
prototype to avoid producing the asset. When the contract exposes work-product
classification, the implementation-only exception must be explicitly
classified there as `kind: prototype`, with the sole
`prototypeFocus: ["implementation"]` and `classificationBasis` set to
`explicit` or `inherited`. `prototypeAuthority` must reference the current
user-approved constraint that authorizes the exception, and `prototypeExit`
must state the replacement or exit condition. Any `workProduct.prototypeFocus` containing `role` (role validation) or
`look_and_feel` maps to `intent: delivery`; it cannot use the technical-prototype
exception. This focus is distinct from a visual region's required `role` field.

## Handle missing capabilities honestly

Inspect the actual project and host capabilities before committing to a route.
Aggregate every capability required by the current stage: asset creation or
source access, the runtime or renderer, and the capture or inspection lane.
The region's aggregate capability cannot be `available` when any required
sub-capability is `unavailable` or `unverified`; describe the missing part in
the contract's `tool` and `provenance` decisions and retain the exact observed
state. Do not silently replace the route with native geometry, omit the core
asset, lower the visual demand, or claim that the result is complete.

An alternate route is allowed only after a new region decision explains why it
can still produce the visible requirement and preserves provenance and rights.
If no route is currently capable, leave the plan at `sample` or blocked, name
the missing capability, and state the next bounded verification. Integration
cannot promote an unresolved capability by implication.

## Pass a representative sample first

Use `stage: sample` to produce the core asset and place it in a representative
composition at the real target viewport or device size. Include the real page
background, typography, crop, contrast, neighboring controls, and the most
revealing state. Inspect the pixels at the size the user will see; an isolated
asset preview does not prove that the composition works.

Each `core-asset` and complex region that will affect the delivery surface needs
a sample review before visual implementation expands. Store the review as a
repository-relative artifact reference with its `path` and SHA-256. The review
must be bound to the current `visualProductionDigest` returned by the compiler,
so an old review cannot authorize a changed route, scope, target, or constraint.
Use the canonical compiler contract rather than creating a second schema in
this reference.

For a 3D sample, bind the current source model or scene together with its
rendered output; the capture record must identify the platform, viewport size,
and `pixelRatio` used for inspection.

The execution Agent owns the normal sample review: it must open the current
rendered asset and target-size composition, inspect the pixels, and record
concrete observations about the subject, material, composition, and integration.
Do not pause for user or human approval for an ordinary sample unless the
project's active authority explicitly requires that sign-off. A separate human
or evaluator may provide additional evidence, but is not the default substitute
for the Agent's own inspection. The review must identify the authority and
target viewport/state, confirm that the route remains suitable, and leave no
unresolved critical defect or stand-in. `pass` is a perceptual result of
inspecting the current pixels; the path and hash establish artifact identity
only. A numeric self-score, an `APPROVED` label, or a populated evidence folder
cannot replace that inspection.

Keep the plan at `sample` until the required sample passes. Functional wiring,
data work, and accessibility preparation may proceed in parallel, but do not
expand the visual implementation or claim integrated visual completion from an
unpassed sample. On failure, fix the responsible asset or revise the route with
an explicit reason, then render and review a new sample. A failed sample is
evidence that can overturn the original route; it is not a reason to tune around
the defect with padding, shadows, or extra shapes.

After the sample passes, move to `stage: integration`, use the accepted assets
in the real UI, and close the ordinary rendered evidence loop across the
declared responsive, state, appearance, and interaction cases. Continue to
judge the actual pixels and behavior; the sample gate does not make later
integration regressions acceptable.

Do not impose a universal FPS threshold or another default design value in this
workflow. Derive performance budgets, capture settings, and visual tolerances
from the claimed platform, route, interaction, and project authority, then
measure the relevant target when the claim depends on them.
