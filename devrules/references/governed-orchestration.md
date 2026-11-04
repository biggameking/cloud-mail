---
description: Agent-neutral ORCH-001 contract for bounded fanout, dependency graphs, structured results, budgets, journal resume, isolation, and background control.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: local
---

# Governed Orchestration

## Capability identity

`ORCH-001` is a set of separately negotiated capabilities, not a universal
`supportsDynamicWorkflow` switch and not a shared JavaScript VM:

| Capability | Required semantics |
| --- | --- |
| `orchestration.fanout` | bounded concurrent nodes and graph-order results |
| `orchestration.pipeline` | explicit DAG dependencies and changed-node/downstream invalidation |
| `orchestration.structured-result` | mechanical output-schema validation and a synthesis receipt |
| `orchestration.budget` | explicit concurrency, node-count, elapsed-time, and token limits |
| `orchestration.journal` | current checkpoint identity and exact resume/revision rules |
| `orchestration.isolation` | workspace identity and fail-closed isolation for mutation |
| `orchestration.background` | stable run identity, status/wait/abort, and owned cleanup |

Resolve only the slice the task needs. Tool names, commands, models, providers,
and UI are adapter details. A host may be native for one capability and degraded
for another. Agent Bridge remains transport, not evidence of DAG, isolation, or
resume semantics.

## Native-first host mapping

Do not install or invoke the Pi declarative runtime on a host with a better
native owner. The canonical host registry records each capability independently.

The mapping was verified on 2026-08-20 against current official documentation:

- Codex natively supports parallel subagents and host-collected results, plus
  app worktrees and task/background controls. These map to E2 fanout,
  isolation, and background support. Codex does not thereby claim ORCH-001
  schema validation, hard task budgets, or digest-current journal replay.
  See the official [subagent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents)
  and [Git worktree documentation](https://learn.chatgpt.com/docs/environments/git-worktrees).
- Claude Code dynamic workflows natively provide bounded fanout, background
  progress/control, agent output schemas, and explicit isolated-copy/worktree
  patterns. These map to E2 fanout, structured-result, isolation, and
  background support. Its documented size setting is advice, the large-run
  warning is advisory, and same-session resume replays from the first
  unfinished start-order position; those facts do not meet ORCH-001 hard
  token/time budget or digest-current journal semantics. See the official
  [agent overview](https://code.claude.com/docs/en/agents),
  [dynamic workflow reference](https://code.claude.com/docs/en/workflows), and
  [worktree reference](https://code.claude.com/docs/en/worktrees).
- Pi 0.84.2 has an E3 devrules adapter for the complete contract. It is the
  gap-filling implementation, not the portable definition of orchestration.

Documentation-backed E2 is not a permanent guarantee. Re-probe a materially
changed host and downgrade the profile when current behavior no longer matches.

## Declarative graph contract

The shared Kernel lives in `scripts/devrules-lib/orchestration/`. A graph is
JSON data with schema version, stable graph/task IDs, acceptance owner, bounded
input, explicit run budget, and an ordered node list. Node kinds are limited to
registered `agent`, `synthesize`, `verify`, and `checkpoint` handlers. A model
cannot add a handler.

Every non-checkpoint node declares:

- dependency IDs, `read-only` or `workspace-write` effect, and model role;
- bounded prompt and JSON input;
- required capability identities and exact tool names;
- non-root repository-relative allowed paths;
- a safe JSON-schema subset for output;
- node timeout and token reservation.

Unknown fields fail. The public schema has no `source`, `script`, `code`,
`javascript`, `Function`, module-loading, shell, or VM field. Graph input is
validated as finite, acyclic JSON before cloning. Output schemas reject `$ref`,
regex patterns, combinators, executable validators, and unknown keywords.

## Scheduling and result law

Compile the graph before any worker starts. Reject duplicate/missing IDs and
cycles, then retain a deterministic topological order. Ready nodes may overlap
only up to the smaller of the explicit run budget and the device-derived host
ceiling. Results are indexed and synthesized in graph order even when workers
finish out of order.

Before a node starts, resolve every required capability at the requested
evidence level and resolve an exact tool allowlist. A degraded, unknown,
missing, or extra tool/capability blocks before model execution. Subagents do
not inherit hidden extensions, skills, prompts, or ambient tools. Callers such
as Web research or review supply tools through this closure; they are not
runtime globals.

Each model result must be one JSON value that passes the declared schema. A
prompt statement that a result is valid is irrelevant. Successful sink-node
digests enter the synthesis receipt. The receipt remains
`pending-owner-verification`; orchestration never self-accepts or proves the
parent task complete.

## Budget law

There is no copied `16 concurrent / 1000 agents` constant. A graph explicitly
sets `maxConcurrency`, `maxNodes`, `maxDurationMs`, and `maxTokens`; each node
sets `timeoutMs` and `maxTokens`. The adapter records requested, observed, and
effective concurrency. A scheduler reserves each pending node's maximum tokens
before launch, so concurrent work cannot overbook the run budget. Actual usage
is recorded and must fit the node reservation.

Exhaustion or timeout produces `budget-exceeded`, aborts owned active nodes,
leaves unfinished nodes non-successful, and cannot emit an acceptance-eligible
receipt. Raising a budget is a graph revision bound to the exact prior graph
digest, not an implicit retry.

## Journal and resume law

Device-local state stores graph summaries, node semantic/input/output digests,
closures, usage, cleanup, and results. It does not need graph prompts to resume;
the caller resubmits the graph. State uses owner-private `0700` directories and
`0600` atomic files, integrity digests, optimistic concurrency, bounded
retention, safe run IDs, and symlink rejection.

Resume requires the exact current run ID, session/task/repository identity, and
stored graph digest. An unchanged graph reuses only successful nodes whose
semantic and resolved-input digests remain current. A changed graph requires
both the exact base digest and explicit `allowRevision`; changed nodes and every
downstream node are invalidated. Unchanged independent successes may be
revalidated into the new graph lineage. A wrong digest, session, task, or
repository fails closed.

## Isolation and cleanup law

A read-only node may use the exact repository without a worktree and reports
that deliberate degraded isolation. A `workspace-write` node cannot start
unless an adapter creates a task-owned detached Git worktree and returns its
identity/base revision. Pi exposes only path-scoped read/write tools to such a
worker; no Bash or ambient file tools are inherited. Changed paths are checked
against the node closure and a bounded private patch artifact is collected.

The runtime never merges that patch into the main checkout and never treats it
as accepted. It removes the exact task-owned worktree in the node finalizer.
Creation, path validation, collection, abort settlement, or cleanup failure
fails the run; unknown or foreign worktrees are never removed.

## Pi adapter

Pi exposes one shadow-safe namespaced tool: `devrules_orchestration`, with
`start`, `resume`, `status`, `wait`, `abort`, and `list` actions. No legacy
dynamic-workflow alias is registered. Worker sessions are in-memory and load no
extensions, skills, prompt templates, context files, or built-in tools. Only
the exact node closure is supplied as custom tools.

The adapter's state and worktrees remain device-local. Session switch, fork,
tree replacement, or shutdown aborts owned active runs and invokes cleanup.
Project files contain only an explicitly authored graph or minimal receipt; no
shared observation receives raw prompt, result body, tool output, credential,
or transcript.

## Boundary from resident Agent lanes

`../workflows/managed-agent-thread-orchestration.md` owns long-lived themed
executor lanes, durable FIFO work queues, direction ownership, and human/main
task acceptance. ORCH-001 nodes are bounded operations inside one run. They do
not register resident lanes or reuse that state machine. Agent Bridge transports
messages for resident lanes; it is not a workflow runtime.

## Acceptance evidence

- `node scripts/native-orchestration-mapping-selftest.mjs`
- `node scripts/orchestration-contract-selftest.mjs`
- `node scripts/pi-declarative-orchestration-extension-selftest.mjs`
- `node scripts/pi-declarative-orchestration-runtime-smoke.mjs`
- `node scripts/host-capability-contract-selftest.mjs`

The suite covers parallel fanout, ordered dependencies, schema negatives,
token/time admission, abort, exact resume, stale digest, graph revision,
capability/tool closure, real Git worktree patch/cleanup, private-store
integrity/permissions/symlinks, real Pi subagent overlap, and a clean Pi profile
without the studied dynamic-workflow package.
