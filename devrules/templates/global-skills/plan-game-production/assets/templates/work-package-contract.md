---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-002
title: {{PROJECT_NAME}} work-package contract
status: Candidate
depth: Operational
owner: Unassigned person — Production + QA hats
updated: {{GENERATED_DATE}}
---

# Work-package contract

Each non-trivial package declares:

```text
Package ID and state WorkItemID
Goal
Scope and out of scope
Dependencies
Canonical inputs and affected contracts
Write boundary
Deliverables
Acceptance and tests
Evidence destination
Rollback
Owner
Optionality and planning status
Approval boundary
```

## Ready

- state item exists or the package is explicitly a future Candidate;
- dependencies are accepted;
- canonical inputs and write boundary exist;
- acceptance and evidence destination are actionable;
- required user/external approval has been obtained.

## Done

- deliverables stay within the write boundary;
- automated and required manual checks ran;
- raw evidence was saved;
- affected authorities and traceability agree;
- rollback remains possible or its loss was approved;
- only then may the state item advance.

Package planning status never replaces the machine work-item status.
