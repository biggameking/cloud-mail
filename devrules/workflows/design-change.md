---
description: Change existing visual or interaction design within the project's established design contract.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Workflow · design-change（调整现有视觉与交互）

Use this workflow for a focused visual, interaction, state, or copy change. It
does not require a repository to adopt devrules managed design tooling.

## 1. Confirm activation and scope

Classify the repository using `rules/design-agent-rules.md`.

- `project_native`: locate the existing theme, asset catalog, style definitions,
  component variants, or design documentation that owns the decision.
- `devrules_managed`: confirm the active `DESIGN.md`, declared generated files,
  and repository-defined design checks.
- If the task would change product capability, navigation, data behavior, or a
  broad user journey, stop treating it as a visual-only change and route to the
  appropriate product/architecture review.

Record what should remain unchanged, especially authentic content, accessibility
behavior, platform conventions, and existing brand assets.

## 2. Locate the decision owner

Change the narrowest authoritative source:

- a shared semantic value or asset when the intended effect is global;
- a component variant or local style owner when the effect is intentionally
  scoped;
- prose or component documentation when usage rules changed;
- `DESIGN.md` only in an active managed-design repository.

Do not edit a generated artifact or repeat the same literal across call sites.
Also do not force every legitimate one-off value into a token: brand, chart,
third-party, and platform-specific values may have a documented local owner.

### Preserve the accepted implementation route, not only the screenshot

Recover the actual source, assets, renderer/material owners and current runtime
capture before interpreting “continue”, “more detail” or “closer to the example”.
A prior assistant's renderer claim without those artifacts is not source
continuity. Search the available project/package first; if source is missing,
record that limitation and make any reconstruction explicit. Do not silently
restart from a previously rejected primitive-shape prototype.

Use the existing `visualProduction` decision in
`workflows/ui-execution-contract.md`, with the capability matrix in
`docs/ui-visual-production.md#capability-selection-and-route-continuity`.
Judge appearance and behavior together. An HTML delivery request specifies a
container, not permission to replace a spatial subject with CSS/SVG paths.
Conversely, a glass-styled form does not require a 3D engine merely because its
brief says “glass”. Keep ordinary controls as semantic native/DOM components.

Record an explicitly accepted route and rejected substitutions in the existing
constraint/feedback ledger, linked to current acceptance/regression criteria.
For a route correction or replacement, retain the approved visual and
interaction requirements, explain the capability/quality reason, and invalidate
its prior sample through the existing digest/review mechanism. No new workflow,
renderer allowlist, universal WebGL mandate or separate approval system is added.
A valid route is necessary where required, but never proves visual fidelity.

## 3. Inspect impact before broad replacement

Use repository-native search, dependency information, previews, or an existing
design diff tool to identify consumers of the changed source. If the repository
already declares a `designmd` or token-diff command, it may be used; do not invoke
`npx` or install a package merely to obtain a diff.

If an unrelated surface changes, split the semantic role or reduce the scope.
Do not hide the unwanted effect with an unowned override.

## 4. Preserve approved assets and bound state motion

For a state- or motion-only change to an existing control or navigation rail,
keep the accepted visual asset and interaction contract as the authority:

- Treat approved iconography, labels, and layout as protected unless the task
  explicitly changes them. A generated concept or preview image can illustrate
  an effect, but it must not replace the project's actual runtime assets.
- Implement selection feedback as a separate effect layer over or beside the
  existing asset. Keep the icon readable, preserve hit testing and semantics,
  and avoid redrawing or swapping the icon merely to make the animation visible.
- Clip the effect to the owning control or navigation-rail bounds, including
  its safe-area/container boundary. A glow, particle, ring, or reveal must not
  leak into content or outside the bottom menu bar unless that overflow is an
  explicit, accepted product decision.
- Keep the default motion quiet and short enough to confirm state without
  competing with navigation. Provide the project's reduced-motion outcome and
  verify that every declared visual variant produces a real, intentional
  difference rather than sharing one accidental implementation.

## 5. Verify

Discover checks from the repository rather than assuming package-manager design
aliases. Run the smallest relevant set, which may include native lint/build/tests,
token sync/check, component tests, and a preview.

Visually inspect fresh rendered affected surfaces with representative content
and relevant states. Compare the pixels to the stated intent or reference,
classify the dominant visible residual, and render again after the correction.
Include appearance modes, viewport/device sizes, text scaling, keyboard or
platform navigation, and reduced motion when the change can affect them.

For material/spatial work, also inspect the actual subject silhouette, wall/rim
thickness where relevant, lighting/reflections, transparency/occlusion and
state-dependent effects. Test a real operation that exposes the selected
capability: for example rotate an object or change a liquid level. A responsive
button or a loaded WebGL context is not evidence that those qualities match.
A reduced-motion or unavailable-GPU state must preserve understandable controls
and state without passing off a silent low-fidelity replacement as accepted UI.

Package the actual source and required assets with the preview entry point, or
bind them to an accessible repository revision. Capture that same artifact;
never pair a new source file with an older, better screenshot. Keep raw render
checks and unresolved differences in the existing evidence owner, not in a new
parallel scoring pipeline.

## Completion

- The intended visual/interaction change is owned by the project's existing
  design source and has no unexplained collateral effect.
- Generated files, if any, were regenerated only through the repository's
  declared command.
- Relevant project-native checks and visual/accessibility inspection passed, or
  limitations are explicit.
- Managed artifacts and commands are recorded as `N/A` when the project has not
  adopted them.
