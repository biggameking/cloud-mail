---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-EXTERNAL-INTEGRATIONS
title: {{PROJECT_NAME}} external integrations overlay
status: Candidate
depth: Operational
owner: Unassigned person — Production + Engineering + QA hats
updated: {{GENERATED_DATE}}
---

# External integrations overlay

This optional companion contract records external-tool discovery, assessment,
selection and execution boundaries. It is enabled only when the initializer is
run with `--external-integrations` (which also enables `--production-system`).

## Authority boundary

- `docs/game/` remains the authority for game and domain facts.
- `project-state/game-production-state.json` remains the only work-state
  authority. This overlay never adds a state file or work item and never changes
  a stage or gate decision.
- `docs/execution-plan/external-capability-bindings.csv` is planning
  authorization only. It maps a selected capability to an existing work item
  and execution package; it is not progress.
- `data/external-tools-register.csv` is a curated project register. Discovery
  results, rejected repositories and unavailable candidates stay outside the
  selectable catalog.
- `data/integrations.lock.json` pins selected capability, integration,
  repository commit and adapter references. Keep it secret-free.
- `ToolID` is the register/lock join key. An `IntegrationID` may be shared by
  multiple capability-level tool rows; each row still carries its own
  capability, commit and adapter pins.

## Companion workflow

The companion skill performs discovery, assessment, selection and (when an
approved binding permits it) execution. The plan-game-production skill accepts
only the resulting Candidate evidence through the normal work-package,
verification, evidence and state-transition contracts. Tool output never
promotes a work item or stage by itself, and this contract does not claim
licensing, runtime, quality or release success.

## Project contracts

| Contract | Owner | Purpose |
| --- | --- | --- |
| [`external-tools-register.csv`](../../data/external-tools-register.csv) | Companion selection | Approved or pilot tool/capability rows and reviewed pins |
| [`external-capability-bindings.csv`](external-capability-bindings.csv) | Plan execution | Existing state/package bindings and write/evidence boundaries |
| [`integrations.lock.json`](../../data/integrations.lock.json) | Companion lock | Secret-free selected pins and constraints |

Empty register, binding and lock integration arrays are valid until a tool is
selected. Run the portable validator after editing these contracts.
