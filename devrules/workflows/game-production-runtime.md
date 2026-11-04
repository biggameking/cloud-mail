---
description: Operate an accepted game-production plan toward player-visible artifact maturity through a durable queue without taking product-state authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Game Production Runtime

Use this workflow when an accepted game plan must be executed across multiple
packages, Agents, attempts, incidents, devices, or tasks. It connects
`$plan-game-production`, `$run-game-production`, and `$develop-game`; it is not
another project state machine.

Do not activate it for an isolated accepted package that can be completed and
verified directly with `$develop-game`, or for planning work that has no
accepted, hashed production handoff yet.

## Authority contract

| Surface | Owns | Must not claim |
| --- | --- | --- |
| `$plan-game-production` | Canonical facts, package identities, outcome classes, player-visible delta IDs, artifact-maturity current/target, authority scope, and gate decisions. | Runtime execution evidence that has not been reconciled. |
| `$run-game-production` | Queue projection, leases, bounded dispatch, recovery, incidents, evidence economics, candidate reconciliation, and convergence signals. | Canonical acceptance, maturity promotion, stage change, release, or a new package invented to keep work moving. |
| `$develop-game` | One accepted package's implementation and v3 execution receipt. | Work outside the declared boundary or promotion of its own candidate. |

`project-state/game-production-state.json`, or the project-declared equivalent,
remains the only persistent product-state authority. Runtime files are derived
operational state. Existing-project shadow adoption reads and hashes the state
file before and after observation; it never edits the authority.

## Entry gate

Require a v3 handoff that supplies:

- an accepted package identity, digest, write boundary, dependencies,
  acceptance criteria, and evidence destination;
- `OutcomeClass`, and `PlayableDeltaID` for player-visible work;
- plan-owned artifact identity plus current and target maturity;
- structured production-profile evidence requirements;
- successor lineage, integration checkpoint for non-player work, and a bounded
  evidence budget;
- physical-feel and visual-style contracts kept separate, with Style Bible,
  feedback revision/supersession, canary, fixed-state review, and lock evidence
  when art/content work applies; and
- a hashed persistent owner-authorization scope with protected actions and an
  optional expiry.

If the handoff is absent or invalid, initialize only `WAITING_FOR_PLAN` and
return the missing contract to `$plan-game-production`. Never infer an accepted
package from a roadmap label, a plausible next task, or an old evidence folder.

## Operational loop

1. Project the accepted handoff without changing its plan-owned fields.
2. Select one dependency-ready package within the declared concurrency and
   authorization scope.
3. Dispatch exactly that package to `$develop-game`; bind its lease generation,
   handoff identity, authority digest, evidence requirements, style lock, and
   evidence budget.
4. Require a v3 receipt. A player-visible candidate proves launch, direct
   input, start, play peak, terminal state, representative image/video,
   artifact identity, and build identity. A text marker is not playable proof.
5. Hash-verify package and profile evidence independently. Reconcile only to a
   candidate state and return it to the plan-owned gate.
6. Recover expired leases by observed effect state. Uncertain effects block;
   elapsed time alone never authorizes retry.
7. Report product progress, artifact-maturity observations, operational volume,
   evidence cost, and limitations as separate dimensions.

## Convergence and replan

Player-visible outcomes are the convergence backbone. Enabling,
risk-reduction, and maintenance work must name the future integration
checkpoint and cannot advance artifact maturity. When the queue has no
player-visible package/candidate, becomes maintenance-only, or repeats a
non-player successor family, emit a review/replan signal. Do not invent a
universal attempt count, elapsed-time threshold, or automatic successor; create
a structured change request for the plan owner with the changed hypothesis and
new evidence required.

Project observations may record a local problem, root cause, counterexample,
evidence, confidence, expiry, and regression guard. They cannot mutate or
install global Skills. Promotion requires cross-project recurrence, evaluation,
a canary, tests, and a versioned devrules release.

## Exit evidence

The runtime wave is complete only when every dispatched package is reconciled,
unknown effects are blocked or recovered, the evidence manifest and economics
agree with receipts, maturity remains explicitly observation-only, and the
candidate bundle is returned to the plan/gate owner. A runnable file or green
structural test alone does not promote a project gate.
