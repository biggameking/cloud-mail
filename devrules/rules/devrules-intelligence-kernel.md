---
description: Govern the DevRules Intelligence Kernel as the unique owner of system-level feature deliberation, decision packets, growth-loop orchestration, and outcome-bound learning without replacing execution authorities.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# DevRules Intelligence Kernel

The DevRules Intelligence Kernel is the global cognition and decision control
plane for changes to DevRules itself. It determines whether a proposed feature
addresses a real problem, whether an existing owner can absorb it, what proof
would establish value, where execution belongs, and what outcome may later be
learned. It is not a universal implementation owner and cannot silently replace
the user's goal.

## Unique ownership

This rule is the sole normative owner of:

- system-level feature deliberation and its replayable Decision Packet;
- necessity, overlap, owner-conflict, and opportunity-lift review;
- routing a selected option to the existing implementation owner;
- coordinating the growth loop from observed signal to validated experience;
- proposing, but never unilaterally promoting, rule, workflow, module, or memory changes from experience.

It does not own Goal state, routing activation, workflow execution, module
implementation, architecture constraints, security, cost, test truth, Git
publication, delivery evidence, canonical memory, retrospective promotion, or
any domain-specific decision. Those owners remain authoritative.

## Constitution

1. The user owns the final objective and material product decision. The Kernel may challenge a proposed solution, expose trade-offs, recommend rejection or deferment, and record a human override; it cannot substitute an unrequested goal.
2. Verify the problem before accepting the feature. Distinguish a missing capability from failed discovery, routing, defaults, documentation, or an implementation defect.
3. Prefer, in order: no action, reframe, reuse, merge, bounded extension, reversible experiment, new capability, then systemic upgrade. A new owner is the last option, not the default.
4. One protocol has one active owner. A Decision Packet that cannot prove a unique owner must fail closed for L2/L3 work.
5. Evidence, provenance, freshness, conflicts, and unknowns are explicit. Inference cannot masquerade as repository authority or observed outcome.
6. Use the minimum sufficient change. Opportunity lift is reported separately from the user's required scope and cannot silently expand implementation.
7. Every selected option has observable expected outcomes, success indicators, failure thresholds, an observation owner, and rollback.
8. Implementation, merge, or absence of immediate complaint is not outcome proof. Learning begins only after actual results are bound to evidence.
9. A single episode cannot become a hard rule. Promotion remains governed by Memory, Retrospective, architecture, and user authority.
10. Kernel unavailability must not stop safe local work: fall back to existing governance for L0/L1. New owners, systemic migrations, normative mutation, and irreversible actions fail closed until deliberation is restored.

## Activation levels

- **L0 Local** — implementation-only change with no capability, owner, rule, workflow, routing, memory, or system architecture impact. Full deliberation is unnecessary.
- **L1 Fast Review** — every proposed DevRules feature: confirm problem, existing capability overlap, owner, outcome observability, and rollback.
- **L2 Full Deliberation** — new capability, rule, workflow, cross-owner change, persistent state, or shared behavior change.
- **L3 Strategic Review** — core architecture, self-iteration, global control plane, normative self-modification, irreversible migration, or broad autonomy.

The highest applicable level wins. Lowering a level requires evidence that the excluded system boundary is unaffected.

## Decision outcomes

Only these outcomes are valid:

`NO_ACTION`, `CLARIFY_OR_REFRAME`, `REJECT_LOW_VALUE`,
`DEFER_MISSING_EVIDENCE`, `REUSE_EXISTING`, `MERGE_INTO_EXISTING`,
`EXTEND_EXISTING`, `RUN_EXPERIMENT`, `CREATE_NEW_CAPABILITY`, and
`SYSTEMIC_UPGRADE`.

A blocking or unknown L2/L3 hard gate permits only no-action, reframe, reject,
or defer. `CREATE_NEW_CAPABILITY` additionally requires a demonstrated stable
capability gap and unique long-term owner boundary.

## Required Decision Packet

A formal L2/L3 decision records:

- normalized request, problem, constraints, non-goals, evidence, and expected outcomes;
- repository identity and authority-bound System Snapshot;
- exact, partial, adjacent, and conflicting capability owners;
- alternatives, including reuse or bounded extension when applicable;
- deterministic hard-gate results;
- conclusion, confidence, dissenting view, and reopening conditions;
- execution owner, workflow, experts, and prerequisites;
- validation and observation contract;
- separately scoped opportunity lift;
- learning hooks, unknowns, and evidence provenance.

`scripts/devrules-lib/intelligence-kernel/contract.mjs` is the executable schema
authority. Static JSON schemas are exchange projections and cannot weaken it.

## Self-growth boundary

The Kernel owns the reasoning loop that classifies signals, proposes evolution,
prioritizes experiments, observes results, and forms experience candidates.
`rules/self-iteration-delivery.md` continues to own branch, commit, remote, PR,
and exact-identity delivery proof. Memory and Retrospective continue to own
canonical retention and promotion. No migration may create two writers for the
same growth state or log.

Phase 4 introduces one project-local, candidate-only Growth Coordination state:

```text
.devrules/intelligence-kernel/growth/state.json
```

Its sole writer is
`scripts/devrules-lib/intelligence-kernel/growth-store.mjs`. Writes are explicit
`--apply`, dry-run by default, lock-protected, atomic, bounded, reversible, and
audited. A Growth Cycle must bind an intact Decision Packet and matching passing
Activation Receipt. One problem may have at most one open cycle.

Legacy evolution and Retrospective assets remain under their current owners.
The Kernel may read bounded candidate evidence through an adapter and issue a
Migration Receipt, but it cannot modify or promote the source. Local acceptance
must complete the inventory of ignored, untracked, device-private, generated,
and runtime-only writers before any real migration is accepted.

## Autonomy

The initial mode is `advisory`. `guarded` may enforce Decision Packets before
systemic work but remains user-overridable. `bounded-autonomous` is allowed only
for enumerated, reversible, non-normative actions backed by repeated closed-loop
outcome evidence. The Kernel must never autonomously create/delete normative
owners, weaken safety, perform irreversible migration, promote one episode to a
hard rule, or bypass an existing gate.

Phase 4 explicit operator writes are not autonomy. Phase 6 remains responsible
for real shadow calibration, scoped authorization, budgets, readback, rollback,
and kill switches before any bounded autonomous action can be considered.

## Acceptance

This rule is satisfied only when the active implementation:

- has one registered module owner and no duplicate authority;
- validates contracts strictly and rejects unknown fields and bypassed gates;
- can identify existing module owners from repository facts;
- produces replayable, content-addressed Decision Packets;
- activates at the correct level for feature proposals;
- routes execution without taking over the selected owner;
- has exactly one candidate-only Growth Coordination writer;
- proves dry-run zero-write, source immutability, migration idempotence, lock safety, atomic replacement, permissions, interruption recovery, and rollback;
- records expected and actual outcomes separately once Phase 5 is accepted;
- promotes only evidence-bound experience candidates through existing owners;
- defaults to advisory behavior and fails closed for unproven systemic mutation;
- carries focused positive, negative, replay, migration, and degradation tests.
