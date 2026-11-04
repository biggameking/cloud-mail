---
description: Generated leaf card for the repeatable-automation routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# repeatable-automation leaf card (generated)

Generated from `routing/domains/repeatable-automation.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Proven repeated actions, batch manifests, resumable execution, and reconciliation.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- repeatable-task-automation: Two or more items or runs share one stable action and success predicate → workflows/repeatable-task-automation.md
- automation-opportunity-audit: The user requests a comprehensive automation or DevOps review, wants recurring manual work… → workflows/automation-opportunity-audit.md
