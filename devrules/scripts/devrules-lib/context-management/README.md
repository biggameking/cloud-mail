---
description: Bounded routes for context projection, tool evidence and raw recovery.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Context implementation routes

Enter through [index.mjs](index.mjs) or the exact operation below. The host owns
the original session and native overflow behavior; projection stays reversible.

| Question | Owner | Closest proof |
| --- | --- | --- |
| Tool identity, operation class and observed outcome | [evidence-classification.mjs](evidence-classification.mjs) | `scripts/context-evidence-boundary-selftest.mjs` |
| Diagnostics, anchors, mutation hints and bounded text | [evidence-summary.mjs](evidence-summary.mjs) | `scripts/context-evidence-selftest.mjs` |
| Envelope validation, projection, rollout telemetry and raw recovery | [evidence.mjs](evidence.mjs) | `scripts/context-evidence-plane-selftest.mjs` |
| Context checkpoints and projection | [projection.mjs](projection.mjs), [contract.mjs](contract.mjs) | `scripts/context-management-selftest.mjs` |
| Continuity and memory references | [continuity.mjs](continuity.mjs), [memory-bridge.mjs](memory-bridge.mjs) | `scripts/context-evidence-goal-binding-selftest.mjs` |
| Structured handoff and capacity prediction | [handoff.mjs](handoff.mjs), [capacity.mjs](capacity.mjs) | `scripts/context-handoff-selftest.mjs`, `scripts/context-efficiency-selftest.mjs`; [contract](../../../docs/context-handoff-efficiency.md) |
| Executable safe-boundary rotation and all-Agent coverage | [lifecycle-context-rotation.mjs](../lifecycle-context-rotation.mjs), [lifecycle-phase-handoff-orchestration.mjs](../lifecycle-phase-handoff-orchestration.mjs) | `scripts/context-rotation-selftest.mjs`; generic Goal-state read, same lifecycle registry, live host port required |
| Pi session rotation | [port](../pi-context-rotation-port.mjs), [supervisor](../pi-context-rotation-supervisor.mjs), [CLI](../pi-context-rotation-cli.mjs) | `scripts/pi-context-rotation-runtime-smoke.mjs --run`; retained SDK Goal execution and Goal-absent CLI continuation; default native CLI source remains separate |

The existing `lifecycle-phase-handoff-*` owner consumes structured packets for
accepted cross-phase transfer or safe-boundary `same_phase` recovery. Same-phase
records retain the objective/phase and `acceptance=null`; unavailable creation
keeps unfinished work with its current executor. No native Goal state,
production rotation policy or additional scheduler is owned here.

Classification and summaries are lower-level helpers; they do not import the
projection owner. Module projection includes the directory's `.mjs` tree, and
the Pi parity test keeps the deployed helper list explicit.

Zero-count phrases suppress only their own count, not other failure evidence.
Running output remains incomplete; generic diagnostic codes are not process
exit receipts. Failed reductions retain the original message and increment
failure telemetry. Text heuristics and declared mutation hints do not prove
provider writes, actor authority, release acceptance or measured Agent quality.

## Pi context automation and retained text

Pi context automation admits only complete user turns. One shared range gate
requires every tool call and result to remain paired inside the candidate
range; tool-result, `toolUse`, `length`, error, and aborted tails never become
settled completion evidence. Observation generation measures its exact
serialized source and defers an oversized oldest turn without clipping unseen
evidence. Optional observation or project-memory failures stay visible without
escaping the host event, and native Pi compaction remains the fallback.

For retained Pi text, `context-management/evidence.mjs` builds one redacted
view before summary and contiguous pages; `pi-context-evidence-extension.ts`
exposes page coordinates and rejects stale view digests. This path reads the
existing host session and cannot restore text the host already discarded.
Separately, registered-thread advice reads current thread/bridge state and
returns a bounded suggestion; the original enqueue/dispatch owner makes the
actual choice. Jev desktop and compaction assessments stay optional or
reference-only until their independent live gates pass.
