---
title: Import Export Contracts
description: Pattern for data import/export, manifests, validation, deduplication, roundtrip checks, and user-facing import flows.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - data managers
  - desktop apps
  - content platforms
  - template libraries
  - migration tools
  - knowledge graphs and retrieval systems
  - products with interchangeable storage backends
use_when:
  - Users or operators need to move data into or out of the product.
  - Persistence, projections, or adapters must preserve product meaning across boundaries.
do_not_use_when:
  - Data never crosses product boundaries.
outputs:
  - import/export manifest
  - canonical identity and projection contract
  - validation plan
  - conflict, deduplication, and merge policy
  - semantic roundtrip and real-adapter test matrix
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/backup-maintenance.md
last_reviewed: 2026-08-20
---

# Import Export Contracts

Import/export is an integration surface. Treat formats, manifests, projections,
and backend adapters as semantic contracts, not file-copy conveniences.

## Authority And Projection Contract

Before choosing a format, name the authoritative record and every derived copy:

```text
source -> validation/normalization -> canonical records
                                     -> search/vector projection
                                     -> graph/backend projection
                                     -> export package/reference reader
```

- Canonical records own stable identities, source references, relationships,
  metadata, provenance, confidence, temporal state, and invalidation state.
- Search indexes, embeddings, backend-native IDs, caches, visualizations, and
  exports are projections. They must be rebuildable and may not silently become
  a competing source of truth.
- Stable identity derives from canonical content or an assigned durable ID, not
  export time, process order, random fallback, or a backend's internal row/node
  number.
- Every relationship names canonical endpoint IDs. An adapter must translate
  backend-native identities explicitly and fail when an endpoint cannot be
  resolved; logging a warning and emitting a partial graph is not success.
- Write files atomically where interruption could leave apparently valid but
  incomplete state. Version persisted schemas independently from application
  releases when their compatibility can diverge.

## Export Package

Include:

- manifest
- version
- source app version
- created time
- data files
- asset files
- checksums when useful
- README or summary
- compatibility notes

The manifest should also declare:

- canonical schema and export-format versions;
- stable package, record, relationship, and source identities;
- record/edge counts and checksums by semantic component;
- included, excluded, transformed, and intentionally lossy fields;
- provenance, confidence, valid-time, recorded-time, supersession,
  retraction, and tombstone handling;
- required versus optional assets and projections;
- reference reader/importer and compatibility range used for verification.

An export event may have a creation time. That time must not be used to mint
new identities for unchanged records or graph containers, or repeated export
will produce a different dataset without a product-data change.

## Import Flow

Import should:

- validate package shape
- preview contents
- detect duplicates
- map unsupported fields
- allow dry-run where possible
- report warnings
- preserve source provenance

Validation happens before authoritative writes. Parse into a bounded staging
model, validate identities and relationship endpoints, compute the proposed
create/update/merge/retract set, and present material conflicts or lossy fields.
Only the accepted plan reaches canonical storage.

## Conflict, Deduplication, And Merge

Deduplication can use:

- stable IDs
- content hashes
- user-selected merge keys
- import session IDs
- source file paths

Similarity is a candidate signal, not merge authority. Require compatible
entity/record types, non-conflicting strong identifiers, source-aware evidence,
and a project-owned threshold or explicit review. Missing fields are not proof
that two unrelated records are the same.

Do not silently overwrite user content or auto-merge ambiguous candidates.
Preserve aliases, source lineage, property-level provenance, edge remapping,
and a reversible merge history. Run conflict detection before deduplication so
that a merge cannot erase the evidence needed to decide it.

## Retraction, Purge, And Derived Copies

- Retraction closes current validity while retaining the historical record,
  reason, actor, and replacement/supersession link.
- Purge removes protected content according to the product's privacy and
  retention authority. A content-free tombstone may preserve non-sensitive
  deletion identity when required to prevent resurrection.
- Propagate retraction or purge to relationships, embeddings, search indexes,
  caches, exports, replicas, and supported backups. Removing only a graph node
  is not full erasure.
- An append-only checksum chain can reveal some tampering or row deletion; it
  is not a digital signature, access-control boundary, or proof that every
  projection was cleaned.

## Semantic Roundtrip Check

For each supported format and backend, test a representative dataset with
multi-valued properties, typed relationships, conflicting records, Unicode,
null/empty distinctions, provenance, confidence, valid and recorded time,
supersession, retraction, and purge state:

1. create representative data
2. persist and reload through the production serializer
3. query by stable ID, relationship, point-in-time state, and supported search
4. export twice without a data change and compare semantic identity/content
5. read with the documented independent/reference reader, not only the writer
6. import into a clean workspace or alternate supported backend
7. compare records, relationships, metadata, provenance, confidence, temporal
   state, invalidations, and important files
8. repeat import/merge and prove idempotency or an explicit conflict
9. verify the UI/API opens imported content and reports unsupported/lossy fields

Byte equality is optional when canonical serialization permits harmless order
changes. Semantic equality is mandatory for every field the contract calls
lossless. A named-graph, namespace, or container choice must be tested through
the reader API consumers are documented to use.

## Adapter And Degraded-State Verification

An interface test against a mock or in-memory store proves only the interface.
Each supported real backend needs contract evidence for:

- canonical-to-backend identity mapping and relationship creation;
- transaction, concurrency, reconnect, persist/reload, and deletion behavior;
- metadata, type, null, temporal, and query semantics;
- deterministic result ordering where callers depend on it;
- migration and cross-version compatibility;
- unavailable, partial, corrupt, permission-denied, and quota/resource states.

Never replace a failed embedding, relationship lookup, parser, or backend read
with random/synthetic data, an empty collection, or a partial export marked as
success. Return a typed unavailable/degraded result, retain diagnostics, and
keep the output outside canonical storage unless an explicit recovery path
validates it.

## Review Checklist

- Export format has a version.
- Canonical identity is stable across restart, backend, and repeated export.
- Every relationship endpoint resolves or the operation fails explicitly.
- The manifest declares supported, transformed, omitted, and lossy fields.
- Import validates before writing.
- Users can preview destructive or merging changes.
- Conflict detection precedes ambiguous deduplication or merge.
- Roundtrip tests cover the production serializer, reference reader, re-import,
  repeated merge, and each claimed real backend.
- Metadata, provenance, confidence, temporal, and invalidation semantics survive
  every boundary claimed as lossless.
- Random/synthetic fallback, silent empty success, and silent field/edge loss
  are forbidden for authoritative data.
- Retraction and purge propagate to every supported derived copy.
- Sensitive data handling is documented.
