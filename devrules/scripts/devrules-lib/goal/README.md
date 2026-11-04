---
description: Structural index for the durable Goal runtime, acceptance, continuation, and autonomous recovery kernel.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Goal Runtime

This directory owns the durable Goal event contract and deterministic runtime state.

- `contract.mjs` defines the state contract; `state-machine.mjs` applies events and preserves its public creator exports from `event-creators.mjs`. Both use `state-machine-support.mjs` for canonical shared checks. `replay.mjs` folds persisted events through the autonomy facade.
- `execution-transfer.mjs` preserves Goal state while replacing its executor; source/DSH proof: `../../goal-execution-transfer-selftest.mjs`. Live Pi binding: `../../../docs/context-handoff-efficiency.md`.
- Proof creation requires a real boolean success value. `../../goal-proof-boundary-selftest.mjs` checks invalid inputs and valid true/false behavior in both the source and generated DSH bundle; historical canonical event replay remains unchanged.
- `constraint-admission.mjs` separates required outcomes from advisory conditions; unavailable evidence never removes required user or safety outcomes. Agent-inferred conditions have no blocking authority by default.
- `blocker-decision.mjs` converts a structured obstacle into repair, delegation, evidence adaptation, criterion deferral, authorized execution, scoped waiting, authority request, rejection, or evidence-backed terminal blocking.
- New blocker decisions use version 3, as declared by `GOAL_BLOCKER_DECISION_SCHEMA_VERSION` in `blocker-decision.mjs`: an authority label requires an explicit retained boundary, and a presence label requires evidence of an actual current human-only dependency. Internal QA remains Agent-owned; exact authority is reused, while permission never supplies credential entry. Versions 1 and 2 remain available for deterministic historical replay.
- `autonomy-events.mjs` is the public event facade. It preserves legacy event replay while ensuring new Goal creation, checkpoints, and terminal status use the admission and blocker decisions above.
- `orchestrator-autonomy.mjs` binds current scoped authority and keeps unstructured obstacles out of the write-capable Executor lane.
- `../../goal-orchestrator-boundary-selftest.mjs` verifies that evaluator receipts and verdicts stay inside the manager-selected claims and rejects duplicate verdicts before events are written. It exercises both the source and generated DSH owner; unselected required claims remain unproven.
- `evidence-gate.mjs` and `strict-claims.mjs` prove only the admitted acceptance contract; `orchestrator.mjs` coordinates independent roles without becoming acceptance authority.
- `progress-guard.mjs` persists a causal no-progress window. Deliberate human presence pauses immediately. Otherwise the third unchanged turn selects diagnosis and adaptation while the Goal stays active for independent executable work. Wording, timestamps, retry counters, tool activity and checkpoints are diagnostic only; a materially changed attempt key, authoritative state digest or current evidence may open a bounded fresh window.

`product-delta.mjs` classifies changed paths as product, test or paperwork and
digests the product files of a Git work tree. When that digest is observable,
`progress-guard.mjs` resets the window only on a product change; new evidence
ids, receipts and other paperwork commits do not reset it. The Codex Stop hook
uses the identical `hooks/goal-product-delta.mjs` copy.

Callers import through `index.mjs`. They must not import the base state-machine mutation functions to bypass the autonomy facade. New Goal criteria should carry source, applicability, verification, actor-kind, authority-class, and protected-outcome metadata when they are not verbatim current user requirements.

## Host projections

`hooks/pi-goal-controller.mjs` counts completed work cycles and reconciles shell
changes before scheduling another Pi continuation; intermediate tool turns do not
consume the stall budget. The Pi checkpoint surface passes the shared structured
obstacle contract to the current decision kernel: a diagnosed human-only
dependency pauses immediately, while a bare `user-presence` label cannot
substitute for its evidence. Goal autonomy, boundary, replay, generative,
circuit-breaker and orchestrator selftests verify these decisions; they do not
grant external authority.

Goal autonomy is also projected to the existing Pi module closure and the
generated DeepSeek Harness bundle. `scripts/dsh-build.mjs` owns generation;
Pi parity and DSH integration tests verify the complete source-bound closure.
The generated `package/lib/safe-files.mjs` shares source lock ownership and
recovery behavior; regenerate it with that builder after changing the source
owner, and use the DSH integration check to reject projection drift.

Codex retains its host-native Goal lifecycle rather than receiving another Goal
state machine. An explicit `/goal <objective>` or official/native Codex Goal
request routes to `long-horizon-goal-continuity`; the Codex prompt hook
initializes an exact-session workflow record, SessionStart reloads it, path
routing extends it, and the independent Stop hook checks only registered
machine-observable obligations. The native Goal supplies persistence and
scheduling, while the devrules workflow supplies the closed phase contract,
scope/mutation ledger, specialist routing, and evidence overlay. Capability
registration claims only native persistence until continuation and strict
completion interception have independent host evidence. The same boundary keeps
native human-presence suspension and native adaptation-trigger delivery degraded:
repository proof for the shared runtime, Pi and the generated DeepSeek Harness
is not represented as native Codex enforcement.
