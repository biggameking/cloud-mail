---
description: Local maintenance boundary for the DevRules Intelligence Kernel module.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: devrules
side_effects: local
---

# Intelligence Kernel Module Boundary

Read `README.md`, `module.json`, `rules/devrules-intelligence-kernel.md`, the
current phase execution plan, and the nearest runtime owner before changing this
module.

Revision 8 may claim only:

- `intelligence.contract@1`
- `intelligence.feature-assessment@1`
- `intelligence.system-snapshot@1`
- `intelligence.activation-gate@1`
- `intelligence.self-growth@1`
- `intelligence.outcome-learning@1`

The only project-local candidate-state writer is `growth-store.mjs`. Do not add
another outcome, episode, candidate, migration, Memory, or Retrospective writer.

Never treat implementation, commit, merge, documentation, synthetic data, test
fixtures, or model inference as observed success. Never use one Episode as a
canonical rule. Historical feedback must be bounded, public-safe, and loaded
only into live snapshots; replay remains bound-input-only.

`intelligence.bounded-autonomy@1` remains unimplemented in this phase.
