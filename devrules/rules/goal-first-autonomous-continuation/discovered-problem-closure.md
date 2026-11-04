---
description: Classify and close a verified problem discovered during execution as task-owned, bounded adjacent, different-owner, or outside autonomous repair.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: regression:goal-autonomy-selftest; regression:goal-autonomy-boundary-selftest; regression:goal-orchestrator-selftest; regression:goal-progress-circuit-breaker-selftest; regression:autonomous-interruption-problem-closure-selftest; regression:autonomous-development-continuation-selftest; regression:workflow-wait-admission-selftest
review_after: 2026-11-29
escape_condition: no problem was discovered during execution of the current task
escape_scope: rule-applicability
---

# Goal-First Continuation: Discovered-Problem Ownership

Detail section of `../goal-first-autonomous-continuation.md`. The decision card
states when to read this file; the contract here is normative and unchanged by
the split.

## Discovered-Problem Closure

A problem discovered while executing the current task is not automatically
“unrelated”. Classify it from evidence before either changing it or reporting
it:

1. **Task-owned defect — repair is mandatory.** The defect blocks or falsifies
   a current criterion, breaks a task-owned prerequisite, was introduced by the
   current delta, or leaves the same changed owner/contract internally
   inconsistent. Reproduce it, make the smallest causal repair, rerun the
   failing oracle and the parent proof, then continue.
2. **Bounded adjacent defect — repair automatically.** The defect does not
   currently block the parent, but every admission condition below passes.
   Repair and verify it in the same run without asking the user for a second
   instruction.
3. **Different-owner bounded defect — isolate and close.** When the admission
   conditions pass but another stable owner controls the repair, freeze the
   parent acceptance boundary and execute one bounded child unit, separate
   commit, or stacked PR as required by repository topology. The primary Agent
   owns reintegration and proof; delegation is not deferral to the user.
4. **Outside autonomous repair — do not silently expand.** A suspicion,
   style-only improvement, speculative robustness idea, broad redesign,
   unbounded sibling sweep, unknown root cause, unverifiable change, protected
   side effect, or material product/public-contract decision fails admission.
   Continue unaffected work and report only the exact retained boundary or
   material risk; do not turn it into ceremonial paperwork.

A bounded adjacent defect is admitted only when all of these are true:

- objective evidence exists: a reproduction, failing check, invalid state,
  contract contradiction, or direct current-path observation; naming,
  adjacency, code smell, or possibility is insufficient;
- it was encountered on the active execution path, dependency chain, affected
  caller, or stable owner while performing authorized work, rather than through
  an exploratory repository-wide sweep;
- the root cause and smallest correct repair are understood;
- the change is bounded and reversible, preserves protected data and external
  authority, and does not create a new feature or unresolved material behavior
  choice;
- a focused oracle and the nearest affected regression can truthfully verify
  the repair and its non-interference; and
- repairing it now will not abandon, weaken, or materially delay the parent
  acceptance contract.

Once an Agent mentions a verified fixable problem in a user-facing update or
completion report, the same run must provide an in-scope disposition:
`repaired-and-verified`, `isolated-and-closed`, or
`retained-human/protected-boundary` with the exact missing action. In a read-only
review or proposal-first task, `review-proposal` closes the finding with its
evidence, impact and concrete suggested edit; it grants no repair authority.
“Also found an issue; handle later” is not closure. Do not manufacture a reportable issue
from speculative review merely to create more work.
