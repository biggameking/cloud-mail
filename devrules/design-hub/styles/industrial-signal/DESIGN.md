---
ownership: shared
version: 1.0.0
name: Industrial Signal / 工业信号
description: 炭黑表面、精确等宽层级、方正几何与高可见信号色的运营系统
tokenSource: design.tokens.json
---

# Industrial Signal

## Overview

Industrial Signal is for environments where users monitor state, compare values,
and intervene quickly. Dense does not mean cramped: alignment, consistent units,
and strong status semantics make complex operational data scan cleanly.

## Colors

Charcoal establishes the working field. Acid green marks available, active, or
successful action; amber marks attention. Never make green a decorative ambient
glow. Critical, warning, and normal states require text or icon labels in addition
to color.

## Typography

Use the local monospace stack for values, controls, and headings so columns align
and technical content stays credible. Long explanations may use the system sans
fallback only when necessary. Case, weight, and spacing—not multiple fonts—form
hierarchy.

## Components

Components are square, compact, and explicit. Borders carry structure; shadows
are sharp and rare. Controls show hover, focus, active, disabled, pending, success,
warning, and error without shifting layout. Tables and metrics keep stable columns.

## Do's and Don'ts

- Do show timestamps, units, provenance, stale state, and action consequences.
- Do test large values, missing telemetry, degraded services, and permission limits.
- Do make focus and target size clear even at high density.
- Don't use neon glow as a substitute for semantic state.
- Don't animate continuously unless motion itself encodes live data.
- Don't hide destructive scope behind terse icon-only controls.

## Layout and motion

Use explicit grids, strong alignment, and compact vertical rhythm. Motion is nearly
instant and never ornamental. Prefer state replacement, progress, and log continuity
over spatial flourish.
