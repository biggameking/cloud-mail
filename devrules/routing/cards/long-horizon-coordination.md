---
description: Generated leaf card for the long-horizon-coordination routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# long-horizon-coordination leaf card (generated)

Generated from `routing/domains/long-horizon-coordination.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Cross-domain goal continuity, delegated project judgment, bounded phases, evidence gates, and resumable handoffs.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- long-horizon-goal-continuity: A request combines a durable terminal outcome with material breadth and a credible… → workflows/long-horizon-goal-continuity.md
- codex-task-transition: A valid Codex delegation envelope explicitly authorizes creating a fresh task and beginning the… → workflows/codex-task-transition.md
- operator-proxy-decision-hub: The user explicitly designates or invokes an operator proxy, user proxy, decision hub, main… → workflows/operator-proxy-decision-hub.md
- resident-operator-supervision: The user asks to keep their own long-running Agent work alive on a device, to continue or advance… → workflows/resident-operator-supervision.md
