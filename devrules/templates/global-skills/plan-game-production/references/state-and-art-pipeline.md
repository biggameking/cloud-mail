---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# State and asset production contracts

## Contents

1. Project state
2. Work-item transitions
3. Art/content manifest
4. Optional board/batch workflow
5. Asset QA and continuation

## 1. Project state

Use one compact state file that points to canonical documents and evidence; do not copy their full contents.

Required shape:

```json
{
  "schema_version": 1,
  "project_id": "stable-id",
  "project_name": "Display Name",
  "current_stage": "project-defined-stage",
  "gate_status": "not_ready",
  "canonical_registry": "docs/game/00_governance/canonical-docs.md",
  "work_items": [],
  "next_actions": [],
  "updated_at": "ISO-8601"
}
```

Allowed gate statuses: `not_ready`, `candidate`, `accepted`, `blocked`.

The persisted shape requires a confirmed display name and stable project ID.
Before those exist, a chat-only continuation packet may wrap the same fields in
`DraftState` with `persistable:false` and null unknown identity fields, but it
must say it is not writable canonical state.

These values are readiness categories, not the original gate decision. Keep the domain decision (`Keep`, `Kill`, `Iterate`, `Production Ready`, and so on) in the gate document and decision log; use the mapping in `workflow-and-gates.md`. Work-item status is a third, independent state machine.

## 2. Work-item transitions

| From | Allowed next status |
| --- | --- |
| `proposed` | `ready`, `blocked`, `rejected` |
| `ready` | `in_progress`, `blocked`, `rejected` |
| `in_progress` | `review`, `blocked`, `rejected` |
| `review` | `accepted`, `in_progress`, `blocked`, `rejected` |
| `blocked` | `ready`, `in_progress`, `rejected` |
| `accepted` | `superseded` through an explicit change decision |
| `rejected` | none |
| `superseded` | none |

Each item needs ID, lane, status, goal, scope, exclusions, acceptance, evidence, dependencies, owner, and blocked reason. An automation-ready project may also store `execution_package_refs`, an array of stable package IDs that plan and constrain the item. The package table is not another progress state machine: only the work item's canonical status changes progress. Save evidence before transition to `accepted`. Starting `in_progress` requires every dependency to be `accepted`. Transitioning to `superseded` requires new, explicitly supplied change-decision evidence, stored in both `evidence` and `change_decision_evidence`. Every selector and transition command validates the complete state before acting. Update atomically and preserve unknown fields.

## 3. Art/content manifest

Minimum fields:

```text
AssetID, Domain, SourceDocument, SourceID, DeliverableType, Variant,
State, Direction, FramesOrDuration, TechnicalSpec, EditableMaster,
ExportPath, EnginePath, Owner, License, Stage, ScopeStatus,
Priority, ProductionStatus, ReviewStatus, Evidence, Notes
```

Use stable IDs and explicit source links. `ScopeStatus` is separate from production status:

- scope: `Included`, `Candidate`, `Later`, `Rejected`;
- individual-asset production: `Planned`, `InProgress`, `ReviewNeeded`, `Accepted`, `NeedsRevision`, `Imported`, `Archived`.

`NeedsRevision` belongs to an individual asset's production ledger. The optional
board/batch ledger below uses `NeedsRework`; do not merge the two state domains.

Candidate content must not silently become an Included production commitment.

In an automation-ready workspace, keep these records distinct under the project's material-engineering authority:

- asset register: one row per deliverable;
- review board: grouped human-review surface;
- batch ledger: production scheduling and status;
- cut specification: how accepted source outputs become files;
- board-cell map: deterministic cell-to-asset mapping;
- runtime atlas: optimized engine artifact, never the source review board;
- import preset: repeatable engine settings;
- provenance/license register: origin, rights, restrictions, and evidence;
- import acceptance: representative in-engine result and QA.

Passing a mechanical board inspection does not accept visual direction, provenance, cutting correctness, engine import, or gameplay readability.

For owner-created or AI-generated project assets, a dated and scoped owner attestation may satisfy origin/allowed-use provenance when the owner explicitly provides it. Do not infer this attestation, broaden it to unspecified assets, or reconstruct unknown historical tool/model fields. Provenance acceptance still leaves visual, technical, cut/export, import, context, platform and release gates unchanged.

## 4. Optional board/batch workflow

Use boards/batches only for grouped concept generation, outsourcing, capture, recording, or other bulk work. Add:

```text
BoardID, BatchID, SourceIDs, Layout, PlannedFilename, PromptOrBrief,
CuttingOrEditingRule, Acceptance, Status, OutputPath, Reviewer, Evidence
```

Canonical board transitions (and no others):

| From | Allowed next status |
| --- | --- |
| `Planned` | `BriefReady`, `Rejected`, `Archived` |
| `BriefReady` | `InProgress`, `NeedsRework`, `Rejected`, `Archived` |
| `InProgress` | `ReviewNeeded`, `NeedsRework`, `Rejected` |
| `ReviewNeeded` | `Accepted`, `NeedsRework`, `Rejected` |
| `NeedsRework` | `BriefReady`, `InProgress`, `Rejected`, `Archived` |
| `Accepted` | `Imported`, `Archived` |
| `Imported` | `Archived` |
| `Rejected` | `Archived` |
| `Archived` | none |

`Accepted` requires newly recorded `review:<path-or-id>` human-review evidence.
`Imported` retains it and requires newly recorded `in-engine:<path-or-id>` representative in-engine evidence and a passed
engine QA result. A non-empty `BlockedReason` blocks batch selection until a
legal transition clears it.

Do not advance to the next batch when the current quality gate blocks it. Never claim a batch completed from filenames or chat history alone.

## 5. Asset QA and continuation

Check as applicable:

- correct ID, source, variant, state, dimensions, frame count/duration and naming;
- source/editable master and export are retained;
- provenance, consent and license are recorded;
- visual/audio style and gameplay readability match accepted anchors;
- alpha is real, grid is cuttable, padding sufficient, no unwanted text/watermark/logo;
- size/scale/pivot/loop/import settings meet the engine contract;
- small-scale, stress-scene and accessibility checks pass;
- asset is verified in a representative build, not only in an editor/viewer.

When continuing, read the state, execution package, manifest, current batch, approved anchors, cut/cell mapping, provenance, import contract, review evidence, and generated files. If any disagree, reconcile before production.
