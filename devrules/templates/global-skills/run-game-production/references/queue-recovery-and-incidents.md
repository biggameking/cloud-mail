---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Queue, recovery, and incidents

Read this reference for dispatch, parallel waves, expired leases, uncertain
effects, terminal conflicts, or interrupted sessions.

## Queue compilation

Every work order must preserve the plan's project, state-work-item, execution-
package, handoff, package, write-boundary, evidence-destination, and capability
identities, together with its dependencies, priority/risk ordering signals,
retry policy, acceptance criteria, and evidence requirements. The run layer may
add only a lease, attempts, blocked-by projection, timestamps, and reconciliation
metadata. It may not split or merge product scope or silently invent dispatch
defaults.

It must also preserve `OutcomeClass`, `PlayableDeltaID` when the package is
`player_visible`, plan-owned maturity target, successor lineage, evidence
budget, and any Style Preflight lock. A non-player package explicitly carries
`no_player_delta=true` and an integration checkpoint or named risk. Run records
an observed maturity only as candidate evidence; it never promotes the plan's
maturity.

Ready work is sorted by declared priority, then risk signal, then attempt and
stable ID. Sorting is deterministic but advisory; a protected decision or
unresolved dependency still blocks dispatch.

Before dispatch, compare the candidate with its lineage. A successor must name
the changed hypothesis and new evidence question. Repeated unchanged
hypotheses, maintenance-only churn, or cost/evidence growth without named
product or risk progress produces a structured `REPLAN_REQUESTED` change
request to the plan owner. It does not create an unbounded retry chain. Numeric
counts remain review signals unless the project contract makes one hard.

## Lease recovery

Before recovery:

1. inspect the current lease token, Agent, heartbeat, expiry, process/build
   evidence, and task result;
2. distinguish no effect, idempotent local effect, durable candidate result,
   and uncertain external effect;
3. reconcile existing artifacts and receipts before creating a new attempt;
4. issue a fresh lease generation only after prior ownership is no longer
   active or is explicitly superseded.

Never kill a process, steal foreground work, reissue spend/provider actions, or
delete an artifact merely because a heartbeat expired.

## Incidents

An incident pauses new claims while preserving current evidence. Record impact,
build/source identity, reproduction, containment, rejected hypotheses, root
cause, recovery decision, and verification. Closing an incident returns the
runtime to `PAUSED`; validation, recovery, and affected regression evidence are
required before the explicit `resume --reason <evidence-backed reason>` action.
Claims remain forbidden in `PAUSED`; incident closure alone never resumes work.

## Terminal safety

`CANDIDATE_READY`, `CANCELLED`, and `SUPERSEDED` are immutable. A new handoff
may add successor work but cannot rewrite what an earlier attempt reported.
Queue replacement must detect terminal rewrites, dependency cycles, duplicate
IDs, and active write-boundary overlap.

For art/content work, queue validation also checks that the handoff's Style
Bible/hash lock, representative canary, and in-engine fixed-state review are
identified before batch work is dispatched. A changed art brief must carry an
explicit supersession edge. Run checks presence and identity only; art
acceptance remains outside its authority.
