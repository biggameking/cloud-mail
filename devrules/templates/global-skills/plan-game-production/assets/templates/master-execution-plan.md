---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-001
title: {{PROJECT_NAME}} master execution plan
status: Candidate
depth: Outline
owner: Unassigned person — Production hat
updated: {{GENERATED_DATE}}
---

# Master execution plan

## Current position

- Current stage: read from machine state
- Current gate: read from the accepted gate contract
- Highest unresolved risk:
- Smallest experiment or increment:
- Explicitly deferred scope:

## Lifecycle

| Stage | Player/product question | Entry | Smallest authorized work | Exit evidence | Decision | Stop/delete condition |
| --- | --- | --- | --- | --- | --- | --- |
| Intake | What is true and unknown? |  |  |  |  |  |
| Product hypothesis | Is the player promise coherent? |  |  |  |  |  |
| Prototype | Does the highest-risk hypothesis hold? |  |  |  |  |  |
| Vertical slice | Can one slice prove quality and pipeline? |  |  |  |  |  |
| Production | Can stable increments be delivered? |  |  |  |  |  |
| Alpha/Beta/RC | Is quality sufficient for promotion? |  |  |  |  |  |
| Release/Learn | Can it ship, recover and learn? |  |  |  |  |  |

Preserve the project’s accepted stage vocabulary. Do not invent dates, budget or capacity.

## Critical path and parallelism

Record only dependencies supported by canonical contracts. Use `dependency-matrix.csv` as the machine-checkable package DAG.

## Current decision

Planning structure exists, but no gameplay, build, asset or platform gate is passed by this template.
