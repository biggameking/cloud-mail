---
description: Fit and application guidance for Mono Tactile.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Applying Mono Tactile

## Fit and boundary

Use this pack when a product needs calm mobile-first structure, touchable controls,
and a small set of expressive working-state effects. Do not use it as a visual
coat over an information architecture, brand system, or component library that
has not been reconciled.

This pack owns visual language and state appearance. It does not own routes,
navigation, window layers, sheet behavior, analytics, camera or browser utilities,
data contracts, or Agent workflow state. The ChunUI source was classified as a
design system rather than an Experience Pack source; no Experience Pack is
implicitly applied.

## Adoption sequence

1. Inventory the target's current theme, primitives, component states, appearance
   modes, density, accessibility behavior, and generated-file policy.
2. Map existing semantic slots to `design.tokens.json`. Fork values only when an
   observed product or platform constraint requires it; record the reason.
3. Implement the four surface levels—canvas, panel, card, raised control—before
   adding glow, glass, shader, or decorative motion.
4. Update shared primitives in this order: text, button, card/group, input,
   compact tag, progress/skeleton, and floating feedback. Preserve product
   behavior and real content.
5. Add at most the effect roles the product actually needs. Every effect receives
   an owning state, start condition, stop condition, hidden/offscreen behavior,
   static fallback, and reduced-motion outcome.
6. Render representative production surfaces, compare them with the pack preview
   and the selected source evidence, then close the largest visible differences.

## Platform adapter notes

### SwiftUI and UIKit

- Map semantic colors and text jobs through the project's existing environment,
  asset catalog, or theme owner; do not add a parallel global singleton merely
  to mimic the source architecture.
- Prefer continuous rounded shapes, semantic materials, accessible Dynamic Type,
  and platform focus/pressed/loading states.
- Native glass can enhance a control on capable systems. Keep the same shape,
  hit target, tint, label contrast, and feedback in the fallback.
- Use `TimelineView`, bounded keyframes, or an equivalent lifecycle-aware phase
  driver for continuous effects. Stop updates when invisible.
- Keep sheets, alerts, toasts, navigation, and window ownership project-native.

### Web

- Map tokens to CSS custom properties and existing primitives. Use semantic HTML,
  keyboard-visible focus, and minimum control size before texture.
- Soft depth may use a hairline plus one ambient shadow and one inset highlight.
  Avoid large blur filters on scrolling containers.
- CSS animations must have a reduced-motion static state. Never require animation
  to understand progress or success.

### Jetpack Compose and Flutter

- Map colors, type, shapes, elevation, and motion into the existing theme layer.
- Preserve platform touch feedback and accessibility semantics; do not recreate
  iOS presentation or navigation behavior.
- Prefer lifecycle-aware animation clocks and stop continuous rendering when the
  composable/widget is not visible.

## Component acceptance

- Primary button: signal fill, readable foreground, stable loading width, pressed
  depth change, disabled contrast, focus/keyboard path where applicable.
- Secondary and ghost buttons: neutral hierarchy remains distinct without color.
- Card/group: continuous radius, visible boundary on canvas and panel, no muddy
  stacked shadows, correct selected and disabled states.
- Input: neutral inset surface, label and error text, signal focus ring, text
  scaling, keyboard and screen-reader semantics.
- Tag: compact and optically centered; color is reserved for active or semantic
  status, not every taxonomy value.
- Skeleton/generating state: geometry mirrors final content, animation can stop,
  and status is announced non-visually.
- Floating feedback: high enough contrast and elevation, bounded lifetime,
  dismiss/replace behavior, and no collision with system chrome.

## Effect role contract

| Role | Visible contract | Lifecycle contract | Static/reduced-motion form |
| --- | --- | --- | --- |
| Ambient work | contained edge glow, low contrast, one signal family | active only while work is progressing; freeze when hidden | soft signal-tinted gradient |
| Generating | neutral future-content frame, dots or shimmer, no layout jump | stop when content resolves or leaves viewport | neutral patterned placeholder plus status text |
| Transition sweep | one directional highlight over a bounded surface | one shot per meaningful state change | immediate final state with brief opacity change |
| Progress | compact track plus numeric or textual value | phase tied to real progress or bounded indeterminate state | filled track and value text |
| Atmospheric | isolated hero/media field, surrounding chrome stays neutral | pause offscreen/backgrounded | still gradient or monochrome texture |

Multi-hue gradients are permitted only inside named procedural or data-encoding
regions. They never leak into navigation, default buttons, ordinary icons, form
chrome, or page backgrounds.

## Representative development proof

Before accepting an application, inspect real production code at exact target
conditions:

1. an index/list surface with grouped rows, compact labels, tags, and empty/loading states;
2. a form or sheet surface with focus, validation, save/loading, disabled, and destructive paths;
3. a progress or AI-working surface with generating, active, completed, error,
   hidden/offscreen, dark appearance, and reduced-motion states.

Capture a fresh render after every material adjustment. Compare geometry,
hierarchy, typography, surface separation, shadow softness, accent distribution,
effect containment, and state legibility. Pixel scores are diagnostic; they do
not replace visible or accessibility review.

## Rights and exclusions

The pack is independently authored from public evidence. Do not copy ChunUI or
Zinner names, product copy, screenshots, source component APIs, Pika icon assets,
Metal shader bytes, or page examples into a target. Bring the structural and
visual principles through target-native implementation and original assets.

## Verification matrix

- light and dark appearance;
- narrow phone, regular tablet/desktop, and any target compact-density mode;
- default, pressed, focused, loading, disabled, selected, error, success, empty,
  partial, and destructive-confirmation states in scope;
- text scaling, long localization, high contrast, keyboard/focus order, touch
  targets, non-color status, and reduced motion;
- hidden/offscreen/background lifecycle for every continuous effect;
- repository-native lint, typecheck/build, focused tests, and a fresh visual comparison.
