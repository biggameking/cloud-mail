---
title: 3D Asset Production Contract
description: Engine- and DCC-neutral form for the source-to-runtime contract of one 3D asset family.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-08-21
---

# 3D Asset Production Contract

Complete from accepted project evidence. Create separate contracts when an
asset family has a materially different unit, rig, shader, export, or budget.

## Identity and player purpose

- AssetIDs and canonical source/design IDs:
- Player-facing purpose, gameplay interactions, camera/distance, and representative scenes:
- Variants, modularity, state/damage, accessibility, localization, platform/profile, and quality tier:
- Owner, reviewers, stage, work item, and execution package:

## Coordinate and assembly

- Unit, scale, up/forward axes, handedness, transform bake, origin, pivot, ground plane, sockets, naming, hierarchy, modular grid, instancing, mirroring, and variants:

## Mesh and UV

- Silhouette/deformation intent, triangle/vertex/material-slot/node budgets, topology, manifold, normals/tangents, smoothing, UV sets, texel density, seams, overlap, lightmaps, high/low bake, and cage:

## Material and texture

- Renderer/shader, channels/packing, color spaces, tiling/trim/decal, transparency, resolution/mip/compression/streaming/memory/sampler budgets, variants, provenance, and rights:

## Rig and animation

- Applicability, skeleton/rest/root, scale, bone/influence budgets, control/deformation ownership, skinning tests, clips/rate/loop/root motion/events/additive/compression/retargeting:

## LOD, collision, and runtime

- LOD count/source/threshold/error/transition; collider source/type/convexity/layers, interaction/navigation/occlusion/ragdoll; draw-call/memory/loading/animation/physics/frame budgets; typed failure/fallback behavior:

## Acceptance and rollback

- DCC/source checks; deterministic export/import and reimport; representative camera, lighting, animation, collision, gameplay, accessibility, platform, and performance scenarios; evidence; waivers; rollback/replacement; compatibility impact:

File presence, DCC appearance, generator success, or importer success is not
acceptance. The owning project gate decides from saved evidence.
