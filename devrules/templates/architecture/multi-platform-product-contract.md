---
title: Multi-Platform Product Contract
description: Project-owned topology, surface roles, feature relationships, implementation ownership, and cross-platform authority ledger.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Multi-Platform Product Contract

Complete this seed for a new multi-platform product or a material change to
surface roles. Keep one canonical project copy; update it whenever platform
ownership or availability changes.

Copy `multi-platform-product-contract.template.json` beside the project-owned
contract when machine-readable verification is wanted. Keep `platforms` and the
boolean capability fields truthful: planned supported targets may be declared
before their host exists, while `false` must remain not applicable. The Markdown
contract owns rationale and detailed ledgers; the JSON sidecar owns only routing
and verification discovery signals.

## Outcome And Baseline

- Product:
- Baseline commit:
- Primary topology: parity-adaptive / companion-complementary / pipeline / independent-clients
- Hybrid domains and reason, if any:
- Stable journeys to preserve:
- Supported surfaces:
- Explicitly unsupported surfaces:
- External mutation boundaries:
- Product decision owner:

## Surface Role Matrix

| Surface | Primary jobs | Forbidden/non-goals | Input/context constraints | Offline expectation | Execution authority | Data authority | Distribution |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop | | | | | | | |
| Android phone | | | | | | | |
| Android tablet/foldable | | | | | | | |
| iPhone | | | | | | | |
| iPad | | | | | | | |
| Web/other | | | | | | | |

## Feature Ledger

Allowed product relationships: `equivalent`, `adapted`, `complementary`,
`remote-proxy`, `platform-native`, `unavailable`.

Allowed implementation owners: `shared-domain`, `shared-contract`,
`shared-presentation`, `adaptive-ui`, `platform-adapter`, `native-host`,
`server-authority`.

| Domain / feature | Relationship by surface | Implementation owner | Execution authority | Data authority | Surface role / entry | Entitlement authority | Intentional divergence | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |

No row may use “shared” without naming what is shared. `Unavailable` requires a
reason and replacement journey where the user still needs the outcome.

## Code And Contract Ownership

| Boundary | Canonical path/module | Consumers | Interface/version | Change propagation rule | Focused verification |
| --- | --- | --- | --- | --- | --- |
| Domain/use cases | | | | | |
| Models/serialization | | | | | |
| Presentation state | | | | | |
| Adaptive UI | | | | | |
| Platform capability ports | | | | | |
| Desktop host/adapters | | | | | |
| Android host/adapters | | | | | |
| Apple host/adapters | | | | | |
| Server authority | | | | | |
| Generated sources | | | | | |

## Data Entity Contract

| Entity/category | Immutable ID | Source of truth | Replication scope | Mutability/version | Conflict rule | Offline rule | Delete/tombstone | Encryption/privacy | Migration/recovery |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

## Remote Command Contract

Use only when one client controls another. Commands are not ordinary sync rows.

| Command | Source → target | Capability/permission | Idempotency key | TTL | Progress/result | Cancellation | Retry rule | Audit/retention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |

Required lifecycle: `queued → accepted → running → succeeded|failed|cancelled`,
with `expired` available before completion. Define unreachable, duplicate,
out-of-order, reconnect, stale progress, partial execution, and target-version
incompatibility behavior. Display acknowledged state separately from optimistic
request state.

## Identity And Device Model

- Internal user ID authority:
- Provider identity mappings:
- Installation/device ID lifecycle:
- Device trust and revocation:
- Session/auth expiry behavior:
- Anonymous-to-signed-in merge:
- Account switching and content ownership:
- Lost/replaced device recovery:

## Commerce And Entitlement Contract

| Capability/entitlement | Purchase channels | Catalog owner | Transaction/receipt owner | Validation authority | Application projection | Offline grace | Refund/revoke behavior | Server enforcement |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |

The catalog, store transaction, receipt validation, and application entitlement
projection are separate owners. UI reads the stable projection; server-metered
or privileged operations enforce it at the command boundary. Purchase expiry or
refund must not delete user-created data.

## Change Classification Receipt

For every product change record:

- affected feature-ledger rows;
- shared contract/domain changes;
- desktop-only, mobile-shared, Android-only, and iOS-only changes;
- adapters/hosts that must change together;
- data/schema/command/entitlement compatibility impact;
- required target builds and runtime checks;
- deliberately unaffected targets and reason.

## Phase Acceptance

| Phase | Required evidence | Result | Remaining owner/condition |
| --- | --- | --- | --- |
| Topology and roles | | pass/fail | |
| Feature inventory | | pass/fail | |
| Ownership and contracts | | pass/fail | |
| Adaptive experience | | pass/fail | |
| Data/identity | | pass/fail/N/A | |
| Remote commands | | pass/fail/N/A | |
| Commerce/entitlements | | pass/fail/N/A | |
| Target verification | | pass/fail/partial | |
