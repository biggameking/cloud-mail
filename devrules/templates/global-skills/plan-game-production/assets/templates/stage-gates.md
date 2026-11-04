---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Stage Gates

| Stage | Question / hypothesis | Entry | Scope and exclusions | Acceptance | Evidence | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| Intake | What is true, unknown, constrained and excluded? |  |  |  |  | Not ready |
| Product hypothesis | For whom is what experience valuable? |  |  |  |  | Not ready |
| Risk framing | What could invalidate the project fastest? |  |  |  |  | Not ready |
| Prototype | Does the highest-risk gameplay/UX/technical hypothesis hold? |  |  |  |  | Not ready |
| Vertical slice | Can one small segment represent target quality and the whole pipeline? |  |  |  |  | Not ready |
| Production planning | Are scope, capacity, dependencies and pipelines closed? |  |  |  |  | Not ready |
| Iterative production | Can the team deliver stable playable increments? |  |  |  |  | Not ready |
| Alpha/Beta/RC | Is functionality, content and release quality sufficient? |  |  |  |  | Not ready |
| Release/Learn | Can the product ship, recover, support and learn? |  |  |  |  | Not ready |

Execution stages close in this order:

```text
freeze goal → smallest implementation/experiment → tests/playtest → audit
→ acceptance decision → evidence archive → focused commit/handoff
```

Planning-only stages (`Intake`, `Product hypothesis`, `Risk framing`, and `Production planning`) replace “implementation” with the smallest document, research, model, or throwaway experiment authorized by that gate. If the user has not authorized development, no gameplay code, production asset, build, or playable-stage gate may be created or passed.

Record the exact domain decision in this document and the decision log. Map it to the compact state-file `gate_status` using `references/workflow-and-gates.md`.
