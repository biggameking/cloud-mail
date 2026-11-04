---
title: Android And Cross-Platform App Development Brief
description: Project-owned stack, target, sharing, fast-feedback, platform, and acceptance decisions for Android and Apple-linked apps.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Android And Cross-Platform App Development Brief

Complete only the sections needed for the affected product and phase. Existing project authority wins over this seed.

## Outcome And Baseline

- Product/app:
- Multi-platform product contract path/version, when applicable:
- Affected feature-ledger rows:
- Stage:
- Baseline commit:
- Stable journeys to preserve:
- Product targets:
- Package managers/runtimes:
- Installed IDEs/SDKs/toolchains:
- Owned emulator/Simulator/device resources:
- Android Emulator profile path, AVD name, and package allowlist:
- Android exact-serial/lease and connected-test targeting commands:
- Native fast/focused/full/candidate commands:
- External-write boundaries:
- Owner:

## Stack And Sharing Decision

- Selected model: paired native / KMP shared logic / Compose Multiplatform / Flutter / React Native-Expo / other
- Existing project authority:
- Why this model fits the product:
- Native API and experience requirements:
- Accessibility/performance/app-size/offline constraints:
- Dependency and maintenance risks:
- Migration/adoption strategy:
- Generated platform directory authority:
- Exit or incremental-native path:

| Concern | Shared authority | Android authority | Apple authority | Deliberate divergence |
| --- | --- | --- | --- | --- |
| Domain/use cases | | | | |
| Models/contracts | | | | |
| Data/cache/migrations | | | | |
| Presentation state | | | | |
| UI/navigation | | | | |
| Platform capabilities | | | | |
| Analytics/privacy | | | | |
| Build/signing/distribution | | | | |

Use “shared” only with a concrete owner such as shared-domain, shared-contract,
shared-presentation, adaptive-ui, platform-adapter, native-host, or
server-authority. Product relationship and implementation ownership are separate.

## Target And Evidence Matrix

| Target | Supported/in scope | Inner-loop lane | Milestone lane | Candidate lane | Exact identifier/variant | Real evidence | Remaining gate/owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Android phone | | | | | | | |
| Android tablet/foldable | | | | | | | |
| Android Wear/TV/Auto | | | | | | | |
| iPhone | | | | | | | |
| iPad | | | | | | | |
| macOS | | | | | | | |
| Desktop/Web/other | | | | | | | |

## Architecture And Ownership Map

| Boundary | Path/module | Responsibility | Interface/dependencies | Generated/hand-edited | Focused evidence |
| --- | --- | --- | --- | --- | --- |
| Domain/application core | | | | | |
| Contracts/models | | | | | |
| Data/repositories/migrations | | | | | |
| Platform capability ports | | | | | |
| Android host/UI/adapters | | | | | |
| Apple host/UI/adapters | | | | | |
| Shared UI/presentation | | | | | |
| Native bridge/plugins | | | | | |
| Build/distribution config | | | | | |

## Fast-Feedback Contract

| Change class | Primary command/action | Target | State preserved/reset | Visible probe | Measured latency | Required fallback |
| --- | --- | --- | --- | --- | --- | --- |
| Android isolated UI | | | | | | |
| Android supported running UI | | | | | | |
| Android resource/non-UI body | | | | | | |
| KMP common logic | | | | | | |
| Compose shared UI sandbox | | | | | | |
| Flutter Dart | | | | | | |
| React Native/Expo JS/TS | | | | | | |
| Native/plugin/config | | | | | | |
| Cold start/migration/lifecycle | | | | | | |

- File-save-to-observation measurement method:
- Preview/sample fixture authority:
- Exact debug app/process/target identity probe:
- Hot-state reset command:
- Full incremental run commands:
- Clean-build trigger and owner:
- Known stale-feedback failure and recovery:

## Android Emulator Isolation

- Persistent AVD profile path:
- Stable project ID:
- Exact AVD name / device ID / system image / ABI:
- Current serial-to-AVD readback command:
- Manual application ID / variant:
- Automation application ID / test packages:
- Project third-party package allowlist:
- Lease claim / heartbeat / release commands:
- Connected-test one-device proof:
- Authorized disposable reasons:
- Package contamination recovery:
- Manual reservation and handoff policy:

## Platform Capability Contract

| Capability | Shared port | Android implementation/permission | Apple implementation/entitlement | Allow evidence | Deny/unavailable evidence |
| --- | --- | --- | --- | --- | --- |
| Notifications | | | | | |
| Camera/photos/files | | | | | |
| Location | | | | | |
| Purchases/subscriptions | | | | | |
| Secure storage/biometrics | | | | | |
| Background work | | | | | |
| Sharing/deep links | | | | | |

## Data, Lifecycle, Privacy, And Security

- Local data authority and schema version:
- Cross-platform serialization/version policy:
- Upgrade/interrupted-migration/recovery fixtures:
- Cold-start/process-death/restoration scenarios:
- Offline/conflict/partial-failure behavior:
- Collected/stored/transmitted data:
- Analytics/diagnostics/identifier authority:
- Server-owned secrets and provider boundary:
- Android manifest/privacy declarations:
- Apple entitlements/privacy manifest declarations:
- Signing credential boundary:

## Verification And Candidate Evidence

| Layer | Command/evidence | Exact target identity | Result | Remaining condition/owner |
| --- | --- | --- | --- | --- |
| Per-save Android lane | | | pass/fail/unrun | |
| Per-save Apple lane | | | pass/fail/unrun | |
| Shared focused tests | | | pass/fail | |
| Android module/variant build | | | pass/fail/unrun | |
| Apple target/scheme build | | | pass/fail/unrun | |
| Android route/runtime | | | pass/fail/unrun | |
| Apple route/runtime | | | pass/fail/unrun | |
| Cross-platform primary journey | | | pass/fail/partial | |
| Cold start/migration/recovery | | | pass/fail/N/A | |
| Accessibility/adaptive layouts | | | pass/fail/partial | |
| Release-mode candidate artifacts | | | pass/fail/N/A | |
| Signed/device/store/provider | | | pass/fail/not-authorized | |

## Phase Acceptance

| Phase | Acceptance evidence | Result | Remaining condition/owner |
| --- | --- | --- | --- |
| Baseline/target matrix | | pass/fail | |
| Stack/architecture decision | | pass/fail | |
| Fast-feedback loop | | pass/fail | |
| Android milestone | | pass/fail/unrun | |
| Apple milestone | | pass/fail/unrun | |
| Cross-platform parity | | pass/fail/partial | |
| Candidate/release-mode | | pass/fail/N/A | |
| External provider/device | | pass/fail/not-authorized | |
