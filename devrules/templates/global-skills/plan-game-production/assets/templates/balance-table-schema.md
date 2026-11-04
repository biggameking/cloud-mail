---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Balance Table Schema

Status: `Candidate`
Owner: Unassigned person — Balance-design hat

## Table registry

| Authored table | Design purpose | Primary key | Dependencies | Generated consumers | Owner | Validation |
| --- | --- | --- | --- | --- | --- | --- |

## Field contract

| Field | Type | Required | Unit | Range / enum | Default | Example candidate | Foreign key | Null behavior | Design meaning |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | string | Yes | — | stable unique ID | — | `candidate_001` | — | forbidden | Runtime and cross-table identity |

## Formula contract

| Formula ID | Expression | Inputs and units | Output and unit | Design intent | Guardrails | Test scenario |
| --- | --- | --- | --- | --- | --- | --- |

## Candidate seed rows

Seed values are provisional test inputs, not accepted balance. State their rationale and validation range.

```csv
id,status,notes
candidate_001,Candidate,Replace only after evidence
```

## Tuning and simulation

- Fixed baseline / seed:
- One variable family changed per pass:
- Target range and failure signals:
- Simulation or replay scenario:
- Rollback values:
- Export and drift check:

## Acceptance and evidence

- One human-authored source is named; exports are generated and must not be hand-edited.
- IDs, types, units, ranges, enums, defaults, foreign keys, ordering and null behavior validate.
- Formulas are calculable and connected to player-visible outcomes.
- Candidate values are never presented as measured or accepted results.
