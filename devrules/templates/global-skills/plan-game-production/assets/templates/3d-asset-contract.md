---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-3D-CONTRACT
title: {{PROJECT_NAME}} 3D asset production contract
status: Candidate
owner: Unassigned person — Art direction + Technical Art + Engineering hats
updated: {{GENERATED_DATE}}
---

# {{PROJECT_NAME}} 3D asset contract

Complete only fields supported by accepted project evidence. Use one contract
section per coherent asset family when units, rig, shader, export, or budgets
differ materially.

## Identity and player purpose

- AssetIDs:
- Canonical source/design IDs:
- Player-facing purpose and gameplay interactions:
- Camera/distance and representative scenes:
- Variants, modularity, damage/state, accessibility, and localization needs:
- Target platform/profile and quality tier:
- Owner, reviewers, stage, work item, and execution package:

## Coordinate and assembly contract

- Unit and real-world/game scale:
- Up axis, forward axis, handedness, and transform bake policy:
- Origin, pivot, ground plane, socket/attachment, naming, hierarchy, and modular grid:
- Instancing, variants, negative scale, mirroring, and scene-assembly rules:

## Geometry and UV contract

- Silhouette/deformation intent and representative distance:
- Triangle/vertex/material-slot/mesh/node budgets:
- Topology, manifold, normals/tangents, smoothing, UV-set, texel-density, seam, overlap, and lightmap policy:
- Sculpt/high-low/bake and cage policy when applicable:

## Material and texture contract

- Renderer/shader model and supported features:
- Required channels, packing, color spaces, tiling, trim/decal, transparency, and double-sided policy:
- Resolution, mip, compression, streaming, memory, sampler, and variant budgets:
- Source, generated-input/output, embedded third-party material, license, attribution, and trademark screening:

## Rig and animation contract

- Applicability; skeleton/rest pose/root identity; scale; bone and influence limits:
- Controls versus deformation ownership; skinning and deformation test poses:
- Clip naming/range/rate, loop, root motion, events, additive layers, compression, retargeting, and compatibility:

## LOD, collision, and runtime contract

- LOD count, source, screen-size/distance thresholds, silhouette/error budgets, and transition policy:
- Collider source/type/convexity/decomposition, physics layers, interaction, navigation, occlusion, and ragdoll policy:
- Draw calls, memory, loading/streaming, animation, skinning, physics, and frame budgets:
- Failure/fallback behavior for missing/incompatible mesh, material, rig, clip, LOD, collider, or import:

## Acceptance and rollback

- DCC/source checks:
- Deterministic export/import and reimport checks:
- Representative camera, lighting, animation, collision, gameplay, accessibility, platform, and performance scenarios:
- Required evidence IDs/paths and reviewer hats:
- Waiver authority and expiration:
- Rollback/replacement and save/network compatibility impact:

File presence, DCC appearance, generator success, or importer success is not
acceptance. Every output remains Candidate until the owning gate records its
decision and evidence.
