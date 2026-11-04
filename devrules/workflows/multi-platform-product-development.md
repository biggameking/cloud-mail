---
description: Coordinate multi-platform product roles, feature ownership, adaptive UI, data authority, remote commands, commerce entitlements, implementation, and target-bound acceptance.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Multi-Platform Product Development

Use this coordinator when a product spans desktop, phone, tablet, Web, or other
clients and the work changes platform roles, feature availability, information
architecture, shared implementation, data movement, remote control, commerce,
or cross-platform acceptance. It turns “port the desktop app” into explicit
product and engineering contracts; it does not make every surface identical.

This workflow owns the aggregate decision and phase gates. Product architecture,
UI execution, mobile engineering, local-first sync, provider billing, native
platform integration, signing, store submission, and public release retain their
specialist authority. A specialist returns evidence; it never recursively starts
this coordinator.

## Target Platform And Implementation Stack Are Independent

Record these as separate axes:

1. **product/distribution targets:** iOS, iPadOS, macOS, Android, Web, desktop,
   or another carrier;
2. **implementation stack:** SwiftUI/UIKit/AppKit, Kotlin/Compose, React Native
   or Expo, Flutter, Kotlin/Compose Multiplatform, Web/hybrid, an engine, or a
   project-specific combination; and
3. **sharing topology:** shared domain, shared contracts, shared presentation,
   shared UI, generated native hosts, or independent implementations.

An Apple-only product can legitimately use Expo/React Native, Flutter, Kotlin
Multiplatform, or another cross-platform stack even when Android is not shipped.
Conversely, a multi-platform product may use independent native stacks. A
framework choice does not add a supported product surface, and a target choice
does not select a framework.

Preserve a healthy existing stack. Do not migrate to SwiftUI or to a
cross-platform framework merely because one target or visual style suggests it.
Route implementation, hot-feedback, tests, and source review through the actual
stack; route safe areas, accessibility, permissions, native integration,
packaging, signing, store, and runtime acceptance through the claimed target.
Generated Xcode/Gradle projects remain generated unless project authority
explicitly owns them as editable source.

## Independent Contract

**Inputs**

- product goals, current surfaces, stable journeys, source baseline, and protected
  local work;
- intended platform set and implementation stack as separate declarations,
  device constraints, input methods, connectivity, and distribution channels;
- existing domain, UI, data, identity, command, billing, entitlement, build, and
  release boundaries;
- current feature inventory and target-bound verification commands.

**Outputs**

- one approved product topology and a role statement for every supported surface;
- one explicit platform/stack/sharing matrix;
- one feature ledger using the orthogonal classifications below;
- one ownership map for domain, contracts, presentation, adaptive UI, platform
  adapters, native hosts, server authority, and generated code;
- adaptive navigation and component transforms for every affected form factor;
- explicit data, remote-command, identity, and entitlement authorities;
- phased implementation and target-bound acceptance evidence.

**Failure states**

- “shared” means copied implementations with no canonical owner;
- the mobile client is a compressed desktop layout rather than a designed surface;
- platform target, implementation stack, product availability, execution
  authority, and implementation ownership are collapsed into one ambiguous
  label;
- an Apple application is assumed to require SwiftUI, or a cross-platform stack
  is assumed to imply Android/Web release, without project evidence;
- synced state and remote commands share one unordered channel or authority;
- a store receipt, local cache, or client clock becomes entitlement authority;
- a shared-code test or desktop sandbox is reported as Android/iOS runtime proof;
- platform-specific requirements are hidden behind silent fallback behavior;
- signing, provider writes, store upload, rollout, or publication occurs without
  its own authority and readback.

**Done**

The topology, platform/stack/sharing matrix, feature ledger, ownership map,
adaptive UI contract, data/command/entitlement contracts, implementation stages,
and acceptance matrix agree. Every claimed platform has evidence bound to that
target; deliberate gaps are visible as `not-supported`, `not-in-scope`, `unrun`,
or `not-authorized` with an owner.

## Phase 0: Baseline And Product Topology

First complete the applicable sections of
`templates/architecture/multi-platform-product-contract.md`. Select one primary
topology, with a documented hybrid only when different product domains genuinely
use different relationships:

| Topology | Meaning | Typical example |
| --- | --- | --- |
| `parity-adaptive` | Capabilities are substantially equivalent; interaction and layout adapt to each carrier. | Desktop and mobile personal productivity clients. |
| `companion-complementary` | One surface is comprehensive; another controls, monitors, captures, or visualizes it. | Desktop executor plus mobile remote controller. |
| `pipeline` | Each surface owns a distinct stage of one journey. | Mobile capture, desktop editing, Web review. |
| `independent-clients` | Surfaces share identity/data or brand but have intentionally different products. | Admin desktop and consumer mobile app. |

For every surface state its primary jobs, forbidden responsibilities, offline
expectation, execution authority, data authority, release channel, and concrete
implementation host. Do not infer parity from a shared codebase, infer separation
from native UI, or infer the stack from the target platform.

## Phase 1: Feature Ledger And Orthogonal Classification

Inventory product domains before editing screens. Each user-visible capability,
background capability, setting, and privileged action receives all of these
independent fields:

1. **Product relationship:** `equivalent`, `adapted`, `complementary`,
   `remote-proxy`, `platform-native`, or `unavailable`.
2. **Implementation owner:** `shared-domain`, `shared-contract`,
   `shared-presentation`, `adaptive-ui`, `platform-adapter`, `native-host`, or
   `server-authority`.
3. **Execution authority:** local device, named peer/device class, or server.
4. **Data authority:** local-only, device-local, server-authoritative,
   local-authoritative, merged, derived/cache, or no persisted data.
5. **Surface role:** primary destination, secondary destination, contextual
   action, drill-down, status-only, or intentionally absent.
6. **Entitlement authority:** none, application entitlement projection, or a
   named server-enforced entitlement; never a UI flag or raw store receipt.

When one feature changes, update its canonical shared rules/contracts and every
affected implementation in the same change. Platform-specific behavior changes
only its explicit adapter/host unless the shared contract also changes. A new
feature may not enter implementation until its ledger row names affected and
unaffected targets.

## Phase 2: Architecture And Sharing Boundary

Prefer one deterministic domain/application core and versioned contracts where
the product semantics are shared. Share presentation state only when states and
actions remain semantically equivalent. Keep adaptive composition, navigation,
input handling, lifecycle, permissions, platform services, build configuration,
and distribution behind explicit owners.

Use `templates/architecture/monorepo-platform-lanes.md` for physical placement
and `workflows/android-cross-platform-app-development.md` when Android or a
mobile implementation using a cross-platform stack is in scope, including an
Apple-only product whose source stack is Expo/React Native, Flutter,
Kotlin/Compose Multiplatform, or equivalent. Generated native projects remain
generated unless project authority explicitly says otherwise.

Reject both extremes: duplicated business rules per client and a lowest-common-
denominator UI abstraction that erases platform conventions. Contract tests prove
shared semantics; target builds and runtime checks prove adapters and hosts.

## Phase 3: Adaptive Experience Contract

Use `templates/ui/multi-platform-adaptation.md` before implementing a desktop-to-
mobile or mobile-to-desktop surface. Preserve design tokens, terminology, state
meaning, icon semantics, and brand rhythm. Adapt information architecture,
navigation, density, input, transient surfaces, and task depth to the carrier.

Phone primary navigation has at most five stable destinations. Rank destinations
by frequency, urgency, and journey centrality; move secondary destinations into
the nearest semantic parent, contextual action, drill-down, or “More” surface.
Do not merely hide overflow items. The transform ledger must show where each
desktop destination went and how it remains discoverable.

## Phase 4: Data, Command, Identity, And Commerce Contracts

Treat four planes separately:

- **data plane:** replicated durable state, versions, conflicts, deletion, and
  recovery;
- **command plane:** addressed actions with authorization, idempotency, expiry,
  progress, cancellation, and audit;
- **identity plane:** account, installation, device, session, and provider
  mappings without using provider identity as a domain primary key;
- **entitlement plane:** store/provider events projected by one trusted
  application authority into stable product capabilities.

Use `templates/sync/local-first-sync.md` for entity-level replication and remote
command requirements. Use provider-specific commerce workflows only after the
product entitlement contract exists. A purchase channel can differ by platform;
the resulting application entitlement must remain consistent where access is
intentionally cross-platform.

## Phase 5: Staged Implementation

All destinations share one project Debug experience contract while retaining
platform-specific environment evidence. Search the local library before a
material fix; never generalize one platform's remedy to another without target
evidence. Link genuine recurrences by problem fingerprint and preserve
deliberate platform differences, failed remedies, and counterexamples.

Deliver vertical slices, not a sequence of disconnected platform shells:

1. contract and fixture;
2. shared domain behavior and focused tests;
3. one reference surface with real UI/runtime evidence;
4. each affected adapter/host with target-bound evidence;
5. sync/command/entitlement failure and recovery paths;
6. cross-platform journey and accessibility/adaptive-layout audit;
7. exact candidate and external release gates when authorized.

Each stage must leave the repository buildable, update the feature ledger, record
commands and evidence, and distinguish passed from unrun checks. A stage cannot
claim parity while an affected supported platform is unverified.

## Phase 6: Aggregate Acceptance

Complete `templates/quality/multi-platform-acceptance.md`. Run
`node devrules/scripts/verification-plan.mjs --repo <repo> --multi-platform-profile --json`
when available, then execute the project-native commands it discovers or the
approved equivalents. The generated plan is advisory evidence routing, not proof
that any command ran.

Acceptance requires feature-ledger completeness, no orphan destination or hidden
privileged action, shared contract evidence, affected target builds, runtime and
adaptive UI evidence, data/command/entitlement recovery evidence where applicable,
and honest remaining authority gates.

## When Not To Use

Do not activate this coordinator merely because an Apple-only app uses Expo,
Flutter, Kotlin Multiplatform, or another cross-platform stack. Activate it when
the task actually changes product roles or ownership across targets/surfaces.
For a bounded implementation change inside one already-classified adapter, a
backend-only change that preserves all product contracts, or a platform build
issue with no cross-platform ownership impact, route directly to the applicable
stack and target specialist.

Last updated: 2026-08-23
