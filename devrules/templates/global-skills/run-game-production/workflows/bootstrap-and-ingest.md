---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Bootstrap and ingest

1. Initialize only the project-local operational runtime. With no handoff it
   remains `WAITING_FOR_PLAN` and has no executable queue.
2. Validate the incoming handoff against `plan-handoff.schema.json` and verify
   its plan baseline, package identities/digests, write/evidence boundaries,
   gate owner, capability bindings, persistent owner authorization scope,
   `OutcomeClass`, `PlayableDeltaID` when required, maturity target,
   successor lineage, evidence budget, and structured profile evidence
   requirements.
3. Copy the validated handoff into the runtime, register its digest, and derive
   an empty or supplied operational queue. Do not edit upstream plan files.
4. For `player_visible`, require a non-empty `PlayableDeltaID`. For
   `enabling`, `risk_reduction`, or `maintenance`, require
   `no_player_delta=true` and an integration checkpoint or named risk. Reject
   any handoff that treats these outcomes as a maturity promotion.
5. For art/content packages, require Style Preflight identities: the current
   Style Bible/hash lock, representative canary, in-engine fixed-state review,
   and an explicit supersession edge when feedback replaced an older brief.
6. Reject placeholders, missing package identities, unknown capability locks,
   and any request to infer readiness.
7. Run runtime validation before the first claim.
