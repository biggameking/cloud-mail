---
description: Govern source-to-runtime 3D game assets across modeling, materials, rigging, animation, optimization, export, import, and representative-build proof.
ownership: seed
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Game 3D Asset Production

## Trigger

Run when a game change creates or revises meshes, UVs, materials, textures,
rigs, skinning, animation, LODs, collision, DCC automation, export recipes, or
engine import/runtime integration. Use `game-asset-integration.md` for the
shared provenance and in-build boundary; this workflow supplies 3D-specific
production evidence.

## Representation-specific example

For Gaussian Splat scenes, use the optional
[`gaussian-scene-profile.md`](../templates/game/3d/gaussian-scene-profile.md)
inside this workflow. Identify the actual representation before applying mesh,
UV or rig checks; use the existing not-applicable-with-reason outcome where
appropriate. Visible Gaussians do not prove mesh topology, collision or
navigation. This example adds no global routing or acceptance authority.

## Inputs

- accepted asset brief and owning game work/package IDs;
- player purpose, camera distance, gameplay interactions, variants, target
  platforms, representative scenes, and acceptance evidence;
- unit, axis, scale, origin, naming, topology, material/texture, rig/animation,
  LOD/collision, memory, draw-call, and frame budgets;
- source/provenance and rights; editable-source owner; DCC, exporter, engine,
  renderer, and importer versions;
- selected `templates/game/3d/` registers or equivalent project-native
  authorities.

## Procedure

1. Register the immutable source or authored origin and rights. Keep references,
   editable DCC sources, derived exports, engine imports, and runtime consumers
   as separate nodes in the source-derived asset graph.
2. Freeze coordinate system, units, transforms, pivots, naming, hierarchy,
   variant, and modular-assembly rules before batch production.
3. Validate mesh topology, normals/tangents, UVs, density, seams, deformation
   zones, silhouette, counts, and non-manifold/degenerate geometry against the
   declared camera and platform budgets.
4. Validate material model, shader compatibility, channel packing, color space,
   resolution, mip/compression policy, transparency, texture rights, and
   representative lighting. Generated textures remain derived artifacts with
   recorded lineage.
5. When rigged, bind skeleton identity, rest pose, scale, skinning limits,
   control/deformation ownership, retarget assumptions, clip ranges, root
   motion, events, loops, and deformation tests.
6. Build LOD and collision deliberately. Record transition or screen-size
   policy, silhouette/error evidence, collider source, physics layer, convexity
   or decomposition, nav/occlusion use, and CPU/GPU/memory budgets.
7. Make export and import reproducible: exact versions, selections, transforms,
   modifiers, bake steps, naming, format options, generated paths, importer
   settings, and reimport command or checklist. Do not edit generated imports
   as authoritative source.
8. Integrate through the owning content/module contract. Check missing
   references, animation/material bindings, scale, collision, gameplay
   readability, lighting, camera, streaming/loading, memory, draw calls, and
   frame cost in a representative build on the declared target profile.
9. Record every acceptance row as pass, fail, waived with authority, or not
   applicable with reason. Return generated assets and reports as candidate
   evidence to the project gate; only that gate can accept the work.

## Reusable Capability Boundary

An external 3D repository, add-on, model generator, rigging system, exporter,
shader library, or automation method must first pass
`game-capability-intake.md`. Bind a validated Capability Pack or adapter by
version and digest. Its output still passes the same project asset, provenance,
performance, and representative-build gates; tool success is not asset
acceptance.

## Failure States

- source, editable derivative, export, import, and runtime use cannot be traced;
- DCC-local state or manual steps make re-export irreproducible;
- a mesh looks correct only in the DCC viewport but fails scale, deformation,
  material, collision, camera, lighting, or performance in the game;
- license, generation history, model/texture provenance, or attribution is
  missing;
- LODs or colliders are generated without visual/physics budget evidence;
- upstream pack or adapter drift is ignored instead of suspending the binding;
- candidate output advances project progress or acceptance automatically.

## Outputs

- accepted 3D asset contract and completed registers;
- traceable editable source, derived exports, imports, runtime references, and
  provenance;
- deterministic export/import recipe and versioned settings;
- technical, visual, gameplay, accessibility, performance, and representative-
  build evidence linked to the project gate.

## Done Criteria

The asset can be reproduced from its owned editable source, legally and
technically traced into the runtime, validated in the intended gameplay
context and target budget, safely reimported, and accepted by the owning game
gate without relying on undocumented DCC or editor state.
