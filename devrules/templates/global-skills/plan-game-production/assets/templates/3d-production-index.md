---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-3D-INDEX
title: {{PROJECT_NAME}} 3D production index
status: Candidate
owner: Unassigned person — Art direction + Technical Art + Engineering + QA hats
updated: {{GENERATED_DATE}}
---

# {{PROJECT_NAME}} 3D production

This conditional overlay owns source-to-runtime technical-art facts for accepted
3D `AssetID` rows. Art direction and game meaning remain in `docs/game`; atomic
asset scope remains in `../registers/asset-register.csv`; work progress remains
in project state; gate acceptance remains with the owning project authority.

## Contracts

| File | Responsibility |
| --- | --- |
| `3d-production-profile.json` | Selected profile, required artifacts, validator, and honest limitations. |
| [3D asset contract](3d-asset-contract.md) | Units, axes, naming, budgets, variants, ownership, and acceptance. |
| [Export/import recipe](export-import-recipe.md) | Reproducible DCC, exporter, format, engine, importer, and reimport steps. |
| `registers/source-derived-asset-graph.csv` | Reference/authored source through editable derivative, export, import, and runtime consumer. |
| `registers/mesh-register.csv` | Geometry, transforms, UVs, normals/tangents, topology, and mesh budgets. |
| `registers/material-texture-register.csv` | Shader/material/texture semantics, color space, channels, compression, and provenance. |
| `registers/rig-animation-register.csv` | Skeleton, skinning, clips, root motion, events, retargeting, and deformation proof. |
| `registers/lod-collision-register.csv` | LOD transitions, collision, physics/navigation/occlusion use, and budgets. |
| `registers/3d-acceptance-matrix.csv` | Technical, visual, gameplay, accessibility, performance, provenance, and runtime evidence. |

## Operating loop

Contract → register source lineage → author/revise → validate technical surfaces
→ deterministic export/import → representative-build proof → Candidate receipt
→ independent asset/work gate. External repositories, add-ons, generators,
shaders, riggers, or exporters require a validated and locked capability binding
before use.
