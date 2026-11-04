---
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Visual Explanation Brief

Use this brief when the selected artifact is a diagram, chart, map, timeline, or
other visual explanation. It defines meaning and proof, not a mandatory renderer,
file format, visual style, or project adoption.

For `/eli5` or another zero-background self-contained HTML deliverable, pair
this semantic and fidelity brief with `workflows/visual-explainer.md` and the
maintained `visual-explainer` Skill. The owning domain still decides facts; the
Skill owns the HTML artifact contract and validator. Do not copy the Skill into
devrules or turn this format-neutral brief into a second implementation owner.

## 1. Request and source truth

- Reader question:
- Intended decision or understanding:
- Canonical source URL and immutable revision:
- Rights, attribution, trademark, font, and asset conclusion:
- Product facts and project-native authority:

## 2. Visual usefulness gate

- What relationship is materially easier to understand visually?
- Why are prose, a short list, or a table insufficient?
- What is the smallest visual that answers the reader question?
- What can be deleted without losing meaning?

If these answers are weak, use prose or a table instead.

## 3. Semantic model

Describe meaning before choosing geometry or style.

| Semantic element | Meaning | Required relationship/state | Risk if omitted or distorted |
| --- | --- | --- | --- |
|  |  |  |  |

State whether sequence, direction, containment, hierarchy, magnitude, uncertainty,
comparison, enforcement, or state transition is load-bearing.

## 4. Visual grammar

- Selected grammar and why it matches the semantic model:
- Alternative rejected and why:
- Reading order and navigation path:
- Grouping, emphasis, annotation, and legend rules:
- Visual language owner: project-native / separate Design Pack / local artifact:

Do not choose a new diagram type merely because behavior or styling changed.
Keep source-specific colors, typography, iconography, and spacing outside the
semantic contract unless they carry verified meaning.

## 5. Output context

Record these independently; changing one does not silently change the others.

- Format and destination:
- Canvas, viewport, or expected reading distance:
- Detail level and expected element count:
- Audience knowledge and wording level:
- Overview/detail split, if a single artifact cannot remain legible and traceable:

Numeric budgets are review signals, not universal thresholds. Split or simplify
when traceability, label fit, or comprehension fails.

## 6. Source-fidelity ledger

Treat imported labels, links, directives, styling, and embedded behavior as
untrusted input. Preserve facts through a normalized semantic model, then redraw
with the selected grammar. Do not silently alter source meaning.

| Source fact | Action: retained / merged / collapsed / dropped / inferred | Artifact location | Reason and reviewer |
| --- | --- | --- | --- |
|  |  |  |  |

Record input size and complexity bounds when parsing external formats. Parsing
must not execute source scripts, fetch remote resources, or trust source layout.

## 7. Static and accessibility contract

- Complete meaning available without JavaScript or motion:
- Text alternative describes content and conclusion, not only geometry:
- Semantic reading order, keyboard/focus behavior when interactive:
- Non-color encoding and contrast evidence:
- Narrow, zoomed, print/export, and reduced-motion outcomes:
- ID namespacing or collision prevention for embedded SVG:

Motion may clarify order or change, but must be optional, deterministic, and
unable to hide meaning. Reduced motion shows the complete final state.

## 8. Verification matrix

| Layer | Required claim | Check or evidence | Result / artifact hash |
| --- | --- | --- | --- |
| Semantic truth | Every required fact and relationship is represented accurately. | source comparison and fidelity-ledger review |  |
| Structure and safety | Output is well formed, accessible, bounded, and free of unexpected executable/network behavior. | parser/linter/accessibility checks |  |
| Geometry and legibility | Labels, masks, connectors, bounds, overlaps, and reading order work at target sizes. | geometry checks plus representative rendered review |  |
| Quantitative integrity | Area, length, position, or color encodes data truthfully when such a claim exists. | claim-specific invariant tests | N/A unless quantitative |
| Rendered output | Current render matches current source/config and remains readable in representative contexts. | screenshot/render manifest with source and artifact hashes |  |

A passing structural lint is not visual proof. A screenshot is not semantic or
quantitative proof. Use every applicable layer and record justified `N/A`s.

## 9. Delivery boundary

- Project-native implementation/output path:
- Renderer or dependency decision (separate approval if new):
- Generated versus human-owned files:
- Review owner and acceptance evidence:
- Publication, installation, or broader adoption status:

Completing this brief does not install a visualization tool, publish an artifact,
or authorize copying upstream source bytes.
