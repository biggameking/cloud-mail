---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-MAT-001
title: {{PROJECT_NAME}} atlas and cutting contract
status: Candidate
depth: Operational
owner: Unassigned person — Art direction + Technical-art hats
updated: {{GENERATED_DATE}}
---

# Atlas and cutting contract

## Artifact identities

- `ReviewBoard`: grouped concept/review image; may contain labels and empty cells.
- `AssetBatch`: grouped non-image production such as meshes or recordings.
- `CutAsset`: one atomic candidate produced from an accepted cell map.
- `RuntimeAtlas`: engine artifact built only from accepted atomic assets.

Never treat a ReviewBoard as a RuntimeAtlas.

## Required board contract

Record BoardID, revision, BatchID, SourceIDs, AssetIDs, layout, canvas, rows/columns, order, margins, gutter, safe padding, alpha policy, trim, pivot, output naming and tool version.

Every cell—including intentionally empty cells—must appear in `board-cell-map.csv`. Store source/output hashes so a recut can be reproduced.

## Gates

1. Mechanical: dimensions, alpha, grid, padding, naming and hash.
2. Human: identity, readability, style, unwanted text/logo/watermark and coherence.
3. Cut: deterministic cell mapping and atomic exports.
4. Engine: import preset, scale/pivot and representative scene.
5. Device: target-size readability, performance and accessibility where required.
