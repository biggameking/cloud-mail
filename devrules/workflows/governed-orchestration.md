---
description: Select host-native orchestration first and use ORCH-001 for bounded declarative fanout, DAG, result, budget, resume, isolation, and background semantics.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Governed Orchestration

## Select the capability slice

Use this workflow only when the task benefits from an explicit bounded graph,
not for ordinary one-off delegation. State the task/session/repository identity,
acceptance owner, node dependencies, effects, output schemas, allowed paths,
and run/node budgets. Resolve the exact ORCH-001 capabilities from
`../references/governed-orchestration.md`.

Prefer current host-native support capability by capability. On Codex or
Claude Code, use the documented native fanout/workflow/worktree/background
owner for the supported slice and report any degraded budget, journal, schema,
or invalidation semantics. Do not launch Pi's adapter or create a second
runtime merely to normalize UI.

## Compile before execution

Validate the closed declarative graph, safe output schemas, unique IDs, and DAG.
Reject arbitrary source/Function fields and cycles before any worker starts.
Calculate effective concurrency from the explicit request and device-derived
ceiling. Verify that every node token reservation can fit the total budget.

Resolve capability and exact tool closure before recording `node-started`.
Subagents inherit no ambient extensions, skills, prompts, tools, credentials,
or authority. A missing/degraded capability or mismatched tool list blocks the
node and names the fallback.

A node declared as a clean-room diagnostic under `debug-root-cause.md` has a
narrower contract: explicit fresh context is required and fork/resume is
forbidden; parent transcript, prior hypotheses and interpretations, failed
patches, Debug cases, ambient extensions, credentials, and prior-stage
conclusions are excluded. It receives only the digest-bound fact packet and an
exact read-only tool closure over the frozen baseline. The node cannot mutate
source or tests, accept its own result, or dispatch another clean-room stage.
D2 is a new blind node, not a resumed D1 node, and the primary Agent remains the
sole experiment, integration, and acceptance owner. D2 admission must bind to
the exact D1 receipt and selected-test digests retained by the same runner;
tracked credential and private-key paths remain outside the readable closure.

## Execute and observe

Run ready nodes up to the effective concurrency and retain graph-order results.
Mechanically validate each result against its schema. Use `status` or `wait`
with the stable run ID; use `abort` only for the exact owned run. Timeout,
budget exhaustion, structured-result failure, or unconfirmed abort is terminal
for the attempt, not a successful partial completion.

For `workspace-write`, require a task-owned detached Git worktree and path-
scoped tools. Collect a bounded private patch receipt, remove the exact
worktree, and fail the run if isolation or cleanup cannot be proven. Never
merge or accept the patch automatically.

## Resume or revise

Resume only with the exact current run, graph digest, session, task, and
repository identities. Reuse only current successful nodes. If the graph or
budget changes, require explicit revision from the exact base digest; rerun
changed nodes and every downstream node. Do not guess past a stale receipt.

## Complete

Return the run/graph digests, sink output digests, effective budget and usage,
capability/tool closures, invalidation/reuse facts, cleanup status, limitations,
and acceptance owner. A successful orchestration receipt remains pending owner
verification and is not Goal proof or parent-task completion by itself.

If the request instead needs one to three long-lived themed executor queues,
use `managed-agent-thread-orchestration.md`. If it needs cross-Agent delivery,
Agent Bridge is transport under that resident-lane workflow, not ORCH-001.
