---
name: ui-visual-quality
description: Design, implement, redesign, or audit user-facing interfaces with deliberate visual direction and fresh rendered evidence. Use for UI, page, component, website, native or cross-platform app, dashboard, styling, hierarchy, polish, responsive design, visual-quality repair, aesthetic-reference work, or complaints that an existing UI is ugly, inconsistent, generic or repeatedly needs detail corrections. Pair exact screenshot/Figma/live-site reproduction with the governed reference-reproduction workflow; do not use for backend-only or nonvisual tasks.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# UI Visual Quality

Treat visual quality as part of UI correctness. Preserve the product's real
tasks, content, behavior, accessibility, platform conventions, and active design
authority while making the rendered result coherent, intentional, and specific
to this product.

## Decide visual production before implementation

When a reference or brief includes a distinctive subject, illustration, image,
model, material, texture, or atmosphere, decompose each affected surface into
named visual regions before choosing the page form or renderer. Read
[visual-production.md](references/visual-production.md) for the region-level
route decision and sample gate. The decision is not a requirement to make every
UI 3D or to turn ordinary controls into assets; it is a requirement to choose
the production method that can actually deliver each visible demand.

For devrules-governed work, every new UI contract includes `visualProduction`.
Ordinary controls or typographic changes use the explicit `native-geometry`
route; this does not require generating images or building 3D assets. Emit the
project's `visualProduction` contract through its compiler with
`schemaVersion: 1`, `stage` (`sample` or `integration`), `intent` (`delivery`
or `technical-prototype`), and per-region role, visual demand, route, and
capability. Keep sample reviews as repository-relative artifact references with
path and SHA-256, bound to the compiler's returned `visualProductionDigest`.
Do not expand complex visual implementation until the core asset and a
representative actual-size composition pass; functional work may proceed in
parallel.

## Respond to dissatisfaction in existing UI

When the user rejects the current UI or reports recurring inconsistency, read
[existing-ui-refinement.md](references/existing-ui-refinement.md). Diagnose
project-standard conformance and overall visual direction independently, bind
findings to existing shared owners and acceptance criteria, and continue the
authorized repair through the existing project refactor workflow. A complaint
triggers diagnosis; an explicit read-only limit remains authoritative.

## Select the operating mode

- **Established direction:** make the smallest change through the project's
  existing tokens, components, assets, and visual language.
- **Open direction or broad redesign:** derive and compare concrete visual
  directions before committing to a page shape. Read
  [direction-and-composition.md](references/direction-and-composition.md), and
  make the visual production decision before locking a composition around an
  unresolved asset.
- **Reference study:** extract portable structure and visual reasoning without
  promising pixel equivalence. When category conventions, onboarding,
  monetization, or another journey matters, compare complete flows across
  several relevant products rather than collecting isolated screenshots. Read
  [reference-study.md](references/reference-study.md).
- **Exact reproduction:** follow the repository's governed screenshot, Figma,
  or live-site reproduction workflow. Keep hash-bound reference/current/diff
  evidence and a structured cross-check verdict. Use a fidelity Skill when its
  complete runtime is available; do not substitute a loose redesign or a
  metadata-only Skill shell.
- **Audit or repair:** diagnose the rendered surface, rank visible defects, and
  repair the highest-impact family first. Read
  [anti-template-diagnostics.md](references/anti-template-diagnostics.md).

Do not create a new visual system when the project already has a healthy one.
Do not let a weak existing implementation overrule an explicit design source.

## Establish intent before form

Recover from the request, repository, and real product evidence:

- primary user, task, entry condition, desired outcome, and P1/P2/P3 content;
- target platforms, viewports, input modes, appearance modes, and relevant
  loading, empty, error, permission, success, and recovery states;
- implementation stack, native hosts, generated-project boundaries, and the
  repository-native build, preview, run, and capture lanes;
- authentic copy and data, approved assets, and protected behavior;
- active design authority and reusable component/token owners; and
- what must remain unchanged.

For open visual work, define one short direction card: tone, density, structural
family, hierarchy strategy, type roles, palette logic, imagery/material stance,
motion stance, one memorable product-specific move, and an anti-reference. Avoid
empty labels such as "clean", "modern", or "premium" without observable
choices.

## Separate platform target from implementation stack

A platform target is not an implementation framework. An Apple application may
be implemented with SwiftUI/UIKit/AppKit, React Native or Expo, Flutter, Kotlin
or Compose Multiplatform, a Web/hybrid host, or an engine-backed UI. Android and
Web products have the same separation between target and stack.

- Platform and distribution targets own conventions, safe areas, accessibility,
  permissions, packaging, signing, store, and runtime acceptance.
- The actual source stack owns components, layout APIs, state adapters,
  generated projects, hot-feedback tooling, tests, and implementation review.
- Preserve a healthy project-native stack. Do not migrate to SwiftUI, React
  Native, Flutter, or another framework merely to satisfy a visual-quality task.
- Route implementation checks through the source stack and bind the final claim
  to every target platform actually claimed. A portable-code preview or desktop
  sandbox is not Apple Simulator/device proof.

## Compose structure with visual production

Choose a page or surface structure from the content relationships and task, not
from the product category. Decide reading order, primary axis, grouping,
disclosure, density, and responsive transformation before selecting decorative
finish. For an essential visual region, decide its production route in parallel
so a fake subject or unresolved material does not determine the composition.

Keep these visual axes independently intentional:

1. macrostructure and content sequence;
2. alignment, proportion, and negative-space distribution;
3. typographic roles and hierarchy;
4. palette, contrast, and emphasis budget;
5. component shape, borders, depth, and control voice;
6. imagery, illustration, texture, or data-visualization role; and
7. motion and state feedback.

Distinctiveness should come from a coherent combination of these axes, not one
novel effect. When a broad brief has several plausible directions, compare two
or three low-cost, structurally different candidates with the same authentic
content. Do not generate variants for a routine change whose direction is
already settled.

## Build production UI

- Reuse or extend the nearest healthy semantic owner before adding a parallel
  local component or token dialect.
- Implement through the repository's actual framework and native-host
  boundaries; keep generated platform projects generated unless the project
  explicitly owns them as editable source.
- Use real controls, data paths, copy, and interaction states. Do not ship a
  visually polished dead surface.
- For delivery work, do not use assembled basic shapes, default materials, or
  placeholders to stand in for a required complex subject, regardless of
  whether the renderer is CSS, SVG, Canvas, WebGL, Three.js, Blender, or
  another stack. Native geometry remains appropriate for simple geometric
  visuals, ordinary controls, and an explicit implementation-only technical
  prototype; a `look_and_feel` prototype still needs the visual-quality gate.
- Keep accessibility semantics, focus, keyboard/touch operation, text scaling,
  localization expansion, reduced motion, and safe areas intact.
- Make responsive behavior reprioritize and recombine content; do not merely
  shrink a desktop composition.
- Use one coherent icon and asset language. Record provenance and rights for
  fonts, images, icons, and generated assets.
- Keep product capability, navigation, data behavior, and service contracts out
  of a visual-only change unless explicitly authorized.

## Close the visual evidence loop

After a meaningful implementation pass, render the actual surface. Never grade
an imagined screenshot from source code or accept a self-reported score as
visual proof. Read [visual-evidence-loop.md](references/visual-evidence-loop.md)
and apply the visual-production sample review when that route is in scope.

Treat evidence folders as candidate inputs. Artifact count, iteration count,
report length, and an Agent-authored `APPROVED` or numeric score never establish
quality. For a reference-bound claim, recompute artifact hashes, verify that the
comparison consumed the same reference/current bytes, close the declared
surface/state/viewport matrix, and reconcile diagnostics with the structured
perceptual rows. A material contradiction makes the verdict `fail` or
`not_observed`; it cannot be converted into a pass by adding prose.

Use this loop while material defects remain in scope:

```text
intent/reference -> implementation -> fresh render -> pixel-level critique
-> dominant residual family -> bounded correction -> fresh render
```

Inspect representative desktop and mobile/device sizes plus the most revealing
non-happy state. Add appearance, locale, text-size, input, or reduced-motion
variants when they can materially change the result. When the claim concerns
motion, gesture, scrolling, keyboard movement, sheet behavior, or transitions,
capture and operate the complete dynamic path; still images prove layout, not
motion quality.

Judge the pixels and behavior for:

- product specificity and fidelity to the selected direction;
- first/second/third hierarchy and task discoverability;
- composition, alignment, proportion, rhythm, and overflow;
- type, color, imagery, icon, border, depth, and motion coherence;
- state clarity, interaction affordance, and responsive transformation; and
- conspicuous generic-template patterns or accidental inconsistencies.

Fix the dominant residual class first. Avoid random multi-axis tweaking that
makes it impossible to tell what improved. Re-render after the correction.

## Claim boundaries

- Source inspection can prove ownership and likely drift, not rendered quality.
- A screenshot can support visual claims, not interaction, motion feel, or
  accessibility.
- A single viewport or happy state cannot prove responsive or state quality.
- Automated similarity cannot decide product appropriateness or aesthetic
  coherence by itself.
- Exact fidelity needs a stable reference/current comparison and compatible
  alignment or diff method; concept images need art-direction review instead of
  arbitrary pixel thresholds.
- A manual verdict cannot overrule failed critical geometry, typography,
  interaction, data, or system-boundary evidence. Generated organic identity or
  atmosphere may be reviewed manually only when the remaining diagnostics are
  explicitly reconciled and the bound artifacts are current.

## Completion

Report the active visual authority and operating mode, the direction or
reference followed, the implementation stack and target platform, the visual
production stage and route decisions when applicable, the
surfaces/states/viewports rendered, the dynamic paths exercised when applicable,
the visible defects repaired, the repository-native checks run, and any visual,
interaction, accessibility, asset, or environment limitation that remains
unobserved.
Call the work complete only for the exact scope whose evidence cross-validates;
an evidence directory being populated is not a completion condition.
