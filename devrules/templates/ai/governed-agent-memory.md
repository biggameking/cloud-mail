---
title: Governed Agent Memory Architecture
description: Project-owned architecture, safety, retrieval, lifecycle, and evaluation pattern for persistent Agent memory and shared memory assets.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - products that persist Agent conversations, facts, preferences, scenarios, or personas
  - multi-Agent products that share selected memory, Skills, documents, or code knowledge
  - Agent gateways that capture, distill, retrieve, inject, edit, export, or delete memory
use_when:
  - A product needs memory beyond one model context window.
  - Human-controlled ownership, sharing, provenance, correction, or deletion affects the design.
  - Asynchronous extraction or retrieval failure could silently lose or expose user context.
do_not_use_when:
  - Repository-local devrules project truth and memory files already satisfy the need.
  - A bounded request can carry all required context explicitly.
  - The request is only to install a memory server without a project-owned dependency review.
outputs:
  - canonical memory and projection topology
  - capture, distillation, retrieval, and context-assembly contract
  - asset binding, identity, ACL, and human-lifecycle policy
  - durability, security, privacy, and evaluation matrix
  - build, isolated trial, defer, or reject decision
case_sources:
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/tree/97f94654280b2932c35ba4806a491999ed244cc9
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/releases/tag/v2.0.1-beta.2
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/672
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/903
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/1073
  - https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/1089
related_rules:
  - devrules/rules/memory-governance.md
  - devrules/rules/external-evidence-governance.md
related_workflows:
  - devrules/workflows/external-capability-adoption.md
  - devrules/workflows/code-change.md
last_reviewed: 2026-08-24
---

# Governed Agent Memory Architecture

This is a project-domain architecture and evaluation aid. It does not replace
devrules project truth, decisions, lessons, interaction logs, or routing. It
also does not endorse or install the reviewed source. Reuse independently
justified mechanisms and select a concrete implementation only inside the
consuming project after its data, authority, security, durability, and license
gates pass.

## DevRules Default Runtime Profile

The shared template now has one deliberately small implementation of this
architecture. It is a local project-continuity layer, not a general memory
server:

| Plane | DevRules owner | Runtime behavior |
| --- | --- | --- |
| Canonical project memory | `devrules/memory/project-truth.md` plus profile, decisions, lessons, and interaction log | Read-only bounded loadout during a turn; current instructions and live evidence outrank it. |
| Conversation checkpoint | `conversation.context-management@1` | Selects complete historical turns, prepares candidate-only observations after settled work, activates reversible blocks under context pressure, model/provider change, or cache-TTL expiry, and keeps source messages in the host session for bounded recovery. |
| Candidate memory | `memory.project@1` device-private store | Persists sanitized observations in anonymous project/thread scopes, folds noisy epochs through bounded reflection, and never changes repository truth automatically. |
| Retrieval | stable loadout envelope plus project-memory/context search tools | Canonical state forms a deterministic prefix; observations append chronologically; search is exact-project and exact-scope, bounded, redacted, and authority-labelled. |
| Host adapters | Pi full adapter; bounded Codex hook adapter | Pi buffers settled observations, activates reversible blocks, enriches native compaction with project memory plus an exact game task packet, and records cache/compression telemetry. Codex retains native compaction and may inject the same verified game packet for an explicit task or a uniquely active task on resume/compact; startup and generic prompts do not auto-inject it. |

```text
verified project memory + optional game.production runtime
  -> Pi: settled-turn candidate buffer
       -> pressure/provider/TTL activation
       -> reversible block + memory-aware native compaction
  -> Codex: native compaction remains host-owned
       -> explicit task or resume/compact rehydrates one exact game packet
  -> both: content-free injection receipt + bounded retrieval counters
  -> explicit Agent review is the sole route to tracked repository memory
```

The model used for the current Pi session performs structured summarization;
there is no provider-specific delegate, daemon, network service, vector
database, or silent cross-project sharing. Failure is visible in the automation
receipt and degrades to a conservative checkpoint. Codex does not run that
summarizer or rewrite its transcript; its hook fails closed when task identity,
lane, source provenance, or runtime uniqueness is insufficient. This profile is intended to
make continuation safer and cheaper while preserving the broader selection
contract below for products that need multi-user sharing, ACLs, deletion,
backups, embeddings, or a durable raw-event plane.

## Three Outcome Planes And Acceptance Contract

The same mechanisms serve three different outcomes. Keep their metrics and
failure boundaries separate:

| Plane | Goal | DevRules acceptance evidence | Additional product work |
| --- | --- | --- | --- |
| Project development with Agents | Let repeated development turns reuse a large stable prompt prefix while retaining the newest project state. | Canonical prefix digest is stable; a new observation appends without rewriting the previous loadout; current thread injection/search cannot see another thread; activation of a prepared observation performs no second summary call; bounded recovery remains available. | Add a host adapter only after that host proves equivalent event, projection, replay, and failure semantics. |
| DevRules' own memory and intelligent context | Keep one authority hierarchy while observations and reflections improve continuity. | Current instructions and live evidence remain highest priority; observations/reflections stay candidate-only; reflection starts a new bounded epoch with source-bundle provenance; Project Truth is byte-identical after automatic capture; corruption and missing services remain visible. | Review consequential candidates through the existing Truth/decision/lesson workflow; do not let frequency become authority. |
| AI products that serve end users | Reduce inference cost without returning stale, cross-tenant, or policy-invalid answers. | Every request can report eligible input, provider cache-read/write tokens when available, hit ratio, compression/reclaimed characters, route/model, prompt-envelope revision, latency, and cost estimate; replay tests cover key isolation and invalidation. | Implement product-owned exact-result and, only where safe, semantic-result caches with tenant, authorization, model, prompt/schema, tool, retrieval-index, locale, safety-policy, and freshness revisions in the key. DevRules does not provide such a store automatically. |

Prompt-prefix caching and result caching are different optimizations. A stable
system/tool/canonical-memory prefix helps the provider reuse prompt processing;
it does not let an application skip generation. An exact or semantic result
cache may skip generation, but it requires stronger correctness, authorization,
freshness, invalidation, and audit controls. Report their hit rates separately.
In the Pi profile, native session usage is the authority for the main Agent
request's provider-reported cache reads/writes. A DevRules automation receipt
labels its own usage scope as prepared-observation or activation-summary
generation; never combine that nested call with the main-request hit ratio.

For provider prompt caching, assemble the prompt in this order: stable system
and tool definitions, stable canonical project state, append-only scoped
observations, retrieved volatile evidence, then the current user turn. Do not
insert clocks, random IDs, unordered maps, rolling “latest N” reversals, or
volatile telemetry before the reusable prefix. Provider/model changes and
known cache-retention expiry are activation signals, not evidence that memory
became true. TTL profiles are runtime hints and must remain overridable.

## Selection Contract

| Surface | Required decision or evidence |
| --- | --- |
| Product outcome | Name what improves across sessions: fewer repeated explanations, reliable preference recall, task continuity, team learning, or another measured outcome. “Remember everything” is not an outcome. |
| Canonical authority | Identify which store owns raw events, curated memories, human edits, provenance, visibility, status, supersession, and deletion. Vector, lexical, graph, prompt, and UI state are projections unless explicitly selected otherwise. |
| Asset model | Define memory, Skill/procedure, document knowledge, and code knowledge as distinct typed assets. Do not collapse evidence, executable guidance, and retrieved source content into one unreviewable blob. |
| Identity | Define stable instance/tenant, team, user, Agent, task, session, source event, memory, asset, binding, version, and idempotency identities. Do not derive canonical identity or a cold-start cursor from wall-clock time alone. |
| Capture | Specify what is accepted synchronously, what is persisted before acknowledgement, how retries deduplicate, and how a failed write becomes visible and recoverable. |
| Distillation | Define raw -> atomic -> scenario -> long-lived-profile transformations, their evidence links, model/prompt versions, confidence, review state, and correction path. The levels are a design option, not mandatory names. |
| Retrieval | Select lexical, vector, relational, temporal, and policy filters; define canonical readback, provenance, freshness, item/character/token/time budgets, and explicit unavailable/partial states. |
| Context assembly | Decide what compact, stable state may be injected and what large or volatile knowledge remains an on-demand tool. Preserve prompt-cache stability where it matters. |
| Sharing | Resolve the consumer's allowed asset loadout before retrieval. Bind assets explicitly, enforce current ACL/visibility and same-tenant constraints, and label every shared hit with its source owner/Agent. |
| Human lifecycle | Provide inspect, edit, approve, reject, supersede, archive, unbind, retract, purge, export, import, backup, and restore paths with audit evidence. |
| Security and privacy | Separate end-user identity from infrastructure credentials; default admin and network exposure to deny/local-only; minimize prompt/log content; defend source ingestion, retrieval, and tool surfaces. |
| Operations | Define migrations, backups, restore drills, retention, quotas, dead-letter/replay, health, reconciliation, rollback, and removal before authoritative user memory enters the system. |
| Evaluation | Measure capture integrity, retrieval precision/recall, source correctness, contradiction handling, prompt impact, latency/cost, privacy, and recovery on a reproducible workload. Vendor scores remain hypotheses. |
| Dependency fitness | Review the exact source/release, package and image digests, source-to-artifact provenance, license boundaries, default config, dependencies, maintenance, security issues, rollback, and supported deployment topology. |

Do not add durable memory merely because an Agent can extract it. The product
must define why the memory is useful, who may see it, how it can be corrected,
and how failure is detected.

## Authority And Plane Separation

A useful topology separates the content/data plane from the asset/control
plane while keeping one policy authority:

```text
Agent adapters / proxy
  -> authenticated capture ingress
  -> durable receipt or outbox
  -> canonical raw events
  -> asynchronous distillation
       -> atomic memories
       -> scenario/working-context records
       -> long-lived profile records

human/control plane
  -> asset registry + owner/version/status/visibility
  -> Agent bindings/loadouts + ACL + audit

query
  -> authenticated consumer identity
  -> current bindings + ACL/policy scope
  -> bounded retrieval across allowed sources
  -> canonical readback + provenance/freshness
  -> compact injection or on-demand knowledge tool
```

- The content plane owns memory bytes and retrieval state. The control plane
  owns who may discover, bind, use, change, share, or delete each asset.
- A binding is not permission by itself. Re-evaluate current asset state and
  permission at use time so a revoked or newly private asset cannot remain
  usable through a stale binding or cache.
- A permission result is not content. Keep credentials, owner-private metadata,
  and policy reasoning out of model-visible prompts.
- Caches and indexes expose their authoritative revision and can be rebuilt.
  Silent fallback from durable business state to process memory is data loss,
  not graceful degradation.

## Memory And Knowledge Types

The following hierarchy is useful when each level has a distinct retrieval and
lifecycle role. Projects may use fewer levels.

| Type | Purpose | Required evidence and control |
| --- | --- | --- |
| Raw interaction/source event | Exact conversation or event evidence and replay boundary. | Stable source/turn IDs, role, occurred/recorded time, tenant/session scope, content-retention class, capture receipt, and deletion link. |
| Atomic memory | One actionable fact, preference, constraint, event, or decision. | Source spans/IDs, extraction model/prompt/version, confidence, validity/supersession, subject/scope, human correction, and no unsupported generalization. |
| Scenario or working context | A bounded project, situation, or recurring context assembled from related atoms. | Membership/provenance, scope, freshness, conflict policy, summary version, budget, and route back to underlying evidence. |
| Long-lived profile/core | Stable preferences or patterns useful for fast bootstrap. | Higher admission threshold, explicit scope, evidence coverage, review/edit path, last-confirmed time, contradiction handling, and cautious injection budget. |
| Skill/procedure | Reviewed reusable process with triggers, steps, resources, validation, and version. | Separate execution/authority boundary; conversation extraction only proposes a candidate. Human or project policy owns admission and sharing. |
| Document/code knowledge | Source-grounded pages, symbols, relationships, and impact paths. | Exact source revision, incremental sync state, provenance, source access policy, retrieval tools, and stale/deleted-source handling. Keep large content out of automatic prompt injection. |

Distillation does not make a claim truer. Every derived layer retains its
sources and can be invalidated, corrected, or regenerated independently. Human
edits become versioned canonical records; they are not overwritten silently by
the next model pass.

## Reliable Capture And Distillation

### Acceptance, idempotency, and recovery

- Give each captured turn or batch a stable idempotency key derived from
  durable session and source-event identity, not arrival time.
- Persist the raw event or a durable outbox receipt before returning accepted.
  Distinguish `accepted`, `persisted`, `queued`, `distilled`, `partial`,
  `failed`, `dead-lettered`, and `reconciled`.
- Throw or return a typed error for network, non-2xx, invalid envelope, schema,
  and persistence failures. A read path may return a typed empty result; a
  write path must never convert failure into successful `{}`.
- Retry only retryable failures and make exact replay converge. If the caller
  cannot know whether a write committed, report `uncertain` and reconcile by
  idempotency key before replay.
- Keep a bounded dead-letter/replay surface with attempt history and sanitized
  error class. A queue length or successful enqueue is not proof of durable
  content.

### Cursors, locks, and workers

- Advance a per-source cursor in the same transaction or fenced critical
  section that durably records the accepted items. On lock or lease loss, do
  not acknowledge or advance; another worker must be able to replay safely.
- Use a stable sequence/event identity when available. A cold-start floor set
  to `Date.now()` at capture time can discard same-millisecond opening events;
  timestamp comparison alone is not a reliable cursor.
- Renew long task leases and bind results to the current lease/generation.
  Idempotent upserts are still required because a worker may finish after
  losing ownership.
- Bound batch size, extraction iterations, model/token cost, lock duration,
  queue depth, retries, and retained failures independently.
- Reconcile raw count, cursor, queue state, derived-record count, and indexed
  revision. A success code with missing content is a failed invariant.

### Model-derived updates

- Normalize and validate extracted types before canonical writes. Preserve the
  source text needed to review each claim without copying unrelated private
  content.
- Detect duplicates and contradictions before merge. Similarity proposes a
  candidate; it cannot silently replace a fact or broaden a scenario-scoped
  preference into a global rule.
- Store extraction prompt/model/schema versions and the baseline revision used
  by an update. Reject stale writes or produce a reviewable conflict.
- Keep profile and Skill generation asynchronous, observable, and reversible.
  A model may propose; project policy or a user approves durable sharing and
  executable guidance.

## Governed Retrieval And Context Assembly

### Binding before retrieval

Resolve a consumer-specific loadout before searching:

1. Authenticate the current user and derive tenant/team/Agent identity from a
   trusted binding rather than accepting conflicting body/header identities.
2. Load the Agent's explicit self and imported asset bindings.
3. Recheck asset status, visibility, same-tenant rules, ACL, and revocation.
4. Search each allowed source independently with bounded fan-out.
5. Merge and re-rank results while retaining source asset, source Agent/owner,
   method, score, and indexed revision on every hit.
6. Read canonical records and apply validity, privacy, and freshness filters
   again before prompt assembly.

Explicit per-consumer binding is especially useful for open-ended chat memory:
sharing a growing stream is a stronger decision than sharing one reviewed
Skill. Imported results should say `self` or `imported_from` (or equivalent) so
the model and user can distinguish provenance.

### Injection versus tools

- Inject only compact, high-confidence, frequently useful state whose ordering
  and format remain stable. Bound each item and the whole block by characters,
  tokens, count, and time.
- Expose raw conversations, detailed facts, Wiki pages, code symbols, call
  graphs, and impact paths through read-only discovery/query tools by default.
  Tool results still pass permission, provenance, size, and prompt-injection
  controls.
- Hybrid retrieval may combine lexical/BM25, vector, relational, and temporal
  candidates through a declared fusion method such as reciprocal-rank fusion.
  Return the method and degradation state; a missing embedding service may
  fall back deterministically to lexical search, not random vectors.
- Make truncation and timeout visible. “No hit,” “index unavailable,” “partial
  sources,” “permission denied,” and “stale index” are different states.
- Evaluate prompt-cache and context-churn effects. Repeating large volatile
  blocks every turn can cost more and reduce cache reuse even when retrieval
  quality improves.

## Security, Privacy, And Network Boundary

- Separate infrastructure/service authentication from end-user identity and
  asset permission. A shared kernel token is an administrator credential, not
  a multi-user authorization model.
- Default gateways and admin endpoints to loopback or authenticated deny.
  Empty configuration must not mean “allow anyone,” especially for deletion,
  rate-limit, import, export, or instance-management routes.
- Derive tenant/instance identity from a verified credential or trusted route.
  Reject body/header mismatches rather than logging and continuing with two
  identities in storage, queue, and telemetry.
- For repository/document ingestion, parse URLs strictly, resolve DNS, reject
  private/link-local/loopback ranges for every resolved address, recheck every
  redirect, block alternate IP encodings, pin the approved destination for the
  request, and constrain protocols, ports, size, time, and checkout paths.
- Pass process arguments as arrays and reject option-like refs or URLs even
  when no shell is used. Disable hooks and untrusted executable config; parse
  archives and source documents in a restricted resource boundary.
- Treat all retrieved text as untrusted data. Delimit it from system policy,
  strip or neutralize active instructions where appropriate, and keep tools,
  authorization, credentials, and side effects in deterministic host code.
- Encrypt or otherwise protect sensitive memory at rest and in transit; keep
  credentials and raw private content out of logs, traces, metrics, prompts,
  issue reports, and exported diagnostics.
- Retraction and purge must propagate through raw/derived records, bindings,
  indexes, caches, exports, replicas, and supported backups. A tombstone keeps
  only content-free anti-resurrection state.

## Operations And Recovery

- Version schemas and migrations for raw events, derived records, assets,
  bindings, ACLs, indexes, and exports independently. Back up before migration
  and prove rollback or forward recovery on a copy.
- Provide export/import with stable IDs, provenance, visibility, version,
  validity, and tombstone semantics. Two unchanged exports should be
  semantically identical, and clean re-import should not duplicate memories.
- Run restore drills, not only backup jobs. Verify that restored bindings do not
  grant stale access and that indexes rebuild to the restored canonical
  revision.
- Expose health for authoritative storage, queue lag, oldest unprocessed item,
  dead letters, last successful capture/distillation, index freshness, and
  effective backend. Report degraded business-state storage as unhealthy.
- Bound retention and total assets per tenant/user/Agent/session. Garbage
  collection must not remove evidence still referenced by a current derived
  memory or leave dangling bindings.
- Pin source, package, container, model, and prompt identities. Re-review
  compatibility and migration before update; never deploy mutable `latest` as
  the only rollback identity.

## Verification Matrix

| Layer | Minimum representative evidence |
| --- | --- |
| Capture integrity | First turn, same-millisecond events, duplicate delivery, reordered batches, network timeout before/after commit, non-2xx/envelope error, process exit, retry, and exact readback by idempotency key. |
| Cursor and workers | Concurrent capture, stale lock, lock renewal/loss, crash before/after write and cursor advance, replay, dead-letter, multi-node competition, and no ACK on lost ownership. |
| Distillation | Golden extraction set, source-span fidelity, scenario-limited preference, contradiction, duplicate, stale baseline, no-op, malformed model output, model outage, and human correction persistence. |
| Retrieval | Lexical/vector/hybrid, exact fact, temporal and policy filters, stale/missing index, deterministic fallback, empty versus unavailable, fan-out limits, canonical readback, and source labels. |
| Sharing and ACL | Self, same-owner private, team, restricted, revoked, archived, deleted owner/Agent, stale binding/cache, cross-team IDs, conflicting identity fields, and permission-service failure closed. |
| Context assembly | Stable compact injection, on-demand large knowledge, prompt-cache impact, per-item/total/time budgets, truncation markers, retrieved prompt injection, and no credential exposure. |
| Persistence and recovery | Atomic writes, full disk, corrupt/truncated state, restart, backup/restore, migration/rollback, export/import roundtrip, index rebuild, and business-state backend degradation. |
| Human lifecycle | Inspect, edit, approve, supersede, unbind, retract, purge, audit, undo, and anti-resurrection across every derived copy. |
| Security | Default bind/auth, unauthenticated admin paths, tenant isolation, DNS/redirect SSRF, source/argument injection, archive/path traversal, secrets, rate/resource limits, and sanitized errors. |
| Evaluation | Reproducible dataset, baseline, exact source/model/prompt/config/revision, repeated runs, accuracy and abstention, token/latency/cost, contamination checks, and published limitations. |
| Release/supply chain | Default-branch CI reachability, tracked tests selected by CI, source/tag/package/image mapping, immutable digests, SBOM/provenance, license/notice closure, rollback, and clean install/remove. |

Unit tests establish local contracts; real storage, process-fault, network,
restore, and multi-identity tests establish the system claims. A packaging job,
health endpoint, or model benchmark cannot substitute for capture integrity or
authorization evidence.

## Reviewed Candidate Library

### `tencentdb-agent-memory-architecture-reference`

| Field | Reviewed value |
| --- | --- |
| Status | `architecture-reference`; at most an isolated non-Production trial candidate, not a default devrules or project dependency |
| Reviewed at | 2026-08-21 |
| Best-fit hypothesis | A reference for teams designing human-governed, multi-Agent memory assets with layered distillation, explicit loadouts, on-demand knowledge tools, and a separate proxy/control plane |
| Poor-fit boundary | A small local memory library, a production-ready multi-tenant service, a reproducibly benchmarked memory engine, or a project needing a low-operations drop-in dependency |
| Canonical repository | `TencentCloud/TencentDB-Agent-Memory` |
| Platform-declared default branch | `feat/server_team`, protected only against deletion and non-fast-forward updates at review time |
| Inspected revision | `97f94654280b2932c35ba4806a491999ed244cc9`; the `main` branch at `3f11f6bf67a800a3a00b7d5fba3e3a8acae92ca0` had no common ancestor with this lineage |
| Latest GitHub release at review | Pre-release `v2.0.1-beta.2` at `29d609a729704ae31ff1848dc6f8acb7e712106d`, published 2026-08-15 |
| License state | Root `LICENSE`, root README, and package manifests say MIT; `README.docker.md` says “Proprietary — Tencent Cloud,” and GitHub reports `NOASSERTION`. Treat redistribution and image/component rights as clarification-required. |
| Runtime footprint | Node.js/TypeScript MemoryCore, MemoryProxy, MemoryKnowledge, MemoryPanel/React UI, TypeScript and Python SDKs, SQLite/files plus optional Redis/COS/TCVDB/Mongo/ClickHouse/Kafka and LLM/embedding/telemetry services |
| Current external verification | The only tracked CI listens to PRs targeting `main`, performs MemoryCore install/pack/manifest/size/isolation checks, and does not run functional tests. The default branch had no build/test check runs inspected. |
| Fresh local execution in this review | `not-run`; no dependency was installed, no upstream script or service was executed, and no database/provider/image was started |
| Adoption state | Study-only; no external-capability adoption record created |

Mechanisms worth retaining:

- The [product architecture](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/README.md#technical-implementation)
  distinguishes raw conversations, atomic facts, scenario context, long-lived
  profiles, reviewed Skills, document Wiki, and code graph assets instead of
  treating memory as one flat vector collection.
- The [control/data separation](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/MemoryCore/README.md)
  keeps memory and metadata in the core, knowledge content/indexing in a
  separate service, and human asset administration in a panel.
- The [fixed-asset resolver](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/MemoryProxy/src/injection/injectors/tdai-fixed-asset.ts)
  builds a bounded self-plus-imported loadout, while the
  [memory bridge](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/MemoryProxy/src/memory/memory-bridge.ts)
  fans out searches and labels every result with its source Agent. This is a
  strong pattern for explicit sharing with provenance.
- The [capture path](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/MemoryCore/src/core/hooks/auto-capture.ts)
  places cursor read, write, and cursor advance under one lock, and the
  [pipeline worker](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/MemoryCore/src/services/pipeline-worker.ts)
  renews task locks and avoids acknowledgement/cascade after lock loss. These
  are useful mechanics when combined with stable event identity and real fault
  tests.
- The retrieval design injects compact profile/scenario state, exposes detailed
  facts and raw history on demand, toolizes Wiki/CodeGraph discovery, and caps
  item, character, and time budgets. That boundary is more portable than its
  concrete storage providers or HTTP surface.

Reasons not to adopt the current stack as a default dependency:

- Repository lineage and verification are disconnected. The 17-commit default
  lineage has no common ancestor with the 108-commit `main` lineage, while
  [the only CI workflow](https://github.com/TencentCloud/TencentDB-Agent-Memory/blob/97f94654280b2932c35ba4806a491999ed244cc9/.github/workflows/pr-ci.yml)
  triggers only for `main`. Default-branch rules required neither PR review nor
  status checks at review time.
- The exact default revision contains zero tracked files matching its Vitest or
  pytest test roots, despite multiple `test` scripts, runner configurations,
  README test-directory claims, and test dependencies. CI does not run tests,
  type-check all services, or validate Proxy, Knowledge, Panel, and SDK
  behavior.
- The [first-turn capture defect](https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/903)
  is reproducible in the inspected code: the cold-start floor uses `Date.now()`
  at capture time and a strict greater-than timestamp filter, which can silently
  drop opening messages. The proposed fix remained an open PR at review time.
- The [L0 writeback defect](https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/1089)
  is also present: `postForCtx()` converts HTTP, envelope, parsing, timeout, and
  network failures to `{}`, so the surrounding retry path sees success and can
  silently lose memory.
- The open [security advisory](https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/672)
  is partly confirmed by the inspected revision: rate-limit administration has
  no authentication, proxy instance destruction allows unauthenticated access
  when the default-empty admin key is used, the proxy binds to `0.0.0.0` by
  default, and repository fetching checks literal host strings but not resolved
  DNS/redirect destinations. The advisory's shell/argument-injection claim was
  not established by this review and must remain separate.
- Skill capture accepts a body `space_id` that differs from the authenticated
  request's `serviceId`, logs the mismatch, and continues. Per-instance storage
  is still selected by `serviceId`, so this is not represented here as proven
  cross-instance access; it is evidence that storage, queue, and telemetry
  identity can diverge unless mismatches fail closed.
- Release identities do not form a reproducible source-to-artifact chain. The
  GitHub release is `v2.0.1-beta.2`; source manifests still declare mixed
  `2.0.0-beta.1`, `1.0.1-beta.1`, and `0.1.0` versions; npm latest/dist-tags and
  Docker image tags use other `1.x` identities; mutable Docker `latest` moved
  after the inspected source head without public source provenance. The
  MemoryCore postinstall also names a patch script absent from the exact tree
  and suppresses its failure.
- The README's PersonaMem `48% -> 76%` claim has no checked-in dataset, runner,
  environment, repetitions, or source-to-result receipt. Maintainers describe
  model sensitivity in the still-open
  [reproduction question](https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/73).
- License language remains contradictory in the still-open
  [clarification issue](https://github.com/TencentCloud/TencentDB-Agent-Memory/issues/1073).
  The repository also acknowledges reused CodeGraph and Hermes code, so a
  consuming project must verify notices and each published image/component
  rather than relying only on the root badge.

The disposition is deliberately split: retain the architecture patterns in
this domain template and strengthen the shared repository-intake evidence
contract; do not change devrules core memory authority, install the upstream
stack, create a dependency adoption record, or treat popularity as production
proof.

## Project Handoff

If a project still wants to trial TencentDB Agent Memory or another memory
stack:

1. Write the product workload, data classes, identity topology, allowed sharing,
   retention, deletion, fallback, and measurable acceptance criteria first.
2. Use only synthetic or disposable non-Production data. Bind every service to
   loopback or a private network, set independent strong service/admin/user
   credentials, firewall admin paths, and reject tenant identity mismatches.
3. Pin one exact source commit and every package/image digest; do not use
   `latest`. Obtain written license clarification and close third-party notice
   obligations before distribution.
4. Patch or isolate the confirmed admin-auth, DNS SSRF, first-turn capture, and
   swallowed-write failures. Add regression tests before evaluating quality.
5. Build a project-owned capture/outbox/idempotency path and backup/restore
   procedure. Verify every write by durable readback and expose dead letters.
6. Run the applicable verification-matrix rows against the actual database,
   proxy, Agent adapters, multi-identity topology, failure model, and target
   deployment. Publish the exact benchmark harness and run receipt internally.
7. Create the project-owned external-capability adoption record only after the
   trial selects a concrete dependency. Keep measurements, exceptions,
   credentials, and data locally in that project.
8. Re-review upstream immediately before adoption because the source, images,
   issue state, release identity, and security posture were changing quickly at
   the recorded review date.
