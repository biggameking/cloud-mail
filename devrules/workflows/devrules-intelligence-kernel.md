---
description: Deliberate DevRules feature proposals, gate implementation entry, route accepted work to the correct owner, coordinate candidate-only growth cycles, and close later outcome-learning loops under existing governance.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# DevRules Intelligence Kernel Workflow

Use this workflow for a proposed DevRules feature, capability, rule, workflow,
architecture change, self-iteration change, or autonomy expansion. It produces
a decision and activation contract; the selected owner performs the change.

## State machine

`received -> normalized -> snapshot-bound -> deliberated -> decided -> activation-checked -> routed -> implemented -> growth-cycle-open -> observed -> learned -> closed`

Terminal non-implementation states are `no-action`, `rejected`, `deferred`, and
`reframed`. A later evidence change may reopen them through a new Decision
Packet that references the earlier decision.

## 1. Normalize

Record the original request, intended outcome, underlying problem, constraints,
non-goals, user-proposed solution, evidence, expected outcomes, and rollback.
Do not turn the proposed solution into the problem statement. L2/L3 proposals
must carry explicit fresh evidence and an explicit rollback; generated defaults
cannot satisfy those gates.

## 2. Select activation level

Use L1 for an ordinary feature request, L2 for capability/owner/rule/workflow or
persistent shared behavior, and L3 for core architecture, self-growth, global
control planes, normative mutation, autonomy, or irreversible migration. L0 is
reserved for a proven local implementation detail and does not bypass the
normal code-change workflow. The gate rejects level downgrade.

## 3. Assemble a System Snapshot

Read the smallest authoritative closure needed for the decision:

1. relevant `modules/*/module.json` manifests and their owners;
2. `system-map.md`, the nearest always-readme, and exact rule/workflow owners;
3. repository/runtime evidence and current health relevant to the claim;
4. prior Decision Packets and outcome-verified experience when available.

Bind the snapshot to repository identity, commit, content digests, timestamps,
provenance, conflicts, stale sources, and unknowns. Generated reports are not
normative authority.

## 4. Deliberate

Test the real problem, current failure mode, recurrence, impact, and evidence.
Classify existing owners as exact, partial, adjacent, conflicting, or absent.
Consider all ten allowed outcomes: no action, reframe, reject, defer, reuse,
merge, extension, reversible experiment, new capability, and systemic upgrade.
Every declared result must be reachable only through its documented conditions.

Use deterministic gates for owner uniqueness, required fields, provenance,
freshness, outcome observability, rollback, security/cost, and blocking
unknowns. Use model reasoning only for root-cause interpretation, alternative
generation, trade-offs, and optional opportunity lift.

## 5. Decide

Emit one allowed decision outcome with rationale, confidence, dissenting view,
and reopening conditions. Do not use an aggregate score to override a hard
gate. A user override is recorded rather than rewritten as the Kernel's own
recommendation.

## 6. Activate

Run the read-only gate before implementation:

```bash
devrules intelligence gate --repo <repo> --input <activation-request.json> --json
```

The activation request binds the normalized proposal, Decision Packet, requested
implementation boundary, required specialist owners, and any explicit user
override. The gate verifies:

- packet content digest, deterministic replay and complete proposal identity;
- action digest bound in proposal metadata, current commit identity and exact observed source content;
- non-downgraded activation level;
- hard-gate status;
- specialist receipts bound to that exact packet/action and nonempty evidence;
- implementation-owner presence;
- bound explicit user decision for decisions that require it; a boolean flag is insufficient;
- normative, global, owner-creating, and irreversible level boundaries.

See `docs/intelligence-kernel/README.md` for the exact request fields. The CLI
observes current authority itself; pure API callers must supply fresh observations.
Receipts establish routing eligibility, never execution authority. Referenced
external reviews and user decisions must be verified by their existing owners.
A non-implementation outcome never authorizes implementation. A failed receipt blocks only the affected implementation boundary; diagnosis and evidence repair continue. Existing uncommitted work is not a new permission boundary: use content-bound assessment, an independent task baseline and reviewed ownership. Refresh stale source evidence automatically within existing user authority; ask only for an actual unresolved scope/behavior conflict or protected action.

## 7. Route

Name the existing execution owner, selected workflow, domain experts,
prerequisites, validation commands, rollback, and observation owner. The Kernel
coordinates; it does not implement through an invented parallel authority.

## 8. Implement and validate

The selected owner follows its existing workflow and gates. Bind implementation
and validation evidence to the Decision Packet and Activation Receipt. Delivery
through a shared branch or pull request separately follows
`rules/self-iteration-delivery.md`.

## 9. Coordinate candidate growth

When a recurring signal or the Decision Packet's learning hooks require an
observation cycle, first audit the live asset inventory and record a candidate
signal:

```bash
devrules intelligence growth-inventory --repo . --json
devrules intelligence growth-signal --repo . --input <signal.json> --json
devrules intelligence growth-open --repo . --input <cycle.json> --json
```

Growth commands are dry-run unless `--apply` is explicit. Applied state is
confined to `.devrules/intelligence-kernel/growth/state.json`, written only by
`growth-store.mjs`. A cycle must bind the exact Decision Packet and matching
passing Activation Receipt, known signals, observable outcomes, action owners,
and rollback. One problem has at most one open cycle.

Legacy evolution candidates may be inspected through:

```bash
devrules intelligence growth-import-evolution --repo . --json
```

The adapter reads bounded repository-relative files, emits candidate-only
signals and a Migration Receipt, and never changes source Memory or
Retrospective bytes. Applied import remains blocked until local inventory,
source-hash, idempotence, lock, permission, atomicity, interruption, and rollback
tests pass.

## 10. Observe

After the declared observation window, compare expected outcomes, actual
outcomes, failure thresholds, user correction, regressions, rework, cost, and
unexpected effects. A merged change without observed results remains an open
learning loop. The implemented Phase 5 outcome-observation contract stores
bound actual outcomes; unobserved delivery remains explicitly unverified.

## 11. Learn

Create an Experience Episode only from bound result evidence. Classify it as
observed, outcome-verified, pattern candidate, promotion proposed, promoted,
rejected, or superseded. Promotion requires existing Memory and Retrospective
governance and cannot be performed solely by this workflow. The implemented
outcome-learning lane produces candidates and owner-authored verification; it
does not autonomously promote canonical rules or enable background execution.

## Degradation

When the Kernel runtime is unavailable, continue only safe reversible L0/L1
work under existing owners and record the missing review. Stop before creating
a new owner, performing L2/L3 systemic mutation, changing a normative/global
boundary, or making an irreversible change. Restore Kernel evidence, then
resume from `snapshot-bound`; do not restart completed work without changed
evidence.

## Completion

A feature loop closes only when the decision, Activation Receipt,
implementation owner, focused proof, delivery evidence when applicable,
observed outcome, unresolved unknowns, and learning disposition are all
truthful. An unobserved implemented feature is complete as delivery but not
complete as a learning loop. A cycle may remain open after delivery while outcome evidence is pending.
