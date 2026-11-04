---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: "{{PROJECT_PREFIX}}-ART-MASTERPLAN"
title: "{{PROJECT_NAME}} Art Asset Master Plan"
status: Candidate
owner: "Unassigned person — Art-direction hat"
authority: "Material production planning"
updated: "{{GENERATED_DATE}}"
---

# {{PROJECT_NAME}} Art Asset Master Plan

Status: `Candidate`
Owner: Unassigned person — Art-direction hat

## Scope and source boundary

- Accepted content/system authorities:
- Candidate authorities:
- Current stage and allowed scope:
- Explicit exclusions:
- Style/readability anchors:
- Provenance and licensing constraints:

## Asset taxonomy

| Domain | Category | Deliverable type | Source IDs | Variants / states | Stage | Scope status | Production status | Review status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

Use `asset-register.csv` for individual deliverables. Every production candidate must trace to an accepted or explicitly Candidate source ID.

## Board and batch plan

| BoardID | BatchID | SourceIDs | Purpose | Layout | Planned filename | Editing/cutting rule | Acceptance | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

Use boards only when grouped concept generation, outsourcing, recording, capture, or another bulk operation materially reduces production cost. A board is not an individual production asset.

## Technical contract

- Editable masters:
- Export formats:
- Perspective, scale and pivot:
- Palette, material and readability:
- Animation/VFX budgets:
- Engine import paths/settings:
- Small-scale and stress-scene checks:

## QA and continuation gate

- Verify source, consent/license, style, alpha, watermark/text/logo, grid/padding, naming and source-to-cell mapping.
- Keep generated work at `ReviewNeeded` until manual review passes.
- Do not start the next batch while the current batch contains blocking `ReviewNeeded`, `NeedsRework`, or unresolved provenance.
- Require newly recorded representative in-engine evidence and passed engine QA before `Imported`.
