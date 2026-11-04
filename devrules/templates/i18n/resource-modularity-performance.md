---
title: Localization Resource Modularity And Performance
description: Stable catalog boundaries, capacity controls, ownership, and platform-specific loading guidance.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-07-30
---

# Localization Resource Modularity And Performance

Locale catalogs are executable product dependencies, not a single dumping
ground. Organize them by stable feature, route family, product surface, package,
or delivery channel. Avoid both one file per component and one global file for
the entire product.

## Default Module Contract

Each module should have:

- a stable namespace and owner;
- source and target resources for every required locale;
- associated product surface IDs;
- an explicit loading/compilation boundary;
- terminology or translator context where ambiguity exists;
- parity and capacity validation.

`devrules i18n scan` emits `inventory.modules` and
`inventory.resourceCapacity`. Strict validation blocks a catalog whose
`keyCount` exceeds `i18n.maxKeysPerResourceFile` (default `1000`). Split the
catalog by a real product boundary or explicitly raise the reviewed limit; do
not disable scanning to make the warning disappear.

## Platform Strategy

| Platform | Default strategy |
| --- | --- |
| Web | Route/feature namespace bundles; lazy-load the active locale and needed namespaces; prefetch only likely next surfaces. |
| Apple | Compiled app/package/extension catalogs with ownership matching target or package boundaries. |
| Android | Resource modules matching application/feature module boundaries; rely on platform resource selection. |
| Flutter | ARB/generated API grouped by established package or feature generation boundaries. |
| Email/export/content | Separate template/catalog modules per delivery channel and rendering service. |

## Performance Evidence

For Web, measure initial locale payload, duplicate messages, chunk count, cache
behavior, and locale-switch loading. For compiled native platforms, verify build
resource ownership, duplicate keys, target membership, and launch/runtime
behavior. A large key count is not automatically a runtime problem, but an
unowned or unbounded catalog is an architecture problem and must be reviewed.

## Change Discipline

- Add a key to the narrowest stable module that owns the product concept.
- Reuse a key only when meaning, grammar, context, and lifecycle are genuinely
  identical.
- Treat moving keys across modules as a compatibility change for callers,
  loaders, caches, translators, and screenshots/tests.
- Batch translation and review by namespace, locale, risk, and surface.
- Remove stale keys only after current inventory, source references, and runtime
  ownership agree.
- Generated bundles may be build artifacts; authoritative source resources must
  remain reviewable.
