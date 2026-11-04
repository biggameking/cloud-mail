---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-004
title: {{PROJECT_NAME}} automation development SOP
status: Candidate
depth: Operational
owner: Unassigned person — Engineering + Production hats
updated: {{GENERATED_DATE}}
---

# Automation development SOP

## Start

1. Read repository instructions.
2. Run `python tools/validate_game_production_workspace.py .`.
3. Read machine state, canonical registry, current gate and risks.
4. Select the active/blocked/first dependency-ready work item.
5. Select its smallest ready execution package.
6. Declare Goal, Constraints, Done criteria, write boundary and verification.

## Loop

```text
baseline → smallest change/experiment → automated checks
→ manual/visual/device review as required → raw evidence
→ canonical/traceability/state update → diff review → authorized commit/push
```

Do not continue from chat memory, skip failed checks, create evidence after acceptance, or let generated files become editable authorities.

## Git boundary

Fetch and reconcile before push. Never force-push, delete an unknown branch, publish, sign, pay or change an external account without explicit authorization.{{EXTERNAL_INTEGRATIONS_SOP}}
