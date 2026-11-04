---
title: Monorepo And Platform Lanes
description: Pattern for web, desktop, mobile, native-shell lanes, shared packages, manifests, route contracts, and platform capability splits.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - monorepos
  - web plus desktop products
  - web plus mobile products
  - shared core packages
  - platform-specific capability layers
use_when:
  - A product spans multiple platforms or lanes.
  - Shared business rules must stay aligned while UI/runtime capabilities differ.
do_not_use_when:
  - The repository has one platform and no planned split.
outputs:
  - lane classification
  - shared package map
  - platform capability policy
  - verification checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/release.md
  - devrules/workflows/multi-platform-product-development.md
last_reviewed: 2026-08-06
---

# Monorepo And Platform Lanes

When a product spans platforms, classify every feature before implementation.

## Lane Types And Dependency Direction

- shared domain and application core
- shared versioned contracts and fixtures
- optional shared presentation state
- adaptive UI composition
- web host and adapters
- desktop host and adapters
- Android host and adapters
- Apple host and adapters
- backend/API authority
- generated bridges and build outputs

Dependencies point inward: hosts and adapters may consume contracts/domain;
domain code never imports a UI toolkit, native host, provider SDK, device global,
or generated application shell. Platform-to-platform calls cross a versioned
server/peer contract or an explicit bridge; one client must not import another
client's implementation as its authority.

## Lane Anchor Map

Use README anchors and project profile notes to make lanes discoverable:

| Lane | Common roots | Anchor focus |
| --- | --- | --- |
| Web UI | `src/`, `app/`, `pages/`, `components/`, `routes/` | routes, state, UI kit, data hooks, browser-only constraints |
| Desktop/native | `src-tauri/`, `electron/`, `crates/*`, `native/` | commands, filesystem, updater, capabilities, sidecars |
| Mobile | `ios/`, `android/`, `app/`, shared source roots | platform permissions, native modules, shared business logic |
| Backend/API | `server/`, `api/`, `cmd/`, `internal/`, `workers/` | routes, jobs, storage, auth, deployment surface |
| Shared | `packages/*`, `core/`, `domain/`, `shared/` | contracts, domain rules, test fixtures, dependency direction |

Each lane should have an owner, verification command, and known cross-lane contracts.

## Shared Packages

Common shared layers:

- design tokens
- UI kit
- domain core
- API contracts
- native bridge SDK
- test fixtures
- config schemas

## Feature Classification

Classify product behavior separately from code placement. Use
`templates/architecture/multi-platform-product-contract.md` to record:

- product relationship: equivalent, adapted, complementary, remote-proxy,
  platform-native, or unavailable;
- implementation owner: shared-domain, shared-contract, shared-presentation,
  adaptive-ui, platform-adapter, native-host, or server-authority;
- execution, data, surface, and entitlement authorities.

“Shared feature” is not a valid lane by itself. State whether rules, contracts,
presentation, assets, or tests are shared and which target implementations must
move together when that owner changes.

## Governance Artifacts

Useful artifacts:

- app manifest per lane
- route contract per lane
- feature manifest
- package boundary rules
- verification scripts

## Review Checklist

- Feature is classified before work starts.
- Shared contracts do not fork silently.
- Platform-specific code is isolated.
- Dependency direction points from hosts/adapters toward stable contracts/domain.
- Generated source authority and regeneration commands are explicit.
- Deferred lane work is documented.
- Verification covers affected lanes.
- README anchors identify the right lane before implementation files are opened.
