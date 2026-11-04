---
description: Claim-matched rendered UI evidence, critique, residual repair, and acceptance guidance.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Visual evidence loop

Use this reference whenever implementation or repair makes a visual-quality
claim. For region-level asset and renderer choices, pair it with the
visual-production reference.

## Evidence layers

Keep each proof attached to the claim it can support:

1. **Authority and source:** design documents, tokens, components, assets, and
   product requirements establish intent and ownership.
2. **Static implementation:** source and computed styles reveal semantics,
   likely drift, values, and responsive rules.
3. **Rendered pixels:** fresh screenshots expose hierarchy, rhythm, clipping,
   wrapping, contrast, asset fit, and visual coherence.
4. **Geometry or reference comparison:** bounds, baselines, overlays, and diffs
   support alignment or fidelity claims when environments are compatible.
5. **Interaction evidence:** operating the surface proves affordances, feedback,
   focus order, state transitions, interruption, reversal, and recovery.
6. **Accessibility evidence:** automated checks, keyboard runs, accessibility
   trees, assistive technology, text scaling, contrast, and motion preferences
   each cover different claims.

Do not collapse these layers into one score.

## Evidence authority

Separate three roles even when one Agent performs them sequentially:

1. the producer creates a runtime capture and candidate diagnostics;
2. the evaluator records a claim-matched perceptual verdict; and
3. the gate recomputes bindings, scope coverage, and contradictions.

The producer's directory, report, score, or status word has no authority to pass
itself. Bind reference, current capture, comparison, diagnostics, and verdict to
SHA-256 values. The gate must verify that diagnostics consumed the same
reference/current bytes, that each required surface/state/viewport case is
covered exactly once, and that no failed critical check conflicts with a pass.
If these sources disagree, return `fail` or `not_observed` and name the
contradiction. Do not average it away, call it an accepted deviation, or add
more artifacts until the underlying pixels or evidence defect is repaired.

When a `visualProduction` plan is present, each required sample review is a
repository-relative artifact reference with `path` and SHA-256. Its review
record must match the current `visualProductionDigest` returned by the
compiler. The hash proves which bytes were reviewed and whether they are
current; it does not prove that the subject is beautiful, the material is
credible, or the composition passes perceptual review.

For reference reproduction, the structured verdict covers composition,
typography, identity assets, material treatment, and system boundary. Each row
is `pass`, `fail`, `not_observed`, or an explicit authorized exception. A score
is optional display data only; never synthesize a 0–100 score without a declared
rubric, weights, inputs, and reproducible calculation.

## Minimum useful render matrix

Select a matrix from risk rather than a universal device list:

- the primary target viewport/device;
- one materially narrower or wider layout boundary;
- the most revealing non-happy state;
- appearance, locale/RTL, large text, coarse input, or reduced motion when the
  implementation changes under that condition; and
- exact reference dimensions when fidelity is claimed; and
- for each required core asset or complex visual region, a representative
  target-size composition before visual implementation expands.

Use deterministic content and wait for fonts, images, and layout stabilization.
Record viewport/device, scale, state, appearance, locale, source revision, and
capture time or content hash when repeatability matters.

## Dynamic claims require dynamic evidence

A screenshot can prove a settled frame. It cannot prove that a transition,
gesture, scroll effect, keyboard response, sheet, drag, loading sequence, or
interrupted interaction feels correct.

When motion is material, capture the complete affected path at normal speed and
exercise, as applicable:

- start, settled end, enter, exit, and cancellation;
- rapid repeat input and retargeting while motion is active;
- interruption and reversal from the current on-screen value;
- direct manipulation tracking, release velocity, momentum, snap, and boundary
  resistance;
- keyboard appearance/dismissal, focus changes, scroll extremes, and
  background/foreground restoration;
- reduced-motion behavior and a non-motion carrier for every meaning; and
- frame stability, one-frame flashes, layout jumps, clipping, and target-device
  performance.

Slow-motion or frame-by-frame inspection may diagnose a defect, but the normal
speed run remains necessary for perceived response. Record the exact runtime,
target, fixture, interaction sequence, and capture artifact. A preview,
portable-code sandbox, or recording from another target cannot prove the claimed
target.

## Motion decision contract

Do not add motion merely because a surface is visually sparse. Before accepting
a motion candidate, record the smallest useful contract:

```yaml
user_event: string
state_change: string
purpose: continuity | causality | orientation | feedback | direct-manipulation
frequency: rare | occasional | frequent | continuous
response_model: instant | timed | spring | gesture-linked | system-native
changed_properties: []
interruptible: true | false | not-applicable
reversal_behavior: string | not-applicable
velocity_handoff: string | not-applicable
reduced_motion: string
performance_risk: string
evidence_required: string
disposition: retain | add | reduce | remove | no-motion
```

Use `no-motion` when movement would delay a frequent action, distract from data,
duplicate native feedback, or carry no named purpose. For direct manipulation,
keep content attached to the input, begin feedback immediately, preserve the
grab offset, and continue from the live presentation state when retargeted.
Momentum, bounce, and velocity handoff are appropriate only when the initiating
gesture and product language justify them. Enter and exit paths should preserve
spatial causality.

Numeric duration, easing, spring, and velocity values are project- and
platform-specific implementation choices unless the active design authority
defines them. Measure rather than importing another product's constants as a
universal rule.

## Pixel-level critique

Inspect the rendered artifact, not only the DOM. Record findings by severity and
dominant family:

1. wrong product task, content, or state;
2. macrostructure or reading-order failure;
3. global geometry, viewport, safe-area, or overflow failure;
4. typography metrics and hierarchy;
5. component geometry, alignment, and spacing rhythm;
6. color, contrast, border, depth, and emphasis;
7. asset, icon, crop, texture, and compositing;
8. motion, focus, feedback, and state transition;
9. platform/browser rendering variance; or
10. reference ambiguity or internal contradiction.

Fix the highest-impact family before tuning lower-level detail. Change one
dominant family per pass when practical, capture again, and check that other
surfaces did not regress.

## Acceptance language

Use `pass`, `partial`, `fail`, or `not_observed` per evidence dimension. A
rendered page can be accepted without pixel identity when the goal is original
design, but it still needs coherent direction, no high-impact visible defect,
representative responsive/state evidence, and any required visual-production
sample must already pass in context. Reserve "pixel perfect" or
equivalent wording for a stable, compatible reference/current comparison with
resolved critical regions and a current cross-validation pass. Evidence volume
does not upgrade a verdict.
Reserve "smooth", "fluid", "native-feeling", or
equivalent dynamic claims for current runtime evidence that covers the material
interaction path and its relevant fallback.
