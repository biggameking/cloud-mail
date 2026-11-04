---
description: Contextual diagnostics for generic or incoherent rendered UI without universal style bans.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Anti-template diagnostics

Use these as visible warning signals. Most signals are contextual: the active
product, brand, platform, and reference may justify an individual choice. The
delivery boundary for a required complex visual is mandatory and is described
under Asset and production signals.

## Structural signals

- generic centered headline, subtitle, two buttons, equal feature row, CTA, and
  generic footer regardless of the content;
- every section using the same centered alignment, container width, padding,
  and card treatment;
- equal cards representing unequal ideas or a dashboard made from ornamental
  metrics rather than real tasks;
- generic navigation or footer destinations that the product does not own;
- a large hero, illustration, or metric pushing the primary task away from the
  first useful viewport; and
- a redesign that changes colors but repeats the same structural fingerprint.

Repair structure first: reorder by importance, change the dominant relationship,
remove false containment, vary density where content differs, or select a more
appropriate structural family.

## Visual-language signals

- habitual typefaces or one type register doing every job;
- fashionable gradients, glow, glass, blur, huge radius, or shadow without a
  named brand, depth, state, or focus purpose;
- too many emphasis channels competing for the same message;
- mismatched icons, illustrations, photography, and component geometry;
- arbitrary local values eroding a token or platform vocabulary;
- decorative labels, badges, terminal chrome, fake browser/device frames, or
  technical metadata unrelated to the user's task; and
- motion applied uniformly rather than explaining one state change or spatial
  relationship.

Repair by assigning each visual device a job, then remove or consolidate what
does not earn one.

## Asset and production signals

- a required complex subject or core asset represented by assembled basic
  shapes, default materials, gradients, an empty canvas, wireframes, or another
  placeholder;
- a complex visual routed to native geometry only because an asset, image
  generation, offline-3D, or realtime-3D capability was inconvenient or
  unavailable;
- a Three.js, WebGL, Canvas, SVG, or Blender implementation that changes the
  renderer while retaining the same rough shape substitute;
- an asset route chosen for the whole page without decomposing the reference
  into regions with `core-asset` or `interface` roles and `simple` or `complex`
  visual demand; or
- visual implementation expanded from an unreviewed core-asset sample or a
  sample that was not rendered inside a representative target-size
  composition.

These are delivery blockers when the visual demand is complex. Repair the
responsible asset or production route first, and then render a new sample. Do
not try to hide an asset defect with spacing, shadows, gradients, or extra
components. If the route changes, update the visual-production decision and
explain the reason; a failed sample may overturn the original route.

## Content and interaction signals

- fabricated metrics, testimonials, customer names, capabilities, or product
  results;
- placeholder prose, generic AI marketing copy, or explanations of the
  implementation rather than the user's decision;
- dead controls, hover-only meaning, invisible focus, state changes that shift
  geometry, or success/error feedback outside the user's attention;
- desktop layouts merely scaled down, clipped labels, overflowing controls, or
  touch targets that depend on fine pointers; and
- a polished default state with loading, empty, error, permission, long-content,
  or localization states left visually unresolved.

## Avoid overcorrection

Forced asymmetry, mandatory font pairing, banning pure colors, banning italics,
requiring every control to expose every imaginable state, or rotating page
structures merely to be different can be as artificial as the defaults they
replace. Simple geometric design, ordinary native controls, and an explicitly
classified implementation-only technical prototype remain valid exceptions to
the asset boundary. A `look_and_feel` prototype is not an exception. Apply a
diagnostic only when the rendered product and task evidence show the underlying
problem.
