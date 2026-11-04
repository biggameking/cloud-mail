---
title: Long-Running Agent Runtime Evaluation
description: Project-owned architecture, recovery, refinement, and verification pattern for coding, research, and autonomous Agent runtimes that outlive one UI attachment.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - coding or research agents with persistent sessions
  - background or autonomous AI work that can outlive a terminal or client
  - recursive or multi-agent products with durable child state
  - products that let an Agent refine reusable prompts, memory, skills, or roles
use_when:
  - A product needs to detach, reattach, recover, compact, update, or resume an active Agent run.
  - Multiple processes or runtimes share session, schedule, child, or refinement state.
  - Agent-generated code or instructions cross a host execution boundary.
do_not_use_when:
  - A bounded request-response completion is sufficient.
  - A normal background-job queue already owns execution and no Agent-specific state is durable.
  - The request is only to install a coding-agent product without a project-owned dependency review.
outputs:
  - execution-authority and process topology
  - session identity, event, snapshot, mutation, and recovery contract
  - recursive-agent, schedule, budget, and cleanup policy
  - scoped self-refinement and rollback policy
  - fault, concurrency, compatibility, and resource validation matrix
  - build, adopt, experiment, defer, or reject decision
case_sources:
  - https://github.com/PrimeIntellect-ai/prime-agent/tree/55277ff38677480b3303694dce0e17bcd2020296
  - https://github.com/PrimeIntellect-ai/prime-agent/releases/tag/v0.7.4
  - https://github.com/PrimeIntellect-ai/prime-agent/issues/1380
  - https://github.com/PrimeIntellect-ai/prime-agent/issues/1381
  - https://github.com/PrimeIntellect-ai/prime-agent/issues/1382
  - https://github.com/PrimeIntellect-ai/prime-agent/issues/1384
  - https://github.com/PrimeIntellect-ai/prime-agent/issues/1386
  - https://github.com/huangruiteng/loopx/tree/3b21af3d0997993f7a292bc962fda649e7523fd0
  - https://github.com/huangruiteng/loopx/releases/tag/v0.5.0
  - https://github.com/huangruiteng/loopx/actions/runs/32394772517
  - https://github.com/huangruiteng/loopx/actions/runs/32394772552
related_workflows:
  - devrules/workflows/managed-agent-thread-orchestration.md
  - devrules/workflows/governed-orchestration.md
  - devrules/workflows/external-capability-adoption.md
  - devrules/workflows/code-change.md
last_reviewed: 2026-08-21
---

# Long-Running Agent Runtime Evaluation

This is an architecture and experiment aid, not an instruction to replace the
current Agent host or install a reviewed source. A full coding-agent runtime is
a product dependency with its own execution, credentials, update, persistence,
and security surface. Reuse its independently justified mechanisms without
assuming the whole runtime belongs in devrules or in every AI product.

## Selection Contract

| Surface | Required decision or evidence |
| --- | --- |
| Product outcome | Name the user-visible reason a run must survive a client disconnect, context compaction, process restart, or application update. |
| Lifetime | Define when work starts, becomes addressable, may detach, becomes idle, finishes, fails, pauses, expires, and is deleted. |
| Execution authority | Identify the component that owns provider calls, tools, side effects, credentials, transcript writes, schedules, children, and completion. A UI cache is never authority. |
| Trust boundary | State whether model-generated code runs with user, container, VM, mobile-app, or remote-sandbox permissions. Process separation alone is not a security sandbox. |
| Identity | Define stable session, worker, client, command, child, process, and generation identities plus canonical resource paths and ownership leases. |
| Continuity | Specify the durable baseline, incremental replay window, snapshot format, event cursor, compaction behavior, and recovery after missing or stale history. |
| Mutation semantics | Separate accepted, running, completed, failed, cancelled, and uncertain outcomes. Define idempotency and when an operation must not be replayed. |
| Budgets | Bound turns, tokens, time, retries, queued messages, recursion depth, output, artifacts, schedules, and retained state independently. Hitting a limit is not success. |
| Compatibility | Version the public protocol, persisted schema, runtime artifacts, skills, model/provider adapters, and update handoff separately. |
| Observability | Record semantic progress, current owner, resource use, recovery action, and sanitized failure class without treating logs or summaries as proof of completion. |
| Privacy and deletion | Define what enters prompts, transcripts, snapshots, refinement state, logs, caches, exports, and peer messages; provide inspection, bounded retention, and removal. |
| Dependency fitness | Review exact release/ref, license, install/update provenance, supported platforms, operational footprint, maintenance, rollback, and current counterevidence. |

## Reference Process And Authority Split

One useful topology is:

```text
client/UI -> connection adapter -> supervisor/router -> one worker per root session tree
                                                     -> agent session
                                                     -> model-facing kernel
                                                     -> retained child sessions
                                                     -> durable transcript/artifacts
```

The topology is only useful when ownership stays explicit:

- The client owns presentation, input, and local UI preferences. Its cached
  transcript or status is a projection, not the execution source of truth.
- The supervisor owns discovery, attachments, routing, worker health, protocol
  compatibility, and cross-session delivery. It should not run providers,
  project tools, compaction, or model code.
- One worker owns one root session tree, its queue, scheduler, kernel, child
  sessions, and transcript mutations. A canonical session lease prevents two
  workers from writing the same durable session.
- The host session owns provider credentials, policy, usage accounting,
  persistence, cancellation, and side effects. A Python/JavaScript/Wasm REPL or
  other model-facing runtime requests those operations through a typed bridge;
  it does not become a second authority.
- Workers, kernels, and subprocess groups may isolate lifecycle failures while
  still sharing the same operating-system authority. Use a real external
  sandbox when code, instructions, dependencies, or repositories are untrusted.

Do not add this topology when an existing job system or Agent host already owns
the required semantics. Map the missing outcome into that owner first.

## Durable Continuity Protocol

### Identity, leases, and fencing

- Bind a persisted session to one canonical path or opaque resource ID.
- Acquire the new lease before releasing the old lease during replacement.
- Include a random ownership token or generation, not only a PID; PID liveness
  cannot prove identity after process reuse.
- Fence an adopted worker to the current supervisor generation so an obsolete
  supervisor cannot continue issuing commands.
- Keep client identity stable across reconnects, but rotate or revoke
  authentication material when ownership changes.

### Events, replay, and snapshots

- Sequence live events inside a generation and use a cursor such as
  `{generation, sequence}`. A bare sequence is not comparable across
  generations.
- Treat a coherent durable snapshot as the recovery baseline. Incremental
  replay is an optimization and may be complete, partial, or unavailable.
- Apply the snapshot before later events; reject duplicates and retired
  generations. Recompute from authority if the runtime changes while a
  snapshot is being built.
- Stream large snapshots in bounded chunks and cap supervisor/client buffers.
  Backpressure from one attachment must not stop other clients or workers.

### Mutation idempotency and uncertainty

- Give each mutation a stable `clientId + commandId` or equivalent key.
- Durably record receipt before dispatch. Persist a completed result so an
  exact retry can return it without repeating the side effect.
- If receipt is durable but the result is missing after failure, report an
  uncertain outcome and reconcile it. Never blindly replay a possibly executed
  mutation.
- Acknowledge consumed results and compact journals only after durable
  readback. Repair truncated tails without discarding concurrent valid appends.

### Decision, validation, settlement, and projection

Keep the pre-effect decision vocabulary separate from post-effect outcomes. A
route such as run, repair, replan, wait, user action, or contract error answers
whether execution is admissible; progress, completion, validation failure,
writeback failure, accounting failure, and uncertain outcome describe what was
actually observed afterward. Do not let free-form model prose collapse those
two contracts.

For an effect-bearing turn, bind one stable operation/effect identity to the
goal or session, current work item, owner/generation, and accepted plan. A useful
ordered chain is:

```text
decision/admission -> host effect -> typed result -> independent postcondition
                   -> durable writeback -> accounting/settlement
                   -> scheduler/projection readback
```

Each phase may consume only a current receipt from the preceding phase. The
independent validator observes the real requested postcondition rather than
trusting the host's success label. Writeback precedes quota/cost settlement so
failed validation cannot become accounted progress, and a UI/status update is a
read model rather than a second commit authority.

An ordered journal prefix makes interrupted work resumable, but does not create
exactly-once semantics. If a callback performs an effect and the process dies
before the journal checkpoint, retry may duplicate it. Close that window with a
durable intent/outbox, provider-supported idempotency, effect-owned readback and
reconciliation, or an explicit uncertain state. Tests that interrupt before the
effect or manually make the callback idempotent do not prove the general window
closed.

### Schedules and recurring work

- Persist schedules per authoritative session rather than in a UI process.
- Claim and advance a due tick before delivery when replaying an uncertain
  prompt would be harmful. Make the at-most-once tradeoff explicit.
- Coalesce missed ticks instead of building an unbounded backlog, and keep
  user-owned schedules distinct from Agent-created internal reminders.
- A heartbeat or timer may re-enter work; it cannot declare completion or
  silently expand the objective.

### Restart and update

- Prepare non-destructive checkpoints for every active worker first.
- Validate and atomically persist the complete aggregate manifest before any
  worker is stopped. Release prepared workers unchanged if preparation fails.
- Drain or classify in-flight mutations, preserve session identity, terminate
  tracked descendant process groups, and surface interrupted work visibly.
- Restore queues, schedules, children, kernel/runtime state, and continuation
  policy by explicit versioned contract. Do not replay uncertain side effects.

Prefer explicit lifecycle events and simple bounded patience over heuristics
that guess hidden cold/warm or ownership state. If process exit is observed
separately, a startup timeout only needs to bound the alive-but-wedged case.

## Recursive And Peer Agent Contract

Separate task admission from task completion:

1. A spawn request validates recursion depth, budget, model/provider access,
   task scope, name/identity, and inherited capability policy.
2. Admission returns a stable child handle immediately. It does not return or
   imply the child's final answer.
3. The child runs with its own context and artifacts. Results return through an
   explicit structured message or owned file/artifact, not implicit context
   leakage.
4. The parent-scoped registry persists status, usage attribution, addressable
   identity, cleanup state, and tombstones across compaction or restart.
5. Cancellation, deletion, parent teardown, startup failure, and late
   completion are linearized so a deleted child cannot resurrect or emit a
   duplicate terminal notice.

Bound pending messages, rate, result size, recursion depth, total descendants,
time, and token/cost attribution. Distinguish steering active work from queuing
a follow-up. A parent summary is not acceptance evidence for a child's changes.

## Scoped Self-Refinement Contract

Self-improvement is safest as a reviewed supplemental-state system, not an
Agent rewriting its immutable base policy or executable runtime:

- Keep the base system policy and authority rules immutable. Store prompt
  addenda, memories, reusable skill descriptions, and delegation roles as
  separate typed entries.
- Default refinements to the current session or project. Cross-session/global
  promotion requires an explicit scope decision and generalized evidence.
- Propose the smallest create/update/delete set from bounded trajectory
  evidence. An empty proposal is valid; recurrence or a direct user correction
  is stronger than a one-off model hypothesis.
- Separate planning from application. Capture the baseline, reread authority
  after the model call, reject same-entry conflicts, and serialize or lock the
  actual write. Use atomic durable replacement where supported.
- Record before/after state, rationale, expected outcome, source scope, version,
  and rollback identity. Re-evaluate later behavior instead of assuming the
  edit helped because it was applied.
- A descriptive skill entry is not an installed executable package. Packaging,
  dependencies, permissions, tests, and publication keep their own review.

Visibility and admission must stay coherent. A store that can grow beyond what
the Agent, user, refiner, search surface, or cleanup path can inspect silently
creates duplicates and destructive blind updates. Use one canonical bound or a
proved relevance/indexing policy across creation, listing, rendering,
refinement, and retention. When two runtimes enforce the contract, transport
one resolved setting from one authority; do not give each runtime a fallback
that merely happens to match. Add a test that severs the transport and expects
the non-authoritative runtime to fail closed.

## Verification Matrix

| Layer | Minimum representative evidence |
| --- | --- |
| State model | Accepted/running/completed/failed/cancelled/uncertain transitions; invalid and stale transitions fail closed. |
| Concurrent admission | Duplicate session opens, child spawns, messages, schedules, snapshots, refinement drains, and deletes converge or return an explicit conflict. |
| Durable writers | Concurrent append/update, truncated tail, interrupted rename/fsync, full disk, read-only path, stale owner, and corrupt or version-skewed state. |
| Process failure | Kill client, supervisor, catalog, worker, kernel, and detached subprocess at controlled boundaries; prove ownership, cleanup, recovery marker, and no unrelated-session impact. |
| Reconnect | Complete, partial, and unavailable replay; generation change; duplicate event; snapshot replacement; disconnect during chunking; slow attachment backpressure. |
| Update | Prepare failure, one worker failure, manifest corruption, stop failure, old/new protocol combinations, recovery after commit, and rollback to the pinned runtime. |
| Recursive agents | Admission failure, post-admission startup failure, late reply, parent interrupt, parent teardown, child deletion race, nested depth, usage reconciliation, and artifact cleanup. |
| Refinement | No-op, local/global scope, rollback, concurrent same-entry and disjoint-entry writes, stale plan, hidden/over-limit entries, transport-severance, and prompt rebuild. |
| Compaction | Context threshold, interrupted tool pair, branch switch, child/goal/schedule continuity, corrupt summary, bounded progress, and full-history recovery. |
| Autonomous policy | Quality gate pass/fail, unchanged workspace, token/time/turn exhaustion, pause/resume, cancellation, provider limit, and no false completion. |
| Security and privacy | Untrusted project/skill/extension, credential boundary, external sandbox, path/URL validation, secret-safe logs, private state permissions, export/share, and deletion. |
| Resource envelope | Cold/warm startup, large transcript, many workers/children, slow client, queue pressure, memory/file growth, CPU, network, and orderly shutdown. |

Use unit tests for local contracts, integration tests for runtime boundaries, and
real process/fault tests for lifecycle claims. A mocked happy path cannot prove
crash recovery, ownership fencing, subprocess cleanup, or cross-version
compatibility.

## Reviewed Candidate Library

### `prime-agent-runtime-reference`

| Field | Reviewed value |
| --- | --- |
| Status | `reference-candidate`; useful mechanisms, not a default devrules or project dependency |
| Reviewed at | 2026-08-20 |
| Best-fit hypothesis | A reference for teams building a local coding/research Agent whose sessions, recursive children, schedules, and control environment must survive UI detach and process restart |
| Poor-fit boundary | A small AI feature, a secure sandbox requirement, a stable embeddable library requirement, or a project that already receives these capabilities from its Agent host/job platform |
| Inspected revision | `55277ff38677480b3303694dce0e17bcd2020296` |
| Stable release at review | `v0.7.4` at `af0b8e00b9f704e834787fd321065ca78281f2aa`, published 2026-08-19 |
| Declared license | MIT |
| Runtime footprint | Node.js 22.8+, TypeScript host, Python/IPython runtime, ZeroMQ/Jupyter transport, provider SDKs, daemon workers, local session/artifact storage, and versioned release tarballs |
| Current external verification | The inspected revision's GitHub CI, build/check, package tests, process smoke, and kernel jobs reported success; a separate nightly process-stress workflow exists |
| Fresh local execution in this review | `not-run`; no dependency was installed and no upstream command or provider call was executed |
| Adoption state | Study-only; no project dependency or external-capability adoption record created |

Mechanisms worth retaining:

- [Architecture ownership](https://github.com/PrimeIntellect-ai/prime-agent/blob/55277ff38677480b3303694dce0e17bcd2020296/packages/coding-agent/docs/architecture.md)
  separates client presentation, supervisor routing, per-root workers,
  authoritative TypeScript sessions, a model-facing IPython kernel, and durable
  artifacts.
- [RLM runtime](https://github.com/PrimeIntellect-ai/prime-agent/blob/55277ff38677480b3303694dce0e17bcd2020296/packages/coding-agent/docs/rlm-runtime.md)
  keeps provider execution, credentials, lifecycle, persistence, and usage in
  the host while Python exposes typed requests and returns child admission
  handles independently from results.
- [Daemon continuity](https://github.com/PrimeIntellect-ai/prime-agent/blob/55277ff38677480b3303694dce0e17bcd2020296/packages/coding-agent/docs/daemon.md)
  combines canonical session leases, generation-aware event cursors, coherent
  snapshots, attachment-local backpressure, mutation journals, uncertain-result
  refusal, tracked subprocess recovery, and two-phase update checkpoints.
- [Continual harness refinement](https://github.com/PrimeIntellect-ai/prime-agent/blob/55277ff38677480b3303694dce0e17bcd2020296/packages/coding-agent/src/core/refinement/refinement.ts)
  keeps the base prompt immutable, defaults edits to session scope, records
  before/after state for rollback, and separates long-running model planning
  from conflict-checked application.
- [Process-level and kernel tests](https://github.com/PrimeIntellect-ai/prime-agent/tree/55277ff38677480b3303694dce0e17bcd2020296/packages/coding-agent/test)
  explicitly exercise supervisor/worker adoption, killed processes, snapshots,
  recursive child races, serialized refinement, kernel state, and protocol
  boundaries. The [inspected CI run](https://github.com/PrimeIntellect-ai/prime-agent/actions/runs/32381544587)
  passed at the reviewed revision.
- The reviewed head change simplified cold/warm kernel startup heuristics after
  repeated race findings. Its portable lesson is to observe explicit failure
  events and use a simple bounded wait when guessing hidden state adds more
  failure modes than value.

Reasons not to adopt the whole runtime into devrules:

- Prime Agent is a complete competing coding-agent product and began as a hard
  fork of another Agent monorepo. Public installation is a rewritten release
  artifact while source workspace package names remain compatibility details;
  this is not a small neutral library boundary.
- Its own [trust warning](https://github.com/PrimeIntellect-ai/prime-agent/blob/55277ff38677480b3303694dce0e17bcd2020296/README.md)
  says model-generated Python and project commands run with the user's
  permissions. Worker/kernel processes provide lifecycle isolation, not a
  security sandbox.
- The repository was created in May 2026 and was releasing quickly at review
  time. Stable `v0.7.4` already lagged the inspected main revision, so any trial
  must pin one release and re-review current behavior and migration paths.
- Maintainer work items still identify incomplete
  [crash/concurrent-writer safety](https://github.com/PrimeIntellect-ai/prime-agent/issues/1380),
  [daemon identity fencing](https://github.com/PrimeIntellect-ai/prime-agent/issues/1381),
  [queued/interrupted lifecycle recovery](https://github.com/PrimeIntellect-ai/prime-agent/issues/1382),
  and [bounded transcript/compaction/autonomous recovery](https://github.com/PrimeIntellect-ai/prime-agent/issues/1384).
  These directly contest a blanket production-durability claim even though
  many narrower mechanisms are implemented and tested.
- A measured [continual-harness visibility issue](https://github.com/PrimeIntellect-ai/prime-agent/issues/1386)
  found different render/refiner/runtime limits and unbounded entry creation.
  The broader lesson is the cross-runtime visibility/admission contract above;
  the reviewed implementation itself should not be copied as-is.
- The stable installer documented at the reviewed revision targets macOS and
  Linux. Platform, provider, credential, update, daemon, and package behavior
  still require project-specific acceptance.

The retained disposition is therefore split: absorb the architecture and
verification patterns into this domain template and the repository-intake
evidence model; do not add Prime Agent as a devrules dependency, do not create a
second Goal/orchestration/memory authority, and do not infer that upstream CI
closes the project's own security, compatibility, or recovery gates.

### `loopx-control-plane-reference`

| Field | Reviewed value |
| --- | --- |
| Status | `reference-candidate`; useful control-plane mechanisms, not a default devrules or project dependency |
| Reviewed at | 2026-08-21 |
| Best-fit hypothesis | A reference for a provider-neutral, local-first Agent control plane that must preserve Goals, Tasks, gates, evidence, quota, host continuation, and operator projections across bounded turns |
| Poor-fit boundary | A small AI feature, a project already governed by its host/job system, strong shared/HA coordination, or any path requiring proven exactly-once cross-system effects |
| Inspected revision | `3b21af3d0997993f7a292bc962fda649e7523fd0` on the platform-declared `main` branch |
| Stable release at review | `v0.5.0` at `db5d9e9f7afec3914c75c2d1d0207df42a8d4095`, published 2026-08-19 UTC |
| License boundary | Apache-2.0 beginning with `v0.4.8`; releases through `v0.4.7` remain MIT; `v0.5.0` and the inspected revision declare Apache-2.0 with retained historical notice |
| Runtime footprint | Python 3.11 stdlib core, local Markdown/JSON/JSONL state and locks, host adapters, browser/PWA dashboard, optional source-built Tauri shell, packaged Skills, and broad Python/example smoke suites |
| Current external verification | The exact `v0.5.0` release passed Python/Windows tests, all five public-smoke shards, artifact publication, attestation, and PyPI publication; at the later inspected `main` revision Python/Windows tests passed but the full-public workflow failed two shards on an Actions-version consistency smoke |
| Fresh local execution in this review | `not-run`; no upstream dependency, script, test, build, installer, host, or provider was executed |
| Adoption state | Study-only; no project dependency or external-capability adoption record created |

Mechanisms worth retaining:

- [Architecture ownership](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/docs/architecture.md)
  keeps registry/Goal state, run history, status/attention projection, and quota
  distinct; the dashboard and Kanban surfaces read projections rather than
  becoming state authority.
- [Turn execution](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/loopx/control_plane/turn_driver/executor.py)
  separates pre-host routes from post-host result kinds and orders typed result,
  independent task validation, durable writeback, quota spend, and scheduler
  acknowledgement under one Turn identity.
- [Shared settlement semantics](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/loopx/control_plane/settlement_driver.py)
  require an ordered receipt prefix, reject mismatched effect identities, and
  resume from committed writeback/spend receipts without re-running earlier
  phases.
- [Peer coordination](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/docs/architecture.md)
  treats registered Agents as peers and makes any coordinator task-scoped; Todo
  claims and leases route bounded work without creating a permanent Agent rank.
- [Release qualification](https://github.com/huangruiteng/loopx/releases/tag/v0.5.0)
  binds package, tag, commit, source tree, checksums, attestations, PyPI, stable
  branch, rollback instructions, and claim exclusions. The historical
  [license boundary](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/docs/project/licensing.md)
  is explicit instead of projecting the current license onto old releases.

Reasons not to adopt the whole control plane into devrules:

- LoopX is a complete competing Goal, scheduler, state, host, Skill, dashboard,
  and capability system. Installing or copying it would create duplicate
  authorities beside the existing devrules Goal Kernel, governed orchestration,
  capability modules, evidence gates, and host adapters.
- The project was created on 2026-05-31 and changed extremely quickly. The
  inspected `main` was already 42 commits beyond the one-day-old stable release;
  a project trial must pin a release rather than follow the default branch.
- The [inspected main run](https://github.com/huangruiteng/loopx/actions/runs/32394772552)
  failed its full-public gate while the narrower
  [Python run](https://github.com/huangruiteng/loopx/actions/runs/32394772517)
  passed. The active main-branch rules require a pull request and one approval
  but no status checks, so mergeability is not release qualification.
- The Turn journal checkpoints only after each callback reports a committed
  payload.
  A process exit after the callback's effect but before that checkpoint still
  depends on callback/provider idempotency or reconciliation. The fault tests
  strongly cover ordered prefixes and retry behavior, but do not turn this
  adapter contract into a universal exactly-once guarantee.
- [Local write correctness](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/loopx/control_plane/runtime/local_state_write_correctness.py)
  explicitly remains preview/shadow logic. Current Markdown writers use local
  locks but do not generally enforce the projected revision as CAS; JSONL
  multi-event append is not transactional, and the backup command has no
  matching restore command.
- The repository is test-rich, but evidence strength varies: many tests execute
  behavior and cross-process locks, while others assert source text or packet
  shape. The main Python gate's coverage floor is 19.6% and mypy targets a
  selected kernel subset, so test count alone cannot support a blanket runtime
  maturity claim.
- The project's own
  [shared-authority RFC](https://github.com/huangruiteng/loopx/blob/3b21af3d0997993f7a292bc962fda649e7523fd0/docs/architecture/rfcs/shared-goal-authority-state-provider-v0.md)
  classifies online authority, stale fencing, shared accounting, retention, and
  Production qualification as staged work. Local-first correctness should not
  be generalized into distributed-control-plane readiness.

The retained disposition is therefore deliberately narrow: use LoopX as a
domain reference for typed turn settlement, projection authority, peer task
coordination, and release evidence; strengthen the intake evidence model for
test modality/oracle quality and versioned license transitions; do not add a
dependency, copy its state model, or modify the devrules core Goal engine from
this source alone.

## Project Handoff

If a project wants to trial LoopX, Prime Agent, or another full Agent runtime:

1. Decide whether the need is a product runtime, a development tool, or only a
   missing mechanism in the current host. Prefer the existing owner when it can
   satisfy the outcome.
2. Pin one stable release and verify installer/artifact checksums, license,
   platform support, credentials, network egress, storage, update, and removal.
3. Use an isolated disposable project and config root. Do not expose Production
   credentials or untrusted code without an external sandbox.
4. Select the relevant rows of the verification matrix and run them on the
   actual target platform, provider, repository shape, and failure model.
5. If the project adopts the dependency, create the project-owned
   external-capability adoption record. This shared review is not that record.
6. Keep rollback, export, and uninstall evidence, then re-review upstream before
   each material upgrade because the candidate was changing rapidly.
