---
title: Product Surface Tree For Localization
description: A top-down product-surface inventory that binds UI and non-UI user copy to localization coverage, runtime evidence, and stable ownership.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - web apps
  - mobile apps
  - desktop apps
  - content and notification systems
use_when:
  - A product needs complete localization coverage instead of file-only string scanning.
  - Navigation, screens, components, states, overlays, or non-UI copy can be missed by a flat inventory.
outputs:
  - product surface hierarchy
  - source and localization ownership per surface
  - locale coverage per surface
  - unresolved hierarchy and runtime-evidence gaps
related_workflows:
  - devrules/workflows/i18n-multilingual-adaptation.md
last_reviewed: 2026-07-30
---

# Product Surface Tree For Localization

A localization inventory answers “which messages exist.” A product surface tree
answers “which user experiences have been fully covered.” Use both. A flat
string scan can pass while an empty state, secondary menu, modal, notification,
or export remains untranslated.

## Hierarchy

Start at `product.root`, then close the product from top to bottom:

1. app shell, global navigation, and global overlays;
2. primary routes, tabs, or top-level screens;
3. secondary routes, menus, sheets, dialogs, and embedded flows;
4. components and their visible states;
5. non-UI delivery surfaces such as email, push, PDF, export, store metadata,
   support content, and API-provided user messages.

Each node has one stable `surfaceId`, one parent, zero or more children, source
paths, localization keys, hardcoded source units, required locales, visible
states, platform scope, and evidence status. A parent is complete only when its
own copy and every descendant are complete.

## Required Node Contract

| Field | Meaning |
| --- | --- |
| `id` | Stable semantic identity. Do not derive it from translated copy. |
| `parentId` | One parent; `product.root` is the only root. |
| `kind` | `shell`, `route`, `screen`, `component`, `overlay`, `content`, `delivery`, or a project-specific equivalent. |
| `route` | URL, navigation route, deep link, screen identifier, or empty when not routed. |
| `sourcePaths` | Product source that owns the surface. |
| `states` | At least `default`; add loading, empty, error, disabled, validation, selected, permission, and presented states when applicable. |
| `sourceUnitIds` | Detected hardcoded or resource-backed source units. |
| `localizedKeyReferences` | Static localization keys used by the surface. |
| `localeCoverage` | Referenced and translated counts for every required locale. |
| `runtimeEvidenceRequired` | Reviewed runtime-observability boundary. `true` is required for user-observable route/screen leaves; implementation modules default to `false`. |
| `issues` | Missing keys, hardcoded copy, incomplete locale coverage, or invalid hierarchy. |
| `status` | `complete` only when the node and every child are complete. |

## Discovery And Confirmation

`devrules i18n surface` classifies routes, screens, components, content files,
and source units from repository structure. Static discovery is evidence, not
permission to invent navigation. When several routes or screens exist, record
the authoritative parent-child relationships in
`devrules/config.json:i18n.surfaceOverrides`.

Use overrides only for product facts that source structure cannot prove:

```json
{
  "i18n": {
    "surfaceOverrides": [
      {
        "id": "settings.account",
        "parentId": "settings",
        "kind": "screen",
        "label": "Account settings",
        "route": "/settings/account",
        "sourcePaths": ["src/pages/settings/account.tsx"],
        "states": ["default", "loading", "error"]
      }
    ]
  }
}
```

Every scanned hardcoded unit must belong to a surface. Every referenced
localization key must resolve to the source locale and every required target
locale. An unresolved parent, unassigned unit, or unconfirmed multi-route
hierarchy blocks the full audit.

## Runtime Closure

Static completeness does not prove rendered completeness. Record current,
inventory-bound evidence for every surface whose `runtimeEvidenceRequired` is
`true`, for the source locale and every target locale:

- localized rendering and locale-aware date/number/currency formatting;
- locale selection, route or state preservation, and persistence behavior;
- layout, truncation, wrapping, accessibility labels, and input behavior;
- RTL layout when an RTL locale is supported;
- the platform-specific language interaction contract.

Evidence must name concrete leaf `surfaceId` values. Wildcard coverage is
rejected because it cannot prove which user-observable surfaces were actually
exercised. Evidence becomes stale whenever the inventory or surface-tree
digest changes; the runtime-observability flag is part of that digest.

## Design Workflow Integration Seam

`surfaceId`, hierarchy, states, route, and source ownership are intentionally
product-level identifiers. A later design/UI workflow may attach spacing,
layout, component, screenshot, or design-authority evidence to the same IDs.
Do not put visual measurements or redesign policy into localization rules; the
shared identity is the integration boundary.

## Commands

```bash
devrules i18n scan --repo <repo> --apply
devrules i18n surface --repo <repo> --apply
devrules i18n validate --repo <repo>
devrules i18n evidence --repo <repo> --input <reviewed-json> --apply
devrules i18n audit --repo <repo>
```
