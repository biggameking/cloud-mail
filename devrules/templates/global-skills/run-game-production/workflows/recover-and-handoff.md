---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Recover and hand off

1. Inspect active leases, process/build evidence, task results, event journal,
   snapshots, incidents, outcome/maturity observations, evidence budgets, and
   owner authorization scope.
2. Reconcile whether an effect is absent, local/idempotent, durably recorded,
   or uncertain. Never infer safety from elapsed time alone.
3. Reconcile or block every uncertain task and name the missing evidence or
   decision. Preserve `OutcomeClass`, `PlayableDeltaID`, plan-owned maturity,
   evidence retention/deduplication, and Style Preflight lock identities.
4. If the task is a successor, compare its parent hypothesis and new evidence
   question. Repeated unchanged hypotheses, maintenance-only churn, or no
   named product/risk progress emits `REPLAN_REQUESTED` for the plan owner;
   do not revive it as a blind retry.
5. Validate runtime and affected evidence after recovery. If the runtime is
   `PAUSED`, explicitly run `resume --reason <evidence-backed reason>`; incident
   closure alone cannot enable claims.
6. Claim a safe task with a new fenced lease.
7. Generate a compact handoff with exact identities, active leases, attempts,
   candidate evidence, limitations, snapshots, protected facts, and next safe
   action. Include the plain-language blocker, whether it is an authority or
   verification gap, and any observation proposal. Observation proposals may
   suggest a Skill change but cannot modify or install governing instructions;
   global promotion needs cross-project recurrence, evaluation, canary, and a
   versioned release.
