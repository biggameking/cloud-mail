---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Dispatch and reconcile

1. Run `validate`, `recover`, and `next`.
2. Claim the selected task with its lease token; preserve plan and package
   foreign keys in the dispatch envelope, including `OutcomeClass`,
   `PlayableDeltaID` when applicable, maturity target, successor lineage,
   evidence budget, and Style Preflight lock.
3. Invoke `$develop-game` for exactly that accepted package. The run layer does
   not edit implementation paths. The receipt records runtime task ID, lease
   generation and plan handoff ID, never the lease token.
4. Submit the returned execution receipt and raw evidence identities.
5. Reconcile with a different reviewer identity when independent review is
   required. Check IDs, digests, write boundary, checks, outcome class,
   playable delta, observed maturity, playable/build path, capability locks,
   artifacts, limitations, every required profile/package evidence ID, and the
   evidence budget/retention identity.
6. For `player_visible`, require a reproducible launch command, direct input,
   start state, representative play peak, terminal state, matching capture,
   and matching build/artifact identity when the profile contract calls for
   them. For other classes, require `no_player_delta=true` and do not emit a
   maturity advance.
7. Mark only `CANDIDATE_READY`, retry-ready with a changed hypothesis, or
   blocked. If lineage shows unchanged hypotheses, maintenance-only churn, or
   evidence without named product/risk progress, emit `REPLAN_REQUESTED`
   instead of a blind retry. Emit a candidate bundle for the upstream
   plan/gate.
