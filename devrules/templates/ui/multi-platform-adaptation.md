---
title: Multi-Platform UI Adaptation
description: Project-owned information architecture, navigation, component, input, density, and responsive transformation contract across desktop, phone, and tablet.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Multi-Platform UI Adaptation

Use this seed to design a platform-native composition from one coherent product
language. It preserves meaning and visual continuity while allowing different
navigation, hierarchy, density, and interaction on each carrier.

## Invariants And Variables

Keep consistent unless the platform has a stronger convention:

- color, typography, shape, icon semantics, terminology, content voice, motion
  intent, state meaning, and accessibility quality;
- feature identity, domain rules, destructive-action severity, and permission
  explanation.

Adapt deliberately:

- information architecture, destination rank, navigation model, page depth,
  content density, grouping, transient surfaces, input method, selection model,
  keyboard/gesture affordances, safe areas, and lifecycle recovery.

## Destination Ranking

Rank each destination by frequency, urgency, journey centrality, state visibility,
and platform role. A phone bottom bar contains at most five stable top-level
destinations; three to five is the normal range.

| Desktop destination | Mobile rank | Mobile placement | Entry label/icon | Badge/state | Discoverability fallback | Tablet placement |
| --- | --- | --- | --- | --- | --- | --- |
| | primary/secondary/contextual/absent | bottom / semantic parent / drill-down / overflow / contextual action | | | | |

Moving an item is a semantic decision, not concealment. For example, history can
become a badge and drill-down inside the primary transcription destination when
history is an outcome of transcription rather than a separate mobile job.

## Standard Transformation Ledger

| Desktop pattern | Phone transform | Tablet/foldable transform | Acceptance check |
| --- | --- | --- | --- |
| persistent sidebar / many tabs | 3–5 bottom destinations; secondary routes under semantic parents or More | navigation rail or compact sidebar | every destination has one discoverable home |
| dense toolbar | one primary action plus search; filters/actions in sheet or overflow | grouped toolbar with adaptive overflow | primary action remains obvious; no clipped controls |
| data table | cards/list with summary fields and drill-down | table or master-detail based on width/input | sort/filter/bulk actions have explicit mobile alternatives |
| multi-column filters | compact chips + filter sheet; show active-filter count | side panel or popover | active state and reset are visible |
| hover/tooltips | tap target, inline hint, info action, or context menu | pointer and touch both work | no required information is hover-only |
| right-click context | explicit overflow/long-press with visible alternative | context menu plus visible alternative | privileged actions remain discoverable |
| modal dialog | bottom sheet for short contextual work; full-screen flow for complex tasks | centered dialog or sheet by task size | keyboard/safe-area/back behavior works |
| split pane | stacked navigation and drill-down | master-detail when width permits | selection and back restoration are deterministic |
| dashboard grid | prioritized vertical feed; progressive disclosure | responsive 2–3 column grid | critical KPI/status appears before secondary analytics |
| always-visible inspector | detail screen or sheet | trailing inspector | edits preserve draft and selection state |
| drag-and-drop | picker, share target, explicit move action, optional drag | touch/pointer drag plus explicit fallback | core journey is possible without drag |
| keyboard shortcuts | visible controls and optional external-keyboard shortcuts | both touch and keyboard paths | shortcuts are accelerators, never the only path |

## Layout And Interaction Contract

- Start from content priority and minimum usable width, not a desktop pixel ratio.
- Respect platform safe areas, system bars, display cutouts, dynamic type/font
  scaling, text expansion, orientation, keyboard, and fold/hinge boundaries.
- Minimum touch target follows the target platform standard; spacing must prevent
  accidental adjacent activation.
- Keep one dominant action per view. Move rare actions to progressive disclosure
  without hiding state, destructive impact, or required recovery.
- Prefer vertical scrolling on phone. Avoid nested horizontal scrolling unless
  the content is inherently spatial and has a clear affordance.
- Preserve focus, selection, draft, scroll, and filter state across rotation,
  background/foreground, process recreation, and navigation return as required.
- Define loading, empty, partial, offline, permission-denied, stale, conflict,
  error, and recovery states for each primary journey.

## Responsive State Model

Use named behavioral states instead of arbitrary device names:

| State | Typical behavior | Required proof |
| --- | --- | --- |
| compact | bottom navigation, one primary column, sheets/full-screen drill-down | narrow phone, keyboard open, text scaling |
| medium | rail, optional master-detail, adaptive toolbar | large phone/small tablet/fold transition |
| expanded | sidebar, multi-pane, denser controls where input permits | tablet/desktop width and pointer/keyboard |

Breakpoints are project tokens selected from content failure points. They do not
replace platform size classes, window classes, or actual runtime measurement.

## Screen Adaptation Receipt

For each affected screen record:

| Screen/journey | Preserved intent | Desktop composition | Compact composition | Medium/expanded composition | Input differences | State/recovery | Accessibility evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

## Acceptance Checklist

- Phone primary destinations are five or fewer and all former destinations have
  an explicit semantic placement or intentional removal.
- No clipped controls, desktop-only hover dependency, accidental tiny target,
  unexplained horizontal overflow, or unscrollable keyboard-covered field.
- Primary journeys are usable one-handed where appropriate and do not require
  precision pointer behavior.
- Tablet/foldable layouts use available space without merely stretching phone UI.
- Light/dark themes, representative locales, large text, reduced motion, screen
  reader order, focus, contrast, and orientation are verified where supported.
- Screenshots or runtime evidence identify exact target, dimensions/state, build,
  and scenario; a design mock is not runtime proof.
