---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-INDEX
title: {{PROJECT_NAME}} execution-plan index
status: Candidate
depth: Operational
owner: Unassigned person — Production hat
updated: {{GENERATED_DATE}}
---

# {{PROJECT_NAME}} execution plan

`docs/execution-plan/` sequences bounded work. It does not redefine product, design, data, technical, QA or asset facts.

## Entry points

| File | Responsibility |
| --- | --- |
| [Master execution plan](master-execution-plan.md) | Lifecycle, critical path and stage exits |
| [Work-package contract](work-package-contract.md) | Required package fields and Ready/Done rules |
| `work-packages.csv` | Bounded package catalog |
| `dependency-matrix.csv` | Package DAG and failure behavior |
| `traceability.csv` | Requirement-to-evidence chain |
| [Acceptance and evidence](acceptance-and-evidence.md) | Acceptance honesty and evidence identity |
| [Automation SOP](automation-development-sop.md) | Repeatable continuation loop |
| [Environment prerequisites](environment-prerequisites.md) | Tools, devices and external blockers |

Machine status remains in `project-state/game-production-state.json`. `PlanningStatus` in execution CSVs is not implementation status.{{EXTERNAL_INTEGRATIONS_EXECUTION_INDEX}}
