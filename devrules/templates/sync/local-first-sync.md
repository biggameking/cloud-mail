---
title: Local-First Sync
description: Pattern for local-first data, cloud sync, LAN sync, per-device settings, authority, and optional sync categories.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - desktop apps
  - iOS and iPadOS apps
  - offline-capable apps
  - multi-device products
  - local workspace tools
use_when:
  - A product keeps local state and syncs selected data to cloud or peer devices.
do_not_use_when:
  - All state is server-only and online-only.
outputs:
  - authority map
  - entity replication contract
  - remote command contract when applicable
  - sync category map
  - per-device setting policy
  - membership/entitlement notes
  - verification checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/backup-maintenance.md
  - devrules/workflows/ios-account-data-architecture.md
last_reviewed: 2026-08-06
---

# Local-First Sync

Local-first sync needs explicit authority. Otherwise every device believes it owns the truth.

## Authority Map

Define for each data category:

- local-only
- remote-authoritative
- local-authoritative
- merged
- derived/cache
- per-device

Examples:

- theme may be unified
- launch-at-login is per-device
- local filesystem path is per-device
- shared project metadata may be remote-authoritative
- local AI keys should remain local-only

## Optional Vs Auto-Included Sync

Separate:

- optional categories users can disable
- auto-included categories required for sync correctness
- excluded categories that must never sync

Do not let UI toggles overlap hidden auto-included categories without documentation.

## Entity Replication Contract

For every synced entity or category record:

- application-generated immutable ID and schema/contract version;
- source of truth, replication scope, mutability, and per-field/whole-record
  merge policy;
- ordering/version mechanism and behavior for duplicate, stale, missing, and
  out-of-order events;
- offline creation/edit limits, reconnect behavior, retry/backoff, and visible
  pending/failed state;
- deletion/tombstone, retention, purge, export, restore, and device-loss rules;
- encryption, sensitive-field exclusion, key ownership, migration, rollback,
  interrupted migration, and recovery evidence.

Conflict resolution must be deterministic and explainable. Last-write-wins is a
real product decision only when clocks, causality, acceptable data loss, and
recovery are documented. Derived/cache data should be rebuildable and must not
overwrite its authority.

## Data Plane And Command Plane

Do not encode remote-control requests as ordinary synchronized preferences or
records. Durable state replication and addressed commands have different order,
authorization, expiry, progress, cancellation, and audit requirements.

For each remote command define:

- immutable command ID and idempotency key;
- authenticated source, exact target device/class, required capability, user
  permission, and target-version compatibility;
- creation time, TTL, and lifecycle `queued`, `accepted`, `running`, then
  `succeeded`, `failed`, or `cancelled`, plus `expired`;
- acknowledgement versus optimistic UI, progress/result schema, retry and
  deduplication, cancellation semantics, reconnect, and partial execution;
- audit fields, privacy-safe error details, retention, and revocation behavior.

An unreachable or revoked target cannot silently become success. A retry must
not repeat a non-idempotent side effect, and stale progress must not replace a
terminal result.

## Cloud And LAN Split

Cloud sync often provides account-backed persistence and cross-network devices.

LAN sync can provide same-network convenience without cloud membership.

Define:

- which data each mode can sync
- entitlement requirements
- privacy differences
- conflict behavior
- status UI

## Apple Local-First And iCloud Contract

For a new or materially changed iOS/iPadOS persistence boundary, first run
`devrules/workflows/ios-account-data-architecture.md` and record the selected
identity lane. Unless an approved product requirement needs app-account-backed
ownership, use the `local_first` lane with either `local_only` or `icloud` sync.

In the default iCloud lane:

- The local persisted store is the primary usable copy. The core product keeps
  working while offline or when iCloud is unavailable.
- Application-generated immutable IDs identify domain entities. Apple ID,
  CloudKit current-user identity, record names, device IDs, email, and optional
  login subjects do not become domain primary keys.
- CloudKit identifiers remain transport/adapter metadata. Define the mapping to
  domain IDs instead of leaking CloudKit record identity through the model.
- Define first-sync merge, duplicate prevention, conflict rules, iCloud being
  disabled, system Apple-account switching, reinstall, device replacement,
  deletion, export, and restore before claiming sync support.
- Optional Sign in with Apple may link a bounded feature or recovery identity,
  but sign-in, sign-out, revocation, and provider switching must not silently
  re-key or delete local/iCloud content.

If the product explicitly needs cross-platform accounts, collaboration,
server-side ownership, or account-level recovery, switch only through the
approved `account_backed` lane and keep an application-generated internal
`user_id` behind provider mappings.

## Review Checklist

- Every data category has an authority.
- Per-device settings do not overwrite local state from another device.
- Optional sync toggles match backend behavior.
- Sensitive local data is excluded by default.
- Sync status is visible to users.
- Every entity defines ID, version, conflict, offline, deletion, migration, and
  recovery behavior.
- Remote commands, when present, use a separate addressed and auditable contract.
- iOS/iPadOS work has a current account/data decision before persistence or auth
  implementation begins.
