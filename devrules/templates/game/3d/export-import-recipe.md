---
title: Deterministic 3D Export And Import Recipe
description: Form for a versioned, reproducible DCC-to-engine export, import, reimport, and rollback procedure.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-08-21
---

# Deterministic 3D Export And Import Recipe

## Toolchain identity

- DCC/version and plug-ins:
- Generator/model/weights/version and acquisition boundary, if applicable:
- Exporter/format/version:
- Engine/editor/renderer/importer versions:
- OS constraints and locked capability bindings:

## Authoritative inputs

- Editable roots and source-derived nodes:
- Selection, units, axes, transforms, modifiers, instances, naming, hierarchy, materials, rigs, clips, LODs, collision, bakes, seeds, caches, and invalidation:

## Export

1. Preflight validation:
2. Exact preparation/selection:
3. Command or saved preset and digest:
4. Outputs, names, format options, sidecars, expected hashes:
5. Partial failure, cancellation, cleanup, retry, and rollback:

## Import

1. Canonical destination and generated boundary:
2. Import preset/version/digest and overrides:
3. Material, skeleton, animation, LOD, collision, compression, streaming, platform settings:
4. Reimport command and expected diff:
5. Missing/incompatible reference behavior:

## Proof

- Clean-cache/device reproduction, reimport stability, representative build and platform, known manual steps, limitations, and owning acceptance decision:
