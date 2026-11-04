---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Authority and handoff

Read this reference when creating, validating, or repairing the boundary among
`$plan-game-production`, `$run-game-production`, `$develop-game`, and
`$integrate-game-production-tools`.

## Single authority model

The plan owns all product and progress decisions. The run layer stores only an
operational projection. The implementation layer returns candidate evidence.
The integration layer owns reusable external capability identity.

| Fact | Canonical owner | Run-layer treatment |
| --- | --- | --- |
| Player promise, pillars, non-goals, engine/platform, stage | Plan | Immutable handoff projection; drift opens a change request. |
| StateWorkItemID, ExecutionPackageID, readiness, acceptance | Plan | Required foreign keys; never created or advanced by run. |
| Package dependencies, priority/risk ordering, retry/evidence contract | Plan | Immutable dispatch projection; run adds no defaults. |
| Task lease, attempt, blocked-by projection, incident, snapshot | Run | Durable operational authority. |
| Code/assets/build changes and execution receipt | Develop | Candidate input reconciled by run. |
| Capability version/digest/status/project binding | Integrate + plan binding | Validated immutable input; drift blocks dispatch. |
| Gate decision and project transition | Plan/project gate | Candidate bundle output only. |

The same boundary applies to outcome and maturity. The handoff is the source
of truth for `OutcomeClass`, `PlayableDeltaID`, current/target maturity,
package scope, and any art/content lock. Run may validate and report an
observation; it cannot create a missing product delta, reinterpret a package
as player-facing, or advance maturity.

Use these outcome classes explicitly:

| OutcomeClass | Required run meaning | Maturity effect |
| --- | --- | --- |
| `player_visible` | A reproducible player-observable change identified by `PlayableDeltaID`. | Candidate observation may be compared with the plan target; plan alone may promote. |
| `enabling` | Tooling, data, interface, or pipeline work with `no_player_delta=true`. | No maturity advancement; name the integration checkpoint. |
| `risk_reduction` | Evidence that narrows a named technical/design risk with `no_player_delta=true` unless the plan explicitly says otherwise. | No maturity advancement. |
| `maintenance` | Repair, migration, cleanup, or health work with no new player promise. | No maturity advancement. |

The shared artifact-maturity ladder is
`NO_RUNNABLE_ARTIFACT` → `MACHINE_RUNNABLE` → `DEVELOPER_PLAYABLE` →
`OWNER_ONE_CLICK_PLAYABLE` → `EXTERNAL_PLAYTEST_READY` →
`VERTICAL_SLICE_CANDIDATE` → `RELEASE_CANDIDATE`. A run receipt may include an
`observed_maturity` and its proof, but `current_maturity` and `target_maturity`
remain planner-owned fields. A non-player outcome must not report an increase
even if it makes a later player-visible package easier.

## Required handoff

The handoff records:

- schema and handoff identity;
- project ID and plan baseline path/hash;
- current stage and milestone as non-editable projections;
- production profile, maximum concurrency, snapshot triggers, and profile-level
  evidence requirements;
- persistent owner authorization scope and the protected actions that remain
  outside it;
- gate owner and candidate-evidence destination;
- one or more accepted packages with existing state-work-item and execution-
  package IDs, package path/hash, dependency IDs, priority/risk ordering signals,
  write boundary, evidence destination, evidence and retry contracts, acceptance
  criteria, rollback note, capability bindings, `OutcomeClass`,
  `PlayableDeltaID` when required, maturity target, successor lineage, and
  evidence budget;
- for art/content packages, the Style Bible identity/hash, representative
  canary identity, fixed-state review requirement, and explicit supersession
  of any older brief;
- known gaps and explicit protected actions.

The run layer validates identity and shape. It does not reinterpret the game
design or infer readiness from a filename. A changed baseline hash, package
digest, write boundary, capability lock, or gate owner invalidates the derived
queue until the plan issues a new handoff.

Profile-level evidence requirements are structured contracts, not hints. Each
requirement has a stable ID, claim, evidence type, state predicate, requiredness,
and identity/reproduction rule. Reconciliation must account for every required
ID and must reject a generic passing check that does not prove the declared
claim.

## Candidate return

For each package, return an envelope containing the original foreign keys,
handoff and package digests, operational attempt and lease identity, validated
`$develop-game` receipt, evidence/artifact digests, reconciliation findings,
cost observations, incidents, limitations, outcome class, playable delta,
observed maturity, and any `REPLAN_REQUESTED` signal. Its result is one of
`candidate`, `failed`, or `blocked`; it has no accepted state.

Successors preserve terminal history and include `parent_package_id`, the
changed hypothesis, the new evidence question, and expected player-visible
delta. Repeating an unchanged hypothesis, maintenance-only queue, or evidence
bundle without named product/risk progress emits a structured change request
to the plan owner instead of another blind successor. Numeric counts remain
review signals unless a project contract makes them hard.

The develop receipt binds to the runtime task ID, lease generation and plan
handoff ID. It never records the lease token.
