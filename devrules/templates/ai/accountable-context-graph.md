---
title: Accountable Context Graph And Decision Provenance
description: Project-owned architecture, data-integrity, temporal, retrieval, erasure, and verification pattern for evidence-bearing context graphs and decision-support knowledge layers.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - AI products that relate evidence, entities, decisions, policies, and outcomes
  - context graphs combining relational traversal and semantic retrieval
  - knowledge systems requiring provenance, point-in-time truth, or causal impact analysis
  - products that project canonical records into graph, vector, search, or export backends
use_when:
  - A decision must be explainable from source evidence and policy context.
  - Users need causal, precedent, dependency, or point-in-time queries.
  - Conflicts, supersession, retraction, purge, and derived-copy cleanup matter.
do_not_use_when:
  - A normal relational model or bounded document store answers the product need.
  - The request is only for chat history, transcript search, or generic Agent memory.
  - A vector index is being mistaken for a canonical evidence store.
outputs:
  - canonical authority and projection topology
  - evidence, decision, causal, provenance, and bitemporal schema
  - conflict, deduplication, retraction, and purge policy
  - hybrid retrieval and typed degraded-state contract
  - semantic roundtrip and real-backend verification matrix
  - build, adopt, experiment, defer, or reject decision
case_sources:
  - https://github.com/semantica-agi/semantica/tree/c5d382ee81edc0727d07907c932970c762ec33bd
  - https://github.com/semantica-agi/semantica/releases/tag/v0.6.6
  - https://github.com/semantica-agi/semantica/issues/1134
  - https://github.com/semantica-agi/semantica/issues/1136
  - https://github.com/semantica-agi/semantica/issues/1137
  - https://github.com/semantica-agi/semantica/issues/1139
  - https://github.com/semantica-agi/semantica/issues/1140
  - https://github.com/semantica-agi/semantica/issues/1144
  - https://github.com/semantica-agi/semantica/issues/1147
  - https://github.com/semantica-agi/semantica/issues/1154
related_workflows:
  - devrules/workflows/external-capability-adoption.md
  - devrules/workflows/code-change.md
related_templates:
  - devrules/templates/sync/import-export.md
last_reviewed: 2026-08-20
---

# Accountable Context Graph And Decision Provenance

This template is for a product-owned data capability. It does not replace
devrules project truth, decisions, receipts, Goal state, or Agent memory. Add a
graph only when relationship, causal, precedent, or point-in-time queries
materially improve a product outcome. Otherwise, the graph creates another
authority to reconcile without earning its complexity.

## Selection Contract

| Surface | Required decision or evidence |
| --- | --- |
| Product question | Name the decision, causal, precedent, dependency, or point-in-time query that simpler storage cannot answer well. |
| Canonical authority | Identify the record that owns evidence, decisions, stable identities, relationships, provenance, confidence, temporal state, and invalidation. |
| Projection boundary | Classify graph stores, vector indexes, caches, visualizations, and exports as rebuildable projections unless the product explicitly selects one as canonical. |
| Identity | Define stable entity, fact, decision, relationship, source, activity, agent, policy, conflict, retraction, and tombstone IDs independently from backend-native IDs and wall-clock export time. |
| Explainability | Define the bounded evidence path returned with a decision or retrieval result: source, location/quote pointer, derivation, policy/version, actor, confidence, time, and causal edge. |
| Temporal meaning | Separate when a fact was valid in the world from when the system learned, superseded, or invalidated it. Normalize comparison time zones. |
| Conflict and merge | Define conflict detection, candidate generation, type/identity compatibility, review/authorization, reversible merge history, and edge remapping. |
| Retrieval | Define lexical, relational, temporal, vector, and policy filters; similarity proposes candidates but cannot declare truth, identity, or permission. |
| Degradation | Return typed unavailable, partial, stale, or corrupt states. Random/synthetic data, silent empty success, or silent metadata/edge loss cannot enter authoritative data. |
| Erasure | Define retraction versus purge and propagation to every relationship, embedding, cache, export, replica, and supported backup. |
| Interoperability | Version schemas and prove semantic roundtrip through the documented reference reader/importer and every claimed production backend. |
| Dependency fitness | Review the exact release/ref, license, default and optional dependencies, storage/network footprint, security posture, maintenance, rollback, and current counterevidence. |

## Authority And Projection Topology

Use one evidence-bearing authority and several disposable views:

```text
sources -> parse/normalize/validate -> canonical evidence and decision records
                                      -> relational/graph projection
                                      -> lexical/vector projection
                                      -> audit/export projection

query -> candidate IDs -> canonical readback -> policy/time filters -> evidence trace
```

- Canonical storage owns identity and meaning. A backend adapter may map to an
  internal node or row ID, but that mapping never replaces the canonical ID.
- The graph projection accelerates relationship traversal. The vector
  projection accelerates candidate discovery. Both must be rebuildable from
  canonical records and must expose their indexed revision or freshness.
- Query results return canonical IDs and read back authoritative fields before
  presentation or automated use. A nearest vector is not a fact or precedent
  until the product's typed filters and evidence policy accept it.
- The graph records why a project action was proposed or taken; it does not
  grant tool, financial, credential, Production, or destructive authority.

## Minimum Record Model

| Record | Minimum semantics |
| --- | --- |
| `Source` | Stable ID, source kind, canonical locator, content/version fingerprint, acquired time, access scope, and retention/privacy class. |
| `EntityOrFact` | Stable ID, type, normalized value/properties, source evidence, confidence, valid time, recorded time, current state, and prior/superseding version. |
| `Decision` | Category, scenario, considered evidence/options, reasoning summary, outcome, confidence, decision maker/authority, policy/model/tool versions when applicable, time, and related entities. |
| `CausalRelation` | Typed endpoints and meaning such as `CAUSED`, `INFLUENCED`, `PRECEDENT_FOR`, `DERIVED_FROM`, `USED`, or a domain-owned equivalent; source and confidence remain explicit. |
| `ActivityAndAgent` | What transformation or decision occurred, which person/system performed it, inputs used, outputs generated, start/end time, and implementation/version identity. |
| `PolicyOrException` | Policy ID/version, applicability, evaluation result, exception authority, expiry/review time, and linked decision. |
| `ConflictOrMerge` | Competing claims, source credibility/evidence, proposed resolution, reviewer, merge mapping, before/after IDs, and reversible history. |
| `RetractionOrTombstone` | Target ID, action kind, reason, authority, time, replacement ID, derived-copy cleanup status, and no protected content after purge. |

Keep claims at the smallest evidence-bearing granularity practical. A document
may be a source, but a property or fact often needs its own provenance and
temporal state so one correction does not invalidate unrelated content.

## Decision And Evidence Lifecycle

1. Acquire a bounded source and retain its identity, fingerprint, scope, and
   applicable license/privacy constraints.
2. Parse and normalize into staging records. Reject invalid types, unresolved
   relationship endpoints, impossible time ranges, and unsupported lossy
   fields before canonical writes.
3. Detect conflicts before deduplication. Generate merge candidates without
   erasing the evidence needed to decide them.
4. Admit canonical facts and relationships with provenance, confidence, valid
   time, recorded time, and implementation/schema version.
5. Capture a proposed decision with its evidence set, alternatives, policy
   evaluation, reasoning, actor, confidence, and intended outcome.
6. Let the existing product authority approve and perform any side effect.
   Record the authorization/receipt reference and observed result separately.
7. Observe outcomes and connect them to the decision with typed causal or
   influence claims whose uncertainty remains visible.
8. Supersede, retract, or purge through explicit transitions; rebuild or clean
   every derived projection and verify no stale result remains addressable.

Decision records should distinguish proposal, authorization, execution, and
outcome. A plausible causal link is not proof that the decision caused the
outcome, and a high similarity score is not an authorization signal.

## Bitemporal And Provenance Contract

- `valid_from` and `valid_until` describe when the fact was true in the modeled
  world. `recorded_at` and `superseded_at` describe when the system knew or
  replaced it. Preserve both timelines through storage, query, and export.
- Normalize temporal comparison to an explicit zone such as UTC while
  retaining source-zone information when it has business meaning.
- Point-in-time queries declare whether they ask "true at" or "known at". A
  single timestamp cannot answer both without ambiguity.
- Record derivation activity and agent/tool/version in addition to a source
  pointer. For extracted text, retain a bounded location or quote fingerprint
  so the supporting evidence can be rechecked without copying whole sources.
- Hashes and previous-checksum chains can detect some corruption or deletion.
  They do not prove authorship, permission, semantic correctness, or cleanup of
  every replica; use signatures or an external audit authority when required.

## Conflict, Deduplication, And Merge

- Fail closed on incompatible types or strong identifiers. A `Person` and an
  `Organization` with complementary missing fields are not merge candidates.
- Treat name similarity, embeddings, aliases, and incomplete fields as
  candidate signals. Require source-aware evidence and a project-selected
  policy or reviewer for ambiguous merges.
- Resolve conflicts before automatic merge. Retain every competing source,
  property-level decision, confidence change, alias, and relationship remap.
- Make merge application atomic and reversible. Idempotent replay of the same
  merge plan must converge; a changed baseline must return a conflict.
- Keep a bounded expert-review queue rather than silently choosing a result
  when evidence is insufficient.

## Retrieval And Degraded States

Hybrid retrieval can combine typed graph traversal, lexical search, vector
similarity, temporal filters, provenance quality, and policy scope. Preserve
these boundaries:

- Candidate generation returns IDs, scores, indexed revision, method/version,
  and degradation state. Canonical readback supplies the content and evidence.
- Precedent search requires a populated, persisted, and reloadable decision
  index plus compatible decision schema. An empty index is not a successful
  answer that "no precedent exists."
- Causal traversal validates endpoint existence and relationship type. Missing
  endpoints or backend ID mismatches fail explicitly rather than dropping an
  edge and returning a partial graph as complete.
- If an embedding model, parser, backend, or optional dependency is
  unavailable, return a typed unavailable/degraded result or use a declared
  deterministic lower-fidelity method. Never substitute random vectors,
  randomly assigned context, fabricated records, or silent empty collections.
- Bound fan-out, path depth, result size, model/token use, memory, storage,
  export size, and retained history independently. Truncation is visible.

## Retraction And Purge

Retraction and purge solve different problems:

- Retraction closes current validity and preserves the historical record,
  reason, actor, time, causal consequences, and replacement. Queries exclude it
  by default but point-in-time and audit views may include it.
- Purge removes protected content under the product's privacy/retention
  authority. A content-free tombstone may retain only the identity and cleanup
  marker needed to prevent re-ingestion or resurrection.
- Both operations cascade deliberately through relationships and every graph,
  vector, lexical, cache, export, replica, and supported-backup copy. A graph
  node deletion alone does not satisfy a full product erasure claim.
- Cleanup records can prove targeted attempts and readback; they must not copy
  the deleted content into logs or tombstones.

## Verification Matrix

| Layer | Minimum representative evidence |
| --- | --- |
| Identity | Restart, repeated ingest/export, changed processing order, and alternate backend preserve canonical IDs; unchanged data does not receive wall-clock identities. |
| Referential integrity | Every relationship endpoint resolves before commit; delete, merge, retraction, and backend-ID mapping preserve or explicitly reject edges. |
| Provenance | Source, property/fact evidence, derivation activity, agent/tool/version, confidence, and prior/superseding links survive persist/reload and export/reference-read. |
| Bitemporal state | `valid` and `recorded` timelines produce distinct correct point-in-time results across zone normalization, supersession, retraction, and reload. |
| Conflict and merge | Cross-type false positives, conflicting identifiers, empty fields, aliases, repeated merge, stale baseline, rollback, and edge remap. |
| Retrieval | Graph, lexical, vector, hybrid, time, and policy filters return canonical IDs and evidence; empty, stale, missing-model, and corrupt-index states are distinguishable. |
| Persistence | Atomic write/interruption, corrupt/truncated state, schema migration, save/reload equivalence, invalidation/tombstone retention, and deterministic serialization. |
| Export/import | Two unchanged exports are semantically identical; documented reference reader and clean re-import preserve every lossless field and report every lossy field. |
| Real adapters | Each claimed production backend proves identity mapping, node/edge writes, query semantics, transactions, reconnect, migration, deletion, and resource/error behavior without relying only on mocks. |
| Decision trace | Evidence-to-proposal-to-policy-to-authorization-to-execution-to-outcome links remain complete; graph records never grant side-effect authority. |
| Erasure | Retraction visibility and purge propagation are verified in canonical storage, all indexes/caches/exports/replicas, and supported backup policy. |
| Security and resources | Injection, unsafe query construction, SSRF/redirects, archives, XSS, credentials, access scope, untrusted parsers, memory/CPU/storage bounds, and secret-safe diagnostics. |

CI evidence must map these claims to jobs and commands that actually execute
the relevant tests. A green build, packaging check, static/security scan, or
manual benchmark does not prove the Python/library or production-backend rows.

## Reviewed Candidate Library

### `semantica-context-graph-reference`

| Field | Reviewed value |
| --- | --- |
| Status | `reference-candidate`; useful concepts, not a default devrules or project dependency |
| Reviewed at | 2026-08-20 |
| Best-fit hypothesis | A source of patterns for teams building evidence-bearing context graphs, decision provenance, causal traversal, temporal knowledge, and multi-backend retrieval |
| Poor-fit boundary | Generic Agent memory, a lightweight graph library, a product without causal/temporal queries, or a team expecting a plug-in production data plane without adapter-level verification |
| Inspected revision | `c5d382ee81edc0727d07907c932970c762ec33bd` on `main` |
| Stable release at review | `v0.6.6` at `78fc9028a872072dcb2c65bf65ba1638a7a02341`, published 2026-08-20 |
| Declared license | MIT |
| Runtime footprint | Large Python platform with parsing, extraction, knowledge graph, ontology/reasoning, provenance, decisions, temporal logic, many vector/graph backends, REST/MCP/CLI, visualization, and a React Explorer; the default dependency set includes substantial ML/data libraries |
| Current external verification | The inspected head had successful build, packaging, security, and code-analysis checks. Its main CI workflow did not execute the checked-in Python `pytest` suite, so those tests remain inspected existing-test evidence rather than a fresh CI pass. |
| Fresh local execution in this review | `not-run`; no dependency was installed and no upstream code, test, backend, or provider call ran |
| Adoption state | Study-only; no project dependency or external-capability adoption record created |

Mechanisms worth retaining:

- The [architecture](https://github.com/semantica-agi/semantica/blob/c5d382ee81edc0727d07907c932970c762ec33bd/ARCHITECTURE.md)
  treats ingestion, normalization, extraction, conflict handling,
  deduplication, graph construction, reasoning, provenance, decisions,
  persistence, export, and access surfaces as an end-to-end pipeline.
- The [decision model and context graph](https://github.com/semantica-agi/semantica/tree/c5d382ee81edc0727d07907c932970c762ec33bd/semantica/context)
  make decisions, evidence context, precedent, causal relationships, and impact
  traversal explicit product concepts.
- Its [temporal model](https://github.com/semantica-agi/semantica/blob/c5d382ee81edc0727d07907c932970c762ec33bd/semantica/kg/temporal_model.py)
  distinguishes valid time from system-recorded time, while the
  [provenance package](https://github.com/semantica-agi/semantica/tree/c5d382ee81edc0727d07907c932970c762ec33bd/semantica/provenance)
  models sources, activities, agents, derivations, versions, confidence, and
  integrity links.
- The repository separates conflict detection, deduplication, version/change
  management, retraction, purge, and content-free tombstones. These are useful
  lifecycle distinctions even where the reviewed implementation needs stricter
  admission and roundtrip guarantees.
- The [v0.6.6 security release](https://github.com/semantica-agi/semantica/releases/tag/v0.6.6)
  fixed archive traversal, injection, SSRF/redirect, XSS, credential leakage,
  and unbounded-memory issues. Its release workflow also demonstrates pinned
  Actions, hashed dependencies, OIDC publishing, attestations, scoped
  permissions, and protected release environments.

Reasons not to adopt the whole platform into devrules:

- Semantica is a broad product/data platform rather than a narrow reusable
  devrules primitive. Its dependency and adapter surface would create a second
  knowledge/memory authority and a large operational/security footprint.
- The inspected [main CI workflow](https://github.com/semantica-agi/semantica/blob/c5d382ee81edc0727d07907c932970c762ec33bd/.github/workflows/ci.yml)
  builds the Explorer and Python package and checks packaging/locks, but does
  not run the repository's Python `pytest` suite. Green checks therefore do not
  close functional graph, persistence, retrieval, or adapter claims.
- Current reports tie directly to semantic-integrity paths: the MCP surface can
  [corrupt protocol output and fail persistence](https://github.com/semantica-agi/semantica/issues/1134),
  the Neo4j adapter can [write nodes but lose relationships because identities
  differ](https://github.com/semantica-agi/semantica/issues/1136), and default
  merging can [collapse unrelated entity types](https://github.com/semantica-agi/semantica/issues/1137).
- Vector and decision paths have reports of [empty persisted document state](https://github.com/semantica-agi/semantica/issues/1139)
  and [unpopulated or non-reloadable decision embeddings](https://github.com/semantica-agi/semantica/issues/1140).
  The inspected [decision embedding pipeline](https://github.com/semantica-agi/semantica/blob/c5d382ee81edc0727d07907c932970c762ec33bd/semantica/vector_store/decision_embedding_pipeline.py)
  also contains random fallback embeddings and random community assignment;
  fabricated similarity must never stand in for a typed degraded state.
- Export reports show [named-graph reader mismatch](https://github.com/semantica-agi/semantica/issues/1144),
  [wall-clock-derived non-idempotent identities](https://github.com/semantica-agi/semantica/issues/1147),
  and [silent metadata/provenance loss across formats](https://github.com/semantica-agi/semantica/issues/1154).
  These are direct reasons to require the semantic roundtrip and reference-reader
  contract above rather than copying the current exporter behavior.
- Broad exception handlers, silent empty results, direct non-atomic JSON state
  writes, and incompletely persisted retraction/tombstone state make failure
  observability and recovery part of any future project trial.

The retained disposition is split: absorb the decision/provenance/causal/
bitemporal/retraction concepts into this AI-domain template and strengthen the
shared repository-evidence and import/export verification contracts. Do not
add Semantica as a devrules dependency, do not replace project-truth or memory
owners with a graph, and do not copy its random fallback or silent-degradation
behavior.

## Project Handoff

If a project wants to build or trial Semantica or another context-graph stack:

1. Write the product questions and prove why relational tables/documents plus
   search are insufficient. Select the smallest architecture that answers them.
2. Define the canonical record model, projection topology, stable IDs,
   provenance, bitemporal semantics, conflict/merge policy, and erasure path
   before selecting graph/vector providers.
3. If trialing a dependency, pin one release and review licenses, hashes,
   installation/update egress, default/optional dependencies, credentials,
   storage, security posture, migration, export, rollback, and removal.
4. Run the applicable verification-matrix rows on the actual serializer,
   reference reader, graph/vector backends, schema, scale, and failure model.
   Do not substitute mock compatibility for production adapter evidence.
5. Use an isolated non-Production dataset. Block authoritative writes whenever
   a parser, embedding model, adapter, or exporter returns degraded or partial
   semantics without an accepted recovery plan.
6. If the project adopts the dependency, create the project-owned external-
   capability adoption record. This shared review remains study-only.
