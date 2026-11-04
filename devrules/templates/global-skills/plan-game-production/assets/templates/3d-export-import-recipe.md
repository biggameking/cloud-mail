---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-3D-EXPORT-IMPORT
title: {{PROJECT_NAME}} deterministic 3D export and import recipe
status: Candidate
owner: Unassigned person — Technical Art + Engineering hats
updated: {{GENERATED_DATE}}
---

# {{PROJECT_NAME}} deterministic 3D export/import recipe

## Toolchain identity

- DCC/version and required plug-ins:
- Generator/model/weights/version and acquisition/update boundary, if used:
- Exporter/version and file format/version:
- Engine/editor/renderer/importer versions:
- OS/toolchain constraints and pinned capability bindings:

## Authoritative inputs

- Editable source roots and source-derived graph nodes:
- Selection/collection/layer rules:
- Unit, axis, transforms, modifiers, instances, naming, hierarchy, materials, rigs, clips, LODs, and collision inputs:
- Bake/generation steps, deterministic seeds, caches, and invalidation:

## Export recipe

1. Preflight validation command/checklist:
2. Exact selection and preparation:
3. Exact export command or saved preset plus digest:
4. Output location, naming, format options, sidecars, and expected hashes:
5. Partial failure, cancellation, retry, cleanup, and rollback:

## Engine import recipe

1. Canonical destination and generated/imported boundary:
2. Import preset/version/digest and per-asset overrides:
3. Material/shader, skeleton/animation, LOD, collision, compression, streaming, and platform settings:
4. Reimport command/checklist and expected source-control diff:
5. Missing/incompatible reference behavior and failure visibility:

## Proof

- Clean-machine or clean-cache reproduction:
- Reimport stability and digest/diff evidence:
- Representative scene/build identity, platform, camera, lighting, interaction, animation, collision, and budget evidence:
- Known manual steps and elimination plan:
- Limitations and owning acceptance decision:
