---
description: Theme identity, overlay and presentation chrome, anchored menu geometry, and settings-row contract for multi-theme or overlay-bearing surfaces.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:automatic-project-ui-convergence-2026-08-21
review_after: 2027-02-21
escape_condition: the change touches no overlay or presentation surface, no settings or form row, and the project supports only one theme
escape_scope: rule-applicability
decision_owner: project
side_effects: local
---

# UI Contract Detail: Multi-theme Presentation-Surface Contract

On-demand section of `../ui-execution-contract.md`, read when the change touches an overlay or presentation (popup, popover, sheet, dialog, action menu), a settings or form row, or a project that supports more than one theme.
The contract is unchanged by the split.

## Multi-theme Presentation-Surface Contract

A theme is a scoped presentation identity, not a loose bag of colors. When a
project supports more than one theme, the active identity must flow through the
whole rendered surface:

```text
project/workspace preference -> selected style -> resolved theme
                             -> semantic owner -> rendered surface
```

For every surface that can open an overlay or presentation, inspect the full
chain rather than only the trigger:

```text
trigger -> presentation host -> visible container -> content/state
        -> dismissal -> underlying surface
```

The following are contract invariants:

- The canonical project owner controls the visible popup, sheet, dialog, or
  action-menu chrome: background, border, radius, shadow/elevation, typography,
  controls, states, dismissal, and compact/adaptive behavior. For a named
  theme, a system host supplies positioning/transport only; it must not leak
  default system chrome into the visible surface.
- A native platform route is an explicit capability-bound exception, not an
  accidental fallback. Record its owner, reason, scope, and exit or
  re-evaluation condition. A page-local raw popover, presentation-chrome
  modifier, or system menu for a named theme is otherwise a bypass; classify
  an existing one as deprecated or exception with a migration owner and exit.
- An anchored menu/popover is a spatial contract, not merely a styled surface.
  The task contract must name its reusable interaction owner, capture the
  trigger's actual source view/token, and declare the presentation-host local
  coordinate space plus the source-view-to-presentation-host conversion. A
  global screen/window rectangle is not a substitute for that conversion.
  Invalid, zero-sized, stale, or cross-window anchors must suppress the overlay;
  they must never fall back to a centered card or a bottom-sheet transition.
  Placement clamps near the trigger, preserves the invoking layout, and its
  motion origin is the trigger frame. Declare and verify the following geometry
  and motion policy at the owner boundary:
  - width is content-fit or semantic-content-width with a trigger-width floor
    and an explicit safe-area cap; never use the viewport or safe-area width as
    the default popup width, and never let a long label silently turn a compact
    menu into a page-sized panel;
  - attachment is either a real connector/arrow owned by the same surface or a
    deliberate flush edge; an unexplained visual gap is not evidence of
    connection, and a connector must follow the active theme's surface/border
    tokens;
  - resolve the final clamped rect before changing visibility. The reveal may
    use a small opacity/scale transition from the edge nearest the trigger, but
    must not translate the card from the trigger center to its final rect;
  - the reduced-motion path removes spatial transforms (or uses an instant
    state change) while preserving the same placement, meaning, dismissal, and
    focus/accessibility behavior; and
  - measure the actual trigger, menu, and post-open trigger frames in the same
    presentation-host coordinate space. Record width bounds, attachment mode,
    gap, alignment, reflow, direction, and motion evidence instead of relying
    on a screenshot or a test name.
- An anchored interaction must be evidenced at top, middle, and bottom trigger
  positions. Each passing assertion records the trigger frame before and after
  opening, the menu frame, above/below placement, the shared coordinate space,
  and the measured attachment/alignment/reflow checks. A screenshot, install,
  static owner scan, or test name without those measurements cannot prove that
  the menu is connected to the control that opened it.
- Theme changes invalidate stale overlays and recreate or dismiss them before
  they can show the previous theme's container. A presentation must never
  borrow chrome, tint, color scheme, or metrics from another theme.
- Settings and form rows begin with a leading label/detail group and end with a
  trailing control/value group. The trailing control is the layout priority;
  do not reserve an arbitrary fixed gap between columns. Long localized text
  may expand or stack at the platform's text-size boundary without losing the
  control's meaning or action.
- A setting communicates what it means, its localized current value, the
  resulting preview or feedback when useful, its accessibility semantics, and
  its persistence boundary. An autosaved surface has no redundant Save action;
  destructive restore/reset actions require an explicit confirmation.
- Verify at least one representative theme family, both light/dark modes when
  supported, a locale with expansion, Dynamic Type or equivalent text scaling,
  reduced motion when applicable, and the relevant interactive states. A
  passing build or interaction test proves neither visual convergence nor
  theme isolation. Capture a fresh render, critique the dominant visible
  defect, repair it at the owner boundary, and rerender after each correction.

This contract keeps theme families visually distinct while making ownership,
semantics, lifecycle, and evidence consistent. It is a reusable execution
standard, not a demand that every theme share one palette, radius, density, or
platform treatment.
