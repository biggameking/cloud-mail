---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Vertical-slice contract

Status: Candidate<br>
Project ID: `{{PROJECT_ID}}`<br>
Authority owner: `$plan-game-production`<br>
Runtime projection: `$run-game-production` only after package readiness is accepted

## Player outcome and risk

- Player promise represented:
- Highest risks tested:
- Start condition:
- Observable end predicate:
- Runtime profile and rationale:

## Complete representative path

Describe one start → learn/enter → core decision loop → variation or pressure → result → retry/recovery path. Do not replace the path with a feature list.

## Scope and cuts

| Included unit | Why representative | Evidence question | Throughput observation |
| --- | --- | --- | --- |
| TBD | TBD | TBD | Candidate |

Explicit non-goals, substitutes and stubs:

- TBD

Cut order and stop conditions:

- TBD

## Frozen contracts

- Canonical GameIntent identity/digest:
- Art-direction identity/digest:
- Architecture/data/save interfaces:
- Target platform/build profile:
- External Capability Pack locks, if any:
- Shared interfaces that must not drift during the run:

## Tooling-first foundation

| Tool or probe | Current risk/cost reduced | Work package | Acceptance | Normal-build isolation |
| --- | --- | --- | --- | --- |
| TBD | TBD | TBD | TBD | TBD |

## Package and ownership map

| StateWorkItemID | ExecutionPackageID | Player outcome | Write boundary | Dependencies | Executor | Evidence destination | Gate owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TBD | TBD | TBD | TBD | TBD | `$develop-game` | TBD | `$plan-game-production` |

## Representative evidence matrix

| Claim | Seed/input | Scene or fixture | Camera | State predicate | Build/engine/tool identity | Evidence path | Claim scope |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TBD | TBD | TBD | TBD | TBD | TBD | TBD | Agent-observable or experiential candidate |

## Critics and reconciliation

- Implementing identity:
- Independent visual/content critic:
- Independent gameplay/interaction critic:
- Performance/build reviewer when affected:
- Runtime reconciler:
- Project acceptance owner:

Critics report observed fact, violated contract, player impact, smallest repair direction and exact revalidation state. No fixed score or retry count overrides this project's gate.

## Exit decision

The runtime may return `CANDIDATE_READY`, `BLOCKED` or `CHANGE_REQUESTED`. Only the owning project gate may record acceptance, revision, rejection, pause or supersession with saved evidence.
