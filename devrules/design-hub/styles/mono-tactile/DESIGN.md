---
ownership: shared
version: 2.0.0
name: Mono Tactile / 单色触感
description: 中性分层、单一信号色、软触觉深度与状态型光效
tokenSource: design.tokens.json
---

# Mono Tactile

## Overview

Mono Tactile is for products that should feel calm at rest and visibly alive only
when state changes deserve attention. Neutral layers carry hierarchy. One signal
accent carries identity and primary action. Shape, hairline borders, shallow
inset highlights, and soft opposing shadows make controls feel touchable without
turning the interface into ornamental skeuomorphism.

The system is product-neutral and cross-platform. It defines visible contracts,
not navigation, window ownership, business state, framework APIs, or a source
component library. A target keeps its own product truth and implements these
roles through native primitives.

## Colors

Build the page from four quiet levels: canvas, panel, card, and raised control.
Adjacent levels must remain distinguishable without relying on a border alone.
Foreground and muted foreground carry most hierarchy; neutral backgrounds do not
become random tinted sections.

Use `primary` and `accent` as one signal family. It may appear on the primary
action, current selection, progress, focus, or an active generative state, but
not on every icon, heading, tag, and divider at once. Destructive, success, and
warning colors are semantic exceptions, not decoration.

Named procedural regions may use a tightly bounded multi-hue field when the
effect itself communicates progress, generation, media, or data. Keep the
surrounding chrome neutral, constrain the effect to one region, and provide a
static single-accent alternative.

Light and dark appearances preserve semantic ordering rather than simply
inverting values. Dark cards rise through luminance and border contrast; glowing
accents never replace readable foreground text.

## Typography

Default product text uses three jobs:

- compact: 13px-equivalent for metadata, status, labels, and supporting copy;
- body: 17px-equivalent for controls, rows, paragraphs, and primary reading;
- title: 24px-equivalent for page and section ownership.

Use the system sans family unless the target already owns a different accessible
family. Weight and spacing establish hierarchy before introducing another size.
Display copy and monospaced data are explicit exceptions with a named product
reason; they do not create a fourth general-purpose step.

Preserve text scaling, wrapping, localization, and platform accessibility sizes.
Never freeze these numeric values in a way that blocks user text preferences.

## Components

Cards use continuous corners, a quiet hairline, and one or two shallow shadows.
Large shadow stacks are reserved for floating feedback or modal surfaces. Group
related rows into one card and divide them internally; do not wrap every line in
its own container.

Primary buttons use the signal color and a restrained top highlight. Secondary,
outline, and ghost actions remain neutral. Pressed state moves by one or two
pixels, reduces shadow, and never changes geometry. Loading preserves the label's
width and exposes an accessible busy state.

Inputs are neutral inset surfaces with a signal focus ring. Tags are compact
capsules or keycap-like status marks; only active or semantic tags use color.
Skeletons mirror the real content geometry and hand off in place.

Glass is a capability, not the identity. When native material exists, combine it
with a stable shape, semantic tint, and readable border. The fallback uses the
same geometry, hit target, hierarchy, and pressed feedback with translucent or
soft-depth surfaces.

Luminous effects have named jobs:

- ambient work: a low-frequency edge glow or aurora while a bounded process is active;
- generating: a neutral field with restrained dots or shimmer inside the future content frame;
- transition: one short sweep for a meaningful step change, never routine navigation;
- progress: a compact moving signal whose motion can stop without losing meaning;
- atmospheric: a contained hero or media field, never the default page background.

## Motion and performance

Use a fast 150ms feedback duration, a 320ms zero-overshoot reveal, and a slower
600ms expressive transition only for staged content. Stagger is short and bounded.
Motion never delays the action result.

Continuous effects derive phase from time or a bounded keyframe track. They stop
updating when hidden, offscreen, backgrounded, or replaced. Reduced motion uses
the final static state, removes drift and sweep, and keeps progress available via
text, shape, or value.

Avoid unowned infinite loops, stacked blur over large scrolling regions, full-page
shader decoration, or animation that silently continues after its state ends.

## Do's and Don'ts

Do:

- let neutral layers, type, and spacing carry most hierarchy;
- reserve the signal accent for action, selection, focus, progress, and active state;
- keep cards soft but structurally clear with hairlines and continuous corners;
- bind every glow, sweep, shimmer, or shader to a named state and lifecycle;
- preserve contrast, text scaling, focus, touch targets, and reduced motion;
- map the style through the target's existing components and platform conventions.

Don't:

- import external product names, screenshots, icons, source components, or copy;
- paint all status, charts, and chrome with unrelated decorative colors;
- treat glass, blur, or a neon gradient as a substitute for information hierarchy;
- use a new radius, shadow, type size, or animation curve for each component;
- create an Experience Pack, navigation system, or window architecture from visual evidence;
- call a result faithful without a fresh target render and reference comparison.
