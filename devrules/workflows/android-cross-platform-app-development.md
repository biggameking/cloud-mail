---
description: Develop native Android apps, Apple apps implemented with cross-platform stacks, and Android/Apple cross-platform products through truthful fast feedback, explicit shared/native boundaries, and target-bound evidence.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Android And Cross-Platform App Development Workflow

Use this workflow when creating, standardizing, debugging, or materially changing
a native Android app, an Apple app implemented with React Native/Expo, Flutter,
Kotlin/Compose Multiplatform, or another cross-platform mobile stack, or one app
product that spans Android and Apple platforms. Android does not need to be a
shipped target for the stack-specific lane to apply. Product definition,
experience design, Apple-specific native preview and Simulator ownership,
security/privacy review, signing, store submission, and public release keep their
specialist owners.

When the change also decides whether desktop/mobile features are equivalent,
adaptive, complementary, remote-controlled, platform-native, or unavailable,
first use `multi-platform-product-development.md`. This workflow then owns the
affected stack engineering and target-evidence leaf; it does not redefine
surface roles or feature ownership. Do not activate the multi-platform product
coordinator merely because an Apple-only app uses a cross-platform framework.

The goal is not one framework or one command for every edit. The goal is the
fastest truthful lane for the changed boundary, followed by independent evidence
for every platform that is actually claimed.

## Independent Contract

**Inputs**

- exact repository baseline, protected dirty work, package managers, SDKs, IDEs, emulators, Simulators, and owned devices;
- declared Android, iOS, iPadOS, macOS, desktop, and web target matrix, separate from the implementation stack;
- current architecture and chosen stack: paired native, Kotlin Multiplatform, Compose Multiplatform, Flutter, or React Native/Expo;
- affected UI, shared domain, platform host, native capability, persistence, permission, signing, and distribution boundaries;
- native fast, focused-test, incremental-build, full-build, and candidate commands.

**Outputs**

- one primary per-save feedback lane for the active target that does not package or upload the app;
- a stack decision and ownership map that says what is shared and what remains platform-native;
- focused contracts plus target-bound UI/runtime evidence for each affected and claimed platform;
- separate development, milestone, candidate, device, store, and release evidence;
- explicit unrun gates for missing SDKs, IDEs, emulators, Simulators, physical devices, signing, provider access, review, and publication.

**Failure states**

- every edit requires a clean build, signed archive, store upload, or reinstall on every target;
- Compose Preview, Live Edit, desktop Compose Hot Reload, Flutter Hot Reload, or React Native Fast Refresh is reported as a full platform test;
- Android evidence is reported as iOS evidence, an iOS Simulator result is reported as Android evidence, or a desktop sandbox is reported as mobile evidence;
- an Apple target is assumed to require SwiftUI, or use of Expo/Flutter/KMP is assumed to imply an Android release;
- shared code reaches Android while the Apple host no longer compiles, or the inverse, when both are claimed;
- generated platform projects or build outputs become hand-edited source authority without an explicit ownership decision;
- native API, manifest, entitlement, plugin, config, or dependency changes remain in a JavaScript/Dart/common-code hot loop that cannot load them;
- state preserved by hot feedback hides cold-start, migration, restoration, process-death, or lifecycle defects;
- platform differences are buried behind a lowest-common-denominator abstraction or unchecked runtime casts;
- regular user devices, signing identities, credentials, or unrelated running emulators/Simulators become disposable fixtures;
- an Android task creates or borrows a second persistent AVD instead of reusing
  the one project-profiled emulator, or runs unscoped adb/connected tests across
  every online device;
- signing, upload, tester distribution, review submission, or publication occurs without explicit authority.

**Done**

The workflow is done when the affected boundary reaches its real inner-loop
target, focused contracts pass, every claimed platform has platform-bound
milestone evidence, shared/native ownership remains explicit, candidate inputs
are reproducible when in scope, and every device/store/release gate is either
proven against the exact candidate or left visibly open. Fast feedback alone is
not target-runtime, cross-platform, or release proof.

## Phase 0: Baseline And Target Matrix

Before editing:

1. Record the baseline commit, protected local changes, package managers, Java/Kotlin/Gradle, Android SDK/Studio, Xcode, Flutter, Node, CocoaPods/SPM, installed devices, and native commands.
2. Inventory app entrypoints, navigation, UI ownership, domain/data layers, platform adapters, persistence, migrations, permissions, manifests, entitlements, native plugins/modules, generated directories, and build outputs.
3. Complete the affected rows of `templates/mobile/android-cross-platform-app-brief.md`. Do not create a new brief for a trivial bounded fix when equivalent project authority already exists.
   For a product-level multi-surface change, bind it to the current
   `templates/architecture/multi-platform-product-contract.md` feature rows.
4. Run `node devrules/scripts/verification-plan.mjs --repo <repo> --mobile-app-profile --json` when available.
5. Classify every target as `inner-loop`, `milestone`, `candidate`, `device-only`, `store-only`, `not-supported`, or `not-in-scope`.
6. Record the implementation stack independently from that target matrix. A
   source tree may support only Apple today even when its framework can also
   generate Android, and that unclaimed target remains `not-in-scope`.
7. For Android runtime work, validate or deterministically ensure the one
   project-owned persistent AVD through `android-emulator-profile.mjs`, then use
   `android-emulator-handoff.md` for exact serial, lease, package isolation, and
   runtime evidence.

If a needed toolchain is absent, record the exact missing command or application.
Installing Android Studio, SDK images, Flutter, signing assets, or provider
tooling is a separate environment change, not an implicit prerequisite mutation.

## Phase 1: Stack And Sharing Decision

Follow a healthy existing stack. For a new product, select the smallest sharing
model that satisfies product requirements:

| Model | Prefer when | Fastest UI lane | Boundary that still needs native rebuild/test |
| --- | --- | --- | --- |
| paired native: Kotlin/Compose + Swift/SwiftUI | platform fidelity, deep APIs, independent roadmaps, or existing native teams dominate | Compose Preview/Live Edit and SwiftUI preview independently | every platform implementation and contract adapter |
| Kotlin Multiplatform shared logic + native UI | domain/data sharing is valuable while native experience remains authoritative | Compose Preview/Live Edit on Android; SwiftUI preview on Apple; common tests | iOS framework/export, Swift bridge, platform adapters, both hosts |
| Compose Multiplatform shared UI | Compose expertise and shared UI outweigh native-view divergence | common preview; desktop JVM Compose Hot Reload as a sandbox | each claimed Android or Apple build/run; desktop is not mobile proof |
| Flutter | one Dart UI/domain tree and consistent custom rendering are primary | stateful Hot Reload, then Hot Restart | Kotlin/Java/Swift/Objective-C, plugins, manifests, entitlements, runner config |
| React Native with an Expo development build | React/TypeScript ownership and over-the-air JS iteration are primary | Metro Fast Refresh in the installed development build | native modules, config plugins, app config, SDK upgrades, claimed Android/iOS projects |

The target platform and stack decision are independent. An Apple-only product may
choose Expo/React Native, Flutter, Kotlin Multiplatform, or another portable
stack. That choice does not create Android product scope; it creates only the
source, generated-host, native-integration, and Apple runtime boundaries needed
for the declared Apple target.

Do not choose a framework from hot-reload speed alone. Record native API depth,
UI fidelity, accessibility, performance, app size, offline/data needs, team
skills, dependency health, migration cost, supported targets, testing, signing,
and long-term escape paths.

For a new Android-only app without stronger project authority, Kotlin, Jetpack
Compose, Gradle, and project-native Android architecture are the default
candidate. “Cross-platform” is never automatic permission to rewrite a healthy
native app, and “Apple app” is never automatic permission to rewrite a healthy
Expo/Flutter/KMP app in SwiftUI.

Current source anchors:

- Android Compose Preview and Live Edit: <https://developer.android.com/develop/ui/compose/tooling/iterative-development>
- Android Apply Changes: <https://developer.android.com/studio/run#apply-changes>
- Kotlin Multiplatform and Compose Hot Reload: <https://kotlinlang.org/docs/multiplatform/compose-hot-reload.html>
- Flutter Hot Reload: <https://docs.flutter.dev/tools/hot-reload>
- React Native Fast Refresh: <https://reactnative.dev/docs/fast-refresh>
- Expo development builds and native rebuild boundary: <https://docs.expo.dev/develop/development-builds/introduction/>

## Architecture Boundaries

Keep responsibilities independently testable and replaceable:

- **domain/application core** owns deterministic rules and use cases without UI toolkit, Android `Context`, UIKit, or provider globals;
- **contracts/models** own versioned cross-boundary data, errors, serialization, and compatibility;
- **data layer** owns repositories, cache/database adapters, migrations, offline behavior, and recovery;
- **platform capability ports** declare notifications, purchases, camera, files, location, sharing, background work, biometrics, and secure storage needs;
- **Android host/adapters** own Activities, Services, receivers, Compose/Views, lifecycle, manifest, permissions, Play APIs, and Android implementations when Android is claimed;
- **Apple host/adapters** own app lifecycle, SwiftUI/UIKit/AppKit or generated native hosts, entitlements, privacy manifests, frameworks, and Apple implementations;
- **shared UI**, when chosen, owns presentation state and portable rendering only where the target contract is genuinely shared;
- **native bridges/plugins** own Kotlin/Swift/Objective-C/Java interop, code generation, threading, lifecycle, and version compatibility;
- **build/distribution configuration** owns variants/flavors, schemes/configurations, bundle/application IDs, signing selection, versions, candidate outputs, and store metadata boundaries.

Use explicit interfaces for platform services. Keep generated `android/`, `ios/`,
bindings, or framework outputs generated when the chosen toolchain owns them; if
the project checks them in and edits them, record that authority and regeneration
contract.

## Truthful Fast-Feedback Model

| Changed boundary | Inner-loop lane | State expectation | Required escalation |
| --- | --- | --- | --- |
| isolated Android composable | Compose Preview / multipreview | fixture state only | run on emulator/device for navigation, lifecycle, input, accessibility, or platform APIs |
| supported Android composable function body | Live Edit on API 30+ debug target | first edit may reset state; later state may survive | full Run for unsupported signature/class/build changes, debugger, performance, or stale result |
| supported Android method/resource body | Apply Code Changes or Apply Changes on API 26+ debug target | activity/app restart varies | full Run when Android Studio rejects or lifecycle initialization must rerun |
| KMP common domain/data | common focused tests/watch | no platform UI proof | compile/test every claimed consumer; run targets when behavior crosses adapters |
| Compose Multiplatform common UI | common preview or desktop JVM Compose Hot Reload | desktop sandbox state may survive | each claimed mobile platform run before acceptance |
| Flutter Dart UI/domain | Hot Reload | state survives; `main()` and `initState()` do not rerun | Hot Restart for initialization/state; full restart for native code/config/plugins |
| React Native/Expo JS/TS UI/domain | Fast Refresh through Metro in an installed development build | safe function-component state may survive | full reload for module graph/state; rebuild claimed development clients for native/config changes |
| manifest, entitlement, native plugin/module, dependency, build config | no honest hot lane | assume installed binary contract changed | rebuild and reinstall each affected claimed platform host |
| migration, cold start, process death, deep link, notification, background work | focused tests may shorten setup | preserved hot state is invalid evidence | cold launch and lifecycle/device scenario on each affected claimed platform |

The project owns latency budgets. Measure at least the active lane from file save
to a visible version marker, record warm/cold conditions, and keep tool-launch
time separate from incremental compile time. Investigate regressions rather than
claiming an undocumented “instant” result.

## Android Inner Loop

Use the narrowest lane that reaches the change:

1. Preview isolated composables with representative light/dark, locale, font scale, screen size, state, and error/loading data.
2. Deploy one debug build to the project's profiled persistent AVD or an
   explicitly selected physical-device lane, then use Live Edit for supported
   Compose body changes. A disposable AVD remains task-scoped to the clean,
   destructive, identity-sensitive, or parallel-worker reasons authorized by
   the profile.
3. Use Apply Code Changes or Apply Changes when a supported non-Preview change needs the running app; accept Android Studio's full-run fallback.
4. Perform a full incremental Run after signatures, classes, resources that fail Apply Changes, dependency/build configuration, manifest, permission, native initialization, or debugger-sensitive changes.
5. Use clean builds only to diagnose cache/generated-state defects or to produce reproducible candidate evidence. A clean build is not the per-save loop.

Before deployment or evidence, follow `android-emulator-handoff.md`: prove the
exact serial-to-AVD mapping, hold the project/task lease, audit third-party
packages, and prevent connected-device commands from fanning out to another
project. Verify the visible marker, current Activity/process identity, Logcat
errors, and the exact installed application ID/variant. Live Edit is
active-development tooling and does not apply build-file bytecode
transformations; never use it for performance evidence.

## Apple And Cross-Platform Loop

Use the stack's real inner loop for portable UI/domain changes. Route Apple
native-host changes and Apple Simulator/device ownership through
`ios-live-preview-ui-iteration.md` and any specialist rules it selects when
applicable. Then coordinate the affected boundary:

- paired-native changes require independent Android and Apple implementation evidence when both are claimed;
- KMP common changes require common tests plus compilation of all claimed platform source sets and the Swift/Kotlin bridge where present;
- Compose Hot Reload is currently a desktop JVM sandbox, even when the same composable is shared with mobile;
- Flutter Hot Reload and React Native Fast Refresh prove portable UI behavior only inside the running target that produced the evidence;
- an Expo development build is a versioned native contract. JavaScript-only edits can reuse it; native libraries, app config, or SDK changes require regeneration/rebuild and a compatible runtime version;
- Apple-only Expo/Flutter/KMP projects still require Apple target build, native integration, Simulator/device, accessibility, lifecycle, entitlement/privacy, and packaging evidence for the claims in scope;
- platform divergence belongs in explicit adapters, source sets, target files, or plugins with allow/deny and unavailable behavior tests.

For every feature shared across claimed targets, maintain a parity row:
requirement, shared implementation, target behavior, deliberate divergence, and
evidence. “Same source” is not parity evidence. For an Apple-only product, do not
manufacture an Android parity row; record Android as `not-in-scope`.

## Verification Ladder

Run the smallest truthful layer first:

1. **Per save**: selected Preview/Live Edit/Hot Reload/Fast Refresh lane with a visible version marker.
2. **Focused contracts**: domain, reducer/view-model, repository, serialization, migration, adapter, plugin/bridge, and denial/failure tests.
3. **Affected platform build**: every claimed target/module/scheme or framework export; include generated-code checks where applicable.
4. **Platform UI/runtime**: affected route on an owned emulator/Simulator/device for every claimed target, including accessibility and adaptive layout relevant to the change.
5. **Target journey**: cold start, navigation/deep link, offline/recovery, permission denial, persistence/migration, background/foreground, process death, and platform-specific capability behavior.
6. **Candidate audit**: release-mode builds, exact identifiers/versions, signing inputs, permissions/entitlements/privacy declarations, package contents, symbols/source maps, dependency/license policy, and exact-candidate smoke.
7. **Provider/device/release**: Play Console, App Store Connect, tester distribution, review, publication, and physical-device matrices only under their own authority and with provider readback.

Local debug success does not prove release optimization, minification, tree
shaking, native symbol availability, ABI/architecture coverage, signing, store
policy, or exact uploaded candidate behavior.

## Security, Privacy, Data, And Lifecycle

Material Android or Apple build, emulator/Simulator, lifecycle, permission,
bridge, and parity failures use `debug-root-cause.md` and the same project
Debug experience library. Search before changing code, tag the exact platform,
stack, toolchain, variant/application identity, and device lane, then preserve
recurrences and changed-remedy counterexamples instead of flattening them into
one cross-platform explanation.

- request least privilege independently on Android and Apple; verify allow, deny, limited, revoked, and unavailable states;
- keep secrets behind a server-owned authenticated boundary and never ship provider private keys in any app bundle;
- version local schemas and cross-platform serialization; test upgrade, downgrade/forward incompatibility policy, interrupted migration, and recovery on disposable data;
- test cold launch and process recreation because hot feedback intentionally preserves or bypasses state;
- keep analytics, identifiers, diagnostics, purchases, notifications, background work, and external requests aligned with each platform's declarations and product privacy authority;
- do not copy signing materials into the repository or generated platform directories.

## Candidate And External-Write Boundary

Debug builds, local release-mode builds, unsigned archives, APK/AAB/IPA
inspection, and local simulator/emulator smoke are local evidence. Signing
identities, developer portals, Play Console, App Store Connect,
TestFlight/internal testing, upload, review, rollout, and publication are
external or credential-bound mutations. Perform only an explicitly authorized
action and read back the exact provider state afterward.

## Acceptance Matrix

| Boundary | Passing evidence |
| --- | --- |
| Baseline | exact commit, protected work, toolchain/device inventory, native commands, target matrix, and independent stack declaration |
| Stack decision | documented sharing model, target/stack separation, tradeoffs, generated-source authority, and exit path |
| Architecture | independent domain/data, explicit platform ports, thin hosts/bridges, versioned contracts |
| Android fast loop | real Preview/Live Edit/Apply/Run lane selected by change type with visible marker and measured latency when Android is in scope |
| Android runtime | valid one-project AVD profile and exact lease; serial-to-AVD and package-isolation readback; exact application ID/variant and affected lifecycle, permission, and adaptive UI evidence when Android is claimed |
| Apple fast loop | project-stack preview/hot lane plus Apple target/Simulator lane with exact generated/native host identity |
| Shared code | focused common tests plus compilation of every claimed platform consumer |
| Flutter/RN/Expo | hot lane proven only for portable code in the running target; native/config changes rebuild affected claimed development clients |
| Platform parity | every multi-target row shows behavior, deliberate divergence, and target-bound evidence; unclaimed targets remain `not-in-scope` |
| Data/lifecycle | cold start, process recreation, migration, offline/failure, and recovery evidence where affected |
| Candidate | release-mode artifacts, identifiers, versions, permissions/entitlements, privacy, contents, and exact-candidate smoke |
| External state | provider/device/store evidence only after explicit authorization; otherwise `not-authorized` or `unrun` |

Last updated: 2026-08-23
