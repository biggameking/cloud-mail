---
title: Conditional 3D Game Asset Production Templates
description: Engine- and DCC-neutral source-to-runtime technical-art contracts for projects with 3D content.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# 3D Game Asset Production Templates

Copy this overlay only when 3D content enters a game runtime. Project facts go
in the copied forms; shared templates remain evidence-free. The atomic project
asset register owns `AssetID`; these forms add technical-art detail and do not
create another asset catalog, project state, or acceptance authority.

## Files

| File | Responsibility |
| --- | --- |
| `3d-production-profile.json` | Declares the conditional profile, required contracts, validator, and proof limitations. |
| [`gaussian-scene-profile.md`](gaussian-scene-profile.md) | Optional Gaussian scene example; representation, view coverage, resources and separate interaction proof. |
| `3d-asset-contract.md` | Player purpose, units, axes, budgets, variants, ownership, and acceptance. |
| `export-import-recipe.md` | Reproducible DCC/exporter/format/engine/importer identity and steps. |
| `registers/source-derived-asset-graph.csv` | Authored/reference source through editable derivative, export, import, and runtime consumer. |
| `registers/mesh-register.csv` | Geometry, transforms, topology, UV, normals/tangents, and mesh budgets. |
| `registers/material-texture-register.csv` | Shader/material/texture semantics, color space, channels, compression, and rights. |
| `registers/rig-animation-register.csv` | Skeleton, skinning, clips, root motion, events, retargeting, and deformation. |
| `registers/lod-collision-register.csv` | LOD transitions, collision, physics/navigation/occlusion use, and budgets. |
| `registers/3d-acceptance-matrix.csv` | Technical, visual, gameplay, accessibility, performance, provenance, and runtime evidence. |

Run `game-3d-asset-production.md`. External repositories, generators, DCC
add-ons, shaders, rigging systems, exporters, or automation methods first run
`game-capability-intake.md`; successful tool output remains Candidate evidence.
