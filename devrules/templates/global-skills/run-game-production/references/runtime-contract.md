---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Runtime contract

Read this reference before changing the CLI, schemas, templates, state machine,
or project-local runtime.

## Project-local files

`docs/production-runtime/` is an operational store. Its canonical files are:

- `runtime-config.json` — paths, lease policy, evidence policy, and immutable
  authority references;
- `run-state.json` — operational state, active/blocked task IDs, build
  observation, incident, snapshot, and next safe action;
- `plan-handoff.json` — hashed planner-owned input;
- `work-orders.json` — derived dispatch DAG keyed to existing plan IDs;
- `document-registry.json` — hashes of upstream/candidate documents without
  claiming their content authority;
- `evidence-manifest.json` — candidate evidence identities and verification;
- `cost-ledger.csv`, `audit/events.jsonl`, `task-results/`, `incidents/`,
  `reports/`, `context/`, and `snapshots/`.

The handoff and task-result contracts additionally carry the plan-owned
`OutcomeClass`, `PlayableDeltaID` when required, maturity target, structured
profile evidence requirements, successor lineage, evidence budget, and
authorization scope. A result may carry `observed_maturity` and a
`REPLAN_REQUESTED` signal, but no run file may write canonical current/target
maturity, acceptance, gate, release, or stage-transition state.

Raw playable/build/media evidence lives under `docs/production-evidence/`.
Project-owned canonical game facts remain under the locations declared by the
plan, normally `docs/game`, `docs/execution-plan`, and `docs/design-materials`.

## State machines

Run states:

```text
UNINITIALIZED -> WAITING_FOR_PLAN -> READY -> DISPATCHING -> RECONCILING
                                          \-> PAUSED | BLOCKED | INCIDENT
```

`CHANGE_REQUESTED` and `ABORTED` are explicit side states. There is no run-
owned release, maintenance, stage-gate, or accepted state.

Operational task states:

```text
DRAFT -> READY -> CLAIMED -> RUNNING -> RECONCILING -> CANDIDATE_READY
                          \-> READY | BLOCKED | CANCELLED | SUPERSEDED
```

`CANDIDATE_READY` is terminal for that attempt identity. Corrections use a
successor task or a new plan handoff; terminal history is never rewritten.

## Persistence invariants

- Atomic replace for authoritative JSON writes and append+fsync for audit
  events.
- One runtime lock fences concurrent state mutation.
- Lease token, Agent identity, expiry, and attempt generation fence task work.
- Unknown/missing plan IDs, package digests, or capability locks fail closed.
- Paths must remain project-relative and within declared write/evidence
  boundaries.
- Snapshots are integrity archives, not automatic rollback authority.
- Recovery never assumes a side effect did or did not happen; uncertain
  effects enter `BLOCKED` with required reconciliation evidence.

Numeric lease durations and retry budgets are project policy inputs. Expiry is
evidence that ownership must be reconciled, not permission to kill a process or
repeat a non-idempotent external effect.

Evidence is retained by declared policy. A minimal proof bundle is preferred;
deduplication keys prevent repeated copies, while caches, temporary logs, and
`.pyc` files are not evidence. Expected/observed byte and time budgets are
review signals unless the project contract makes a limit hard. When a queue
produces no named product/risk progress, runtime emits a replan/change request
instead of silently relaxing the contract.
