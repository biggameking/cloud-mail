---
description: Candidate-bound iPhone and iPad compatibility, bootstrap, unattended execution, evidence, and downstream receipt workflow.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# iOS Physical-Device Testing

Use this workflow when an iOS or iPadOS task requires real-device proof. It is
an independent capability: project full audits, TestFlight release control, and
Apple Launch consume its narrow receipt instead of duplicating device setup,
automation, compatibility, or evidence rules.

Apply `docs/apple-verification-stages.md` first. This workflow is not an early
development prerequisite: source/host/build evidence does not discover a phone,
and an operable core Demo normally uses Simulator. Named hardware feasibility,
device defects or explicit user requests may justify a small earlier window.
Device-ready UI/platform work may offload runtime to a phone, while compilation
and active controller costs remain in the Mac resource scheduler.

## Authority And Completion Boundary

- This workflow owns device compatibility, one-time bootstrap, the selected
  execution lane, session evidence, and the physical-device receipt.
- `apple-testflight-release-control.md` owns TestFlight Build state and QA
  promotion. It may import a passed exact-Build receipt.
- `apple-app-store-launch.md` owns G8 and consumes the receipt's runtime
  evidence/device-check adapter.
- A project full audit consumes only
  `full-audit-external-gate`; it does not copy this workflow.
- Passing Simulator tests, a successful archive, an installed app, or a visible
  mirrored screen is not physical-device acceptance.
- `devicectl` install/launch success is transport and smoke evidence only. A
  physical UI claim requires a passing interaction or dynamic observation on
  the exact declared physical runtime. If XCTest automation times out or the
  target runtime cannot be observed, record `not_observed` with the blocker;
  never promote simulator evidence, install output, or an Agent statement to a
  physical-device pass.

Done means the requested receipt stage passes. `candidate` additionally means
the exact TestFlight Build identity and every applicable test result pass. It
does not authorize upload, App Review submission, or public release.

## Inputs By Receipt Stage

Compatibility/session readiness requires platform, product/device support and
the selected lane/bootstrap evidence. A plain `session` pass is readiness,
not proof that a product interaction passed.

Development XCTest or on-phone manual runtime sessions use
`templates/ops/ios-physical-device-testing/development-session.example.json`.
Its `development` block binds source revision plus source-snapshot SHA-256,
App-artifact SHA-256, scheme, canonical bundle ID, version and Build. Actual
tests, evidence, completion time and outcome must pass. No Apple Build ID or
uploaded IPA is required. Audit at `--stage session`: `proofScope` is
`development-runtime`, with no distributed-candidate consumer adapters.

The complete candidate identity below is required only for an exact distributed
TestFlight candidate, audited at `--stage candidate`:

- Repository-relative receipt path under
  `docs/testflight/device-sessions/`.
- Exact candidate ID, marketing version, Build number, full source commit,
  Apple Build ID, IPA SHA-256, bundle ID, team ID, and distribution lane.
- Product deployment target and required iPhone/iPad device classes.
- A logical device reference, model, device class, OS version, connection, and
  personal-data classification. Never store UDID, serial number, passcode,
  password, or tester email in the receipt.
- Current official Xcode on-device, TestFlight, and—when used—iPhone Mirroring
  OS floors with source URL and check time.
- One development lane (`xctest` or `development-manual`) or distributed
  lane (`testflight-mirroring` or `testflight-manual`). The candidate stage
  accepts only the distributed lanes.

Pass the physical UDID only to the runtime command. Keep it out of durable
project evidence.

## Compatibility Gate

Before reserving a device, compare its installed OS with:

1. the product deployment target;
2. the current Xcode on-device support floor for development installs/tests;
3. the current TestFlight requirement for a TestFlight session;
4. the current iPhone Mirroring requirement when mirroring is selected.

Use primary Apple sources and record the check time. Do not infer support from
CPU speed, cable recognition, or the fact that an older app once launched.

Reference snapshot checked on 2026-07-30:

- iPhone 6 Plus tops out at iOS 12.5.7;
- current TestFlight requires iOS 16 or later;
- Xcode 26.6 supports on-device debugging on iOS 15 or later;
- iPhone Mirroring requires iOS 18 or later.

Therefore iPhone 6 Plus is not an eligible device for the current shared
workflow. Compatibility is the hard blocker before performance is measured.
Prefer an iPhone 11 or iPhone SE (2nd generation) or newer for a reusable test
device, then still evaluate the exact product deployment target.

## Select One Session Lane

| Lane | Phone lock policy | Mirroring | Primary use |
| --- | --- | --- | --- |
| `xctest` | Keep unlocked for the bounded XCTest window. | `not-applicable`; never use mirroring as the automation control plane. | Repeatable `xcodebuild` unit, integration, and UI tests on an exact physical UDID. |
| `development-manual` | User controlled; unlock while interacting. | `not-applicable`. | Observe a source/artifact-bound development App directly on the phone after the existing install gate. |
| `testflight-mirroring` | Keep the phone locked as required by iPhone Mirroring. | Set the reviewed mirroring authentication preference to `Authenticate Automatically`. | Manual or UI-driven TestFlight checks using the already paired Mac. |
| `testflight-manual` | User controlled; unlock while interacting. | `not-applicable`. | Human observations of the exact TestFlight Build directly on the phone; no running Mac, Developer Mode, or mirroring requirement. |

Keep one lane per receipt and close it before changing lanes. Manual lanes set
`unattendedRequested: false`, `macSleepPolicy: "not-required"`,
`phoneLockPolicy: "user-controlled"`, and `mirroringAuth: "not-applicable"`.
They require actual recorded scenario results, never assumed agent observations.
Development manual testing retains installation compatibility and bootstrap
proof; TestFlight manual testing needs TestFlight support/installation proof,
not an Xcode toolchain support record. Unattended XCTest and mirroring retain
their bounded Mac/client, lock and authentication requirements.

## Exact Target Selection And Mirroring Safety

Before opening a mirrored window, sending input, installing, launching,
capturing, or recording, resolve the project-owned target policy to one exact
physical device. The logical reference, device name, marketing model/product
type, and runtime identifier must agree. Never select the first, connected,
focused, or already-mirrored device, and never silently substitute another
iPhone for a project default.

macOS iPhone Mirroring restores its last target and may auto-connect before an
identity can be selected. It is therefore not a safe device selector. A
`testflight-mirroring` session may observe only the exact device already
resolved by the project preflight; if the mirrored surface cannot prove the
allowlisted identity before connection, stop before opening it or sending
input. Cancelling a mirroring session ends that session but does not reset the
macOS remembered target. Use `devicectl` and the project-owned preflight for
selection; mirrored pixels are observation evidence, never target identity.

## Development App Installation Invariant

For a Development, Debug, or locally built test `.app`, keep at most one
formal product App on the exact physical UDID. The Bundle ID is the stable
identity: install the new build with that same canonical ID so `devicectl`
replaces the existing App. Do not encode a version, timestamp, branch, or task
ID into a second formal Bundle ID.

When this path uses a physical device, the package gate below takes precedence
over any shorter UI-preview or test-install shortcut.

For a changed local candidate on a persistent physical device, assign a fresh
`CFBundleVersion`/Build number. Do not reuse the previous number for a rebuilt
candidate: the number is the machine-readable identity used to distinguish the
artifact that was reviewed from an older package that may still be installed.
The stable product identity remains the canonical Bundle ID; the fresh Build
number does not authorize a second App or an app-data reset.

### Candidate Package And Persisted-Data Gate

Before installing any locally built `.app` onto a persistent physical device,
complete this gate against the exact candidate and exact device:

0. Resolve the project-owned physical-device profile before inspecting or
   mutating a phone:

   ```bash
   node devrules/scripts/ios-physical-device-profile.mjs \
     --repo <repo> --udid <runtime-only-physical-udid> \
     --verification-context <criterion-bound-device-context.json> \
     --require-exact-destination --json
   ```

   The profile contains one preferred iPhone model/product type, not a
   machine-local UDID. The helper resolves the current runtime identifier from
   `devicectl`; the preferred device wins whenever it is connected and
   unambiguous. Legacy selection can choose an available physical fallback and
   then Simulator. Stage-aware required hardware remains deferred if no eligible
   phone exists; equivalent UI resource-offload checks may use Simulator. A
   non-preferred target is never chosen while the preferred device is available;
   an explicit `--allow-nonpreferred-device` remains available for a deliberate
   override. The Simulator fallback performs no phone inspection or mutation.
   A changed destination fails the exact-destination preflight: regenerate the
   plan before running its later physical commands. The managed installer also
   resolves its own selection before lock-state, inventory, install or launch.

1. Resolve the candidate from the task-owned source and build root. Record the
   source revision, scheme, artifact path, effective `CFBundleIdentifier`,
   `CFBundleShortVersionString`, and `CFBundleVersion`. For a changed local
   candidate, the Build number must be fresh relative to the prior physical
   attempt. Do not infer that a package is newer or compatible from its build
   number, marketing version, timestamp, or successful compilation alone.
2. Read the persisted-data/schema version from the product's owning contract
   (for example `Workspace.currentVersion`) and compare it with the highest
   version the candidate can read. The candidate must support the existing
   data version. If the candidate is older, stop; never raise a version
   constant, bypass a protection screen, export/reset/erase the workspace, or
   reinstall an older package to force it open. Do not copy private workspace
   contents merely to perform this check.
3. Verify that the selected scheme produces the canonical formal App bundle
   declared by the project profile. An Automation or UI-test bundle is a
   distinct test artifact, not the product; it must not replace or be
   mistaken for the formal App. Install test bundles only for an explicitly
   scoped test on an isolated or coordinated destination, and do not leave
   them on a persistent manual-acceptance device.
4. Inspect the exact device inventory and active build/install/test owners
   before mutation. If another task can mutate the same physical device,
   pause this install rather than racing it or terminating the other owner.
5. Run the repository install helper's dry-run first and require a plan that
   targets the canonical bundle, preserves App data, and removes only known
   legacy aliases. Apply only that reviewed plan:

   ```bash
   devrules apple app install --repo <repo> \
     --destination physical --udid <exact-udid> --app <built-app>.app \
     --dry-run --json
   devrules apple app install --repo <repo> \
     --destination physical --udid <exact-udid> --app <built-app>.app \
     --apply --launch-after-install --json
   ```

6. The physical apply command above launches the canonical bundle through its
   normal no-argument path as part of the same handoff. Physical installs now
   default to this immediate launch; `--launch-after-install` is kept in the
   documented command to make the intent explicit. The helper reads the exact
   physical lock state before installation, immediately after installation, and
   after foreground launch. It blocks when the state is unavailable or reports
   `passcodeRequired: true` / `unlockedSinceBoot: false`, instead of allowing a
   later XCTest timeout to masquerade as a resource or test failure. For a
   UI-test or capture session that needs a test-only startup flag, add
   `--launch-arguments '["--uitesting"]'`; never leave an unbounded gap between
   installation and foreground launch. Verify that the existing workspace opens and remains
   alive beyond the prior failure window, then take one fresh device-app
   inventory. For a physical device, that inventory must contain exactly one
   canonical Bundle ID and report a `bundleVersion` equal to the candidate's
   `CFBundleVersion`; record both identities in the session evidence. Missing
   or mismatched build identity is an unverified install, even when the
   `devicectl` install command exits successfully. A protection screen, startup
   failure, first-run workspace, or unexpected Automation/test bundle leaves
   the install unverified; stop and diagnose the candidate instead of claiming
   completion.

Before installation, inspect the exact device through the managed helper. It
uses `devicectl device info apps` first, removes only old aliases listed in the
project profile, installs the canonical `.app`, and verifies one canonical App:

```bash
devrules apple app install --repo <repository-root> \
  --destination physical --udid <runtime-only-physical-udid> \
  --app <built-app>.app --dry-run
devrules apple app install --repo <repository-root> \
  --destination physical --udid <runtime-only-physical-udid> \
  --app <built-app>.app --apply --launch-after-install
```

The helper installs or replaces the canonical App before removing a known
legacy alias, never uninstalls the canonical Bundle ID, and never blocks or
removes an unrelated physical-device App by display name or Bundle ID.
If the phone is locked, Developer Mode is unavailable, or the inventory cannot
be read, stop with a blocked result and complete the human bootstrap. This
development rule is separate from TestFlight: TestFlight updates use the
reviewed distribution Build and must still use one stable product Bundle ID.

## One-Time Human Bootstrap

Prepare only the selected lane's prerequisites in a bounded user-presence window:

1. Update to a supported OS and connect by stable USB power when practical.
2. For development installation, unlock and complete `Trust This Computer`.
3. For development lanes, enable Developer Mode. Complete the required reboot,
   confirmation, passcode entry, and first unlock.
4. For the TestFlight lane, install TestFlight, sign in with the intended
   internal tester, and confirm the exact Build is available.
5. Only for `testflight-mirroring`, pair iPhone Mirroring once. In its settings choose
   `Authenticate Automatically` when the user accepts that security tradeoff.
   Record only the setting name and proof, never the Mac password.
6. On a dedicated non-personal test phone, a bounded test window may use
   `Auto-Lock: Never`. Do not change that setting unattended or make it a
   permanent policy for a personal phone.
7. For the `xctest` lane, turn on Settings > Developer > `Enable UI
   Automation` once. iOS still asks for the device passcode (`Enter iPhone
   passcode for XCTest`) on the first UI test after a reboot or after the
   authorization lapses, typically when the phone locked. xcodebuild reports
   this only as `Timed out while enabling automation mode`. Treat that error as
   `awaiting-user-presence`: ask the owner once to enter the passcode on the
   phone and keep it unlocked, then rerun. Retrying without the passcode, or
   diagnosing tunnels and runners, does not clear it.

Every bootstrap item is `passed`, `not-applicable`,
`awaiting-user-presence`, or `blocked`. Under the attempt contract in
`rules/workflow-management.md`, `awaiting-user-presence` stops that attempt,
not the parent task or its independent work: do not poll, repeatedly relaunch, or attempt to bypass the
prompt.

`Authenticate Automatically` removes repeated mirroring authentication after
the initial Mac-password confirmation. It does not bypass a locked Mac, a
reboot/login boundary, device passcode, Trust, Developer Mode, or first unlock.

## Unattended Execution Contract

- This section applies to `xctest` and `testflight-mirroring`. On-phone manual
  observation releases finished Mac build/install clients; no continuous Mac
  connection, caffeinate or all-day phone unlock is required for the observation.
- Prepare the human gates once, then start a bounded session.
- Use process-bounded `caffeinate -i -- <command>` to prevent idle sleep only
  while the owned command runs. Never disable or bypass macOS lock-screen
  security.
- Keep the Mac logged in and unlocked for UI-driven automation. A locked Mac is
  an explicit human-presence blocker, not a retry condition.
- Direct XCTest uses the exact physical destination and the stable project
  DerivedData cache selected by `ios-xcode-verification.md`:

```bash
node devrules/scripts/xcode-verification-plan.mjs \
  --project App.xcodeproj --scheme App \
  --destination physical --udid <runtime-only-physical-udid> \
  --verification-context <criterion-bound-device-context.json> \
  --project-id <project> --task-id <task> --attempt-key <attempt> \
  --tier focused --only-testing AppTests/FeatureTests
```

- The generated preflight uses `devicectl` JSON output. Review device
  availability and identity before starting Xcode.
- Follow the same `ios-heavy` lease, task-artifact, progress-observation, and
  one-finalizer rules as `ios-xcode-verification.md`.

### Driving The Installed Distributed Build

To exercise the exact TestFlight or App Store build already on the phone
(for example for an App Review recording), do not let XCTest install the
development app over it. Build the UI test runner with `build-for-testing`,
then copy the `.xctestrun`, keep only the UI test target, drop the app from
`DependentProductPaths`, and point `UITargetAppPath` at the runner itself.
In the test, use `XCUIApplication(bundleIdentifier:)` with the product bundle
ID and pass language launch arguments (`-AppleLanguages (en)` and the app's own
language default) instead of changing device settings. Read the installed
version back with `devicectl device info apps` before and after the run.

### Physical Screen Capture

For a wired phone, QuickTime Player's movie recording with the phone selected
as the camera source records the physical screen. Drive it with AppleScript
(`new movie recording`, `start`, `stop`, `save … in` a path QuickTime can write,
such as `~/Movies`). Its default source can be a Mac or Continuity camera:
verify the preview shows the phone screen before starting, and never record a
room camera. A task-built AVFoundation recorder usually lacks the host's
camera permission and fails with `Cannot Record`; use QuickTime rather than
requesting a new privacy grant. `devicectl … screen-record` is not a supported
path on current runtimes.

## Session Finalization And Finder Recovery

A physical-device session owns the Xcode and device-service clients it starts,
not the phone's pairing record or Finder's global device-discovery state.

1. Stop the task-owned `xcodebuild`, test runner, install/log/stream clients,
   and other device helpers before releasing the `ios-heavy` lane and task
   artifact from the same finalizer. Do not leave a client running merely
   because Xcode's window closed or the test command returned.
2. After the clients exit, take one fresh `devicectl` or `xcdevice` inventory
   and compare the exact runtime-only physical identifier. Finder sidebar row
   count is presentation evidence, not device-count or mount evidence.
3. Before treating a Finder row as a disk, inspect `diskutil list`, `mount`,
   and `/Volumes`. A repeated iPhone row with no disk identifier and no volume
   path is an AMP/Finder device-discovery registration, not several mounted
   development disks. `/System/Volumes/Update`, CoreSimulator runtime volumes,
   developer disk images, and toolchain cryptex volumes are system- or
   developer-managed resources; never eject or force-unmount them to clear a
   Finder device row.
4. When the user asks to disconnect or eject the phone, attempt Finder eject
   once after the session clients are idle. If Finder reports
   `NSOSStatusErrorDomain Code=1119`, `Device not found`, or continues to show
   duplicate rows while the authoritative inventory contains one device,
   classify the extra rows as stale discovery state. Recheck that no Xcode
   build/test, Finder sync/backup/import, install, log, stream, or other
   device-transfer owner is active, then terminate and relaunch only the exact
   current Finder process and inspect the sidebar again. Escalate to refreshing
   the exact current-user `AMPDeviceDiscoveryAgent` only when Finder refresh
   does not converge and the same idle-owner preflight still passes.
5. Never use `devicectl unpair`, erase pairing records, kill system-wide device
   services, or force-unmount unrelated volumes as session cleanup. A valid
   cable-connected phone may reappear once after Finder refresh; physical
   cable removal is the non-destructive way to require it to remain absent.

Finder or AMP refresh is request-scoped recovery, not an automatic test
finalizer. Preserve unrelated Finder windows and active device transfers, and
report when a physical disconnect still requires the user to remove the cable.

## Receipt And Consumers

Start from
`templates/ops/ios-physical-device-testing/receipt.example.json`. Store the
reviewed project receipt at:

```text
docs/testflight/device-sessions/<candidate>-<lane>-<logical-device>.json
```

Audit progressively:

```bash
devrules apple physical-device audit \
  --repo <repo> --receipt <repo-relative-receipt> \
  --stage compatibility --json

devrules apple physical-device audit \
  --repo <repo> --receipt <repo-relative-receipt> \
  --stage session --json

devrules apple physical-device audit \
  --repo <repo> --receipt <repo-relative-receipt> \
  --stage candidate --json
```

A passed `candidate` audit returns three narrow adapters:

- `consumers.testFlightQa` for the existing TestFlight QA state machine;
- `consumers.appleLaunch` for G8 `runtime.deviceChecks` plus one
  `device-runtime` evidence record;
- `consumers.fullAudit` for a project-local external-gate registry.

Only `testflight-mirroring` and `testflight-manual` may pass `candidate`: they
test the app installed from the exact distributed TestFlight Build. Development
lanes use a locally built App and therefore stop at `session`; they provide
development or
full-audit-progress hardware evidence but cannot close the candidate external
gate or prove the uploaded IPA.

Import a receipt directly into TestFlight QA:

```bash
devrules apple testflight record-qa \
  --repo <repo> --receipt <repo-relative-receipt>
devrules apple testflight record-qa \
  --repo <repo> --receipt <repo-relative-receipt> --apply
```

The import fails closed if candidate ID, platform, version, Build, source
commit, Apple Build ID, IPA hash, distribution, bundle ID, or team ID differs
from the managed TestFlight Build. The legacy reviewed `--input` JSON remains
available for non-receipt migrations.

## Failure Boundaries

- Unsupported OS blocks at `compatibility`; do not spend time tuning
  performance or automation on that device.
- A human prompt blocks only the current device lane. Simulator, code, static,
  archive, and provider-independent evidence may continue.
- A TestFlight Build replacement invalidates the old receipt for candidate QA.
- A physical install whose post-install Bundle ID, `bundleVersion`, or startup
  observation does not match the candidate is `not_observed`, even when the
  install command returned success; re-read the exact device before any retry.
- Direct XCTest cannot be promoted to candidate evidence merely because its
  version and Build settings match the TestFlight record; the installed binary
  provenance is different.
- A failed or blocked test remains a real QA result. Do not convert it to
  `not-applicable` unless scope and evidence justify that status.
- Do not treat iPhone Mirroring pixels, an install event, or a successful
  `devicectl` lookup as proof that the product scenario passed.
