---
description: Risk-tiered iOS/Xcode verification that reuses one build-for-testing across focused Simulator or physical-device test runs.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# iOS/Xcode Verification

Use this workflow for local Xcode builds or tests when the task changes Swift,
Objective-C, Metal, app resources, Xcode project settings, or iOS UI behavior.

## Select Evidence Before A Device

Apply `docs/apple-verification-stages.md` first. Use
`verification-plan.mjs --apple-context <criterion-bound-json>` to select the
smallest sufficient environment. Foundation logic uses an existing compatible
host test target; iOS-hosted tests and operable UI normally use Simulator.
Unknown runtime support is a deferred fact, not permission to omit logic tests.
Only named hardware/device defects, explicit user requests, or device-ready
UI/platform offload enter a bounded physical session. A connected phone or late
product milestone never escalates a pure logic edit by itself.

For compilation without a runtime, use `--destination generic-simulator`,
`--tier focused|broad` and task/attempt identity, without UDID or test filters.
It emits one heavy-run incremental `build`, no boot, install or test commands.
Pass `--verification-context <json>` for new stage-aware plans; mismatched
evidence and destination fail before execution. Existing explicit callers
remain compatible while they migrate to criterion-bound context.

Read-only planning has no device/distribution execution obligations. A missing
phone or GUI pauses only dependent checks, not independent work.

## Required Inputs

- Exact `.xcodeproj` or `.xcworkspace`, scheme, destination kind
  (`simulator`, `physical`, or compile-only `generic-simulator`), and a UDID
  only for runtime tests.
- Stable project ID, task ID, and progress-convergence attempt key for every
  focused or broad lane.
- When the verification context supplies `criterionRef`, generated
  `heavy-run` commands use it as the bounded retry scope so independent
  acceptance criteria in one task do not consume each other's retry budget.
  Plans without a criterion reference retain the task ID as their scope. This
  changes only which attempts share the existing limit; it does not add retry
  attempts or infer a diagnosed retry reason.
- An optional `--retry-reason <one-line-diagnosis>` is forwarded to every
  generated `heavy-run`. After the default three failed attempts, provide it
  only after a fresh process, lane, and cache-owner readback identifies a
  task-owned cause and the next attempt has a concrete recovery step. A reason
  does not bypass live capacity, process ownership, the reusable-cache lease,
  or the bounded diagnosed-retry limit. Keep the same retry scope, use a fresh
  attempt key/result bundle, and stop retrying when the evidence has not
  changed.
- The project-owned stable DerivedData path
  `<repo>/.build/devrules/xcode-derived-data`.
- A stable cache identity (`xcode-derived-data`) and a separate evidence path
  for each keyed build/test attempt. Task IDs, attempt keys, UUIDs, and
  timestamps may identify evidence, but must never identify a reusable cache.
- A registered project-cache writer lease, non-zero evidence-based run budget and
  recovery reserve, and one
  cleanup finalizer for DerivedData plus cloned packages/build output and any
  XCTest test-runner device clones the run created under
  `~/Library/Developer/XCTestDevices`. Those clones are task-owned ephemeral
  evidence surfaces, never reusable caches; the finalizer removes only the
  clones this run created and leaves foreign or leased devices untouched.
- Verification tier from `verification-plan.mjs` or explicit risk judgment.
- Focused test identifiers for a focused runtime test (not a compile-only run).
- A valid `devrules/memory/ios-simulator-device-profile.json` when a persistent
  project Simulator is used.
- A canonical product Bundle ID and single-App replacement policy. The formal
  App must keep one stable Bundle ID across development builds; UI-test
  runners, widgets, and extensions may remain separate secondary bundles.

For runtime tests, never target `booted` or a generic device name. For Simulator work, follow
`rules/ios-simulator-ownership.md` before mutating a device or running UI tests.
For a physical destination, also follow
`ios-physical-device-testing.md`; pass the physical UDID only to runtime tools,
not to durable project evidence.
Before any physical-device lock-state, inventory, install, or Xcode execution,
run the project-local `ios-physical-device-profile.mjs` resolver only after the
evidence decision selects physical work. Pass the same `--verification-context`
so nonphysical decisions return before discovery. It identifies
the current runtime device from `devicectl` using the project’s preferred model
and product type. The preferred device wins when connected. Required hardware
evidence without an eligible phone stays deferred; equivalent resource-offload
UI/platform work may fall back to Simulator. Legacy explicit callers retain
their configured fallback policy. A non-preferred target is not selected while the preferred
device is available and requires an explicit override when requested directly.
The Simulator fallback does not inspect, install to, or launch anything on a
phone. Generated physical preflight requires the resolved UDID to equal its
planned UDID; a mismatch stops the plan and requires regeneration before any
later physical command.
When a test signs in, reuses an authenticated session, exercises iCloud,
CloudKit, Sign in with Apple, or StoreKit sandbox identity, also follow
`ios-simulator-authentication-state.md`. Authentication-sensitive work requires
a managed schema-v2 or schema-v3 profile; a legacy profile remains sufficient for unrelated
build and test work.
Only when the decision selects Simulator runtime work, ensure its missing exact
Development destination without asking for redundant permission, then validate
the profile before the first persistent-device mutation. Source/host/compile-only
work does not run these commands:

```bash
node devrules/scripts/ios-simulator-profile.mjs ensure --repo . --apply --json
node devrules/scripts/ios-simulator-profile.mjs \
  --profile devrules/memory/ios-simulator-device-profile.json
```

## Cache and evidence identities

- `xcode-derived-data` is the reusable project cache. Keep its path stable for
  the project and cache key; reuse it for `build-for-testing`, retries, and
  every `test-without-building` suite. Do not append a task ID, attempt key,
  UUID, timestamp, or `/tmp` directory to make a run appear isolated.
- If a prior task exits before releasing the writer lease, the next exact cache
  claim may transfer the lease after the recorded owner is proven absent, its
  heartbeat is cold for the configured TTL plus owner-exit grace, and fresh
  process evidence rules out a writer for this project. The transfer preserves
  the cache path and contents; ambiguous process evidence remains blocked. It
  also applies under the default `release-only` cleanup policy: the separate
  14-day artifact-retirement rule does not delay a proven lease transfer.
  After a macOS reboot, an exact reusable-cache claim may also refresh a
  re-numbered root device ID only when the root path, inode, and birth time are
  unchanged and the recorded writer is proven to predate the boot and be
  absent. Active stale leases still require the full TTL, owner-exit grace, and
  writer-inventory checks; see `rules/device-resource-safety.md` for the full
  recovery conditions. This preserves the existing cache and does not authorize
  cleanup.
- A changed toolchain/SDK, scheme/configuration, destination family, or
  resolved package graph may require a rebuild. If it needs a second cache,
  enumerate a stable variant in `devrules/memory/build-cache-profile.json` and
  keep its name independent of the current task. Do not create a fresh clean
  tree for an ordinary retry.
- When a checkout has no `.build/devrules` parent yet, the exact `artifact-run`
  creates missing cache-path components beneath the validated project root
  before claiming the writer lease. Existing symlink or non-directory
  components remain a hard error; do not classify a missing parent as a lease
  conflict or create a cache outside the canonical path.
- Build/test results are evidence, not cache. Keep each keyed attempt's
  `-resultBundlePath` under `<repo>/.build/devrules/evidence/`, with distinct
  paths for the build, unit-test, and UI-test commands. A new attempt reuses
  DerivedData but writes a new result bundle. The plan generator derives
  digest-suffixed paths below `<repo>/.build/devrules/evidence/<task>/` from the
  task and attempt identities; use a fresh attempt key for retries so Xcode
  never overwrites a prior bundle. Preserve retained `.xcresult` contents when
  pruning cache children; never delete evidence merely because the reusable
  cache is being reclaimed.

## Resource conflict diagnosis

When an Xcode step is blocked, identify the claim that actually failed before
reporting a device or capacity blocker. These are separate resources with
separate owners:

- DerivedData writer: `devrules idle artifact-status`, the exact
  `artifact-run` claim/finalizer result, and its owner PID in `task-artifacts.json`.
- Heavy execution capacity: `devrules idle lane-status --lane ios-heavy` and
  the exact `heavy-run` admission result in `execution-lanes.json`.
- Simulator ownership: `devrules idle lease-status` for the requested project,
  task, and exact UDID in `simulator-leases.json`.

Refresh the relevant status after a failed claim. Treat that claim's current
conflict as the blocker; a stale entry or conflict in another registry does not
prove that this resource is unavailable. Keep the acceptance criterion ID in
the evidence and preserve the real project/task identity used to claim each
resource. If the exact Simulator is owned by another task, retain that conflict
and use a compatible UDID with its own lease or continue independent work while
the device becomes available. Do not relabel ownership to suppress a conflict.

For a stale `reusable-cache` writer, follow the evidence-backed transfer rules
in `rules/device-resource-safety.md`. The 14-day artifact-retirement floor does
not delay a valid writer-lease transfer and does not authorize cache deletion.

## Matrix

| Tier | Build lane | Test lane | Escalation |
| --- | --- | --- | --- |
| Low | Compile only when executable/build inputs changed. | No blanket test run; run the owning generator/resource check. | Raise if project/build metadata changed. |
| Focused | One incremental `build-for-testing`. | One or more `test-without-building -only-testing:...` runs. Re-run flaky candidates with iterations using the same build. | Add the affected test class or UI path when the focused result exposes broader risk. |
| Broad | One `build-for-testing` for the selected scheme/destination. | Affected unit/integration/UI suites with `test-without-building`; full scheme only when the changed contract truly spans it. | Add archive/signing/device lanes only when release or packaging boundaries changed. |

## Execution

The runtime steps below apply only to Simulator or physical testing.
Compile-only work runs the resource/cache steps and one incremental `build`,
then releases its owned resources; it skips discovery, boot, installation,
test runners and UI ownership.

1. Run each actual `xcodebuild` through the generated `heavy-run` command, using
   a distinct attempt key for build, focused test, UI test, or archive. The
   command admits weighted capacity first, then enters `artifact-run` around
   `xcodebuild`; the heavy wrapper owns lane heartbeat/release, while the live
   artifact-run PID owns the cache lease heartbeat/release. Continue
   independent non-heavy Agent work normally; do not queue the whole Agent task
   or start an unmanaged duplicate build. `lane-status` remains inventory only.
   Admission bounds concurrent heavy lanes, not the parallelism inside one
   admitted build. On hosts whose live heavy capacity is two units or fewer,
   derive a compiler-jobs cap from host memory evidence (roughly one job per
   1-1.5 GiB above the reserve, clamped to at least two), pass it to
   `xcodebuild -jobs`, and keep the cap overridable per host (environment or
   project setting) instead of hard-coding it. The wrapper's small-host hint is
   advisory; it is not a gate and never replaces the project's own evidence.
2. Confirm the exact UDID exists. For a Simulator, confirm the formal App and
   `installationPolicy.canonicalBundleId` use one Bundle ID, inspect active
   xcodebuild/UI-test owners, and boot/wait for only the task-owned device. For
   a physical destination, use `devicectl` JSON output and complete the
   one-time Trust, Developer Mode, reboot, and first-unlock gates.
3. Resolve packages once. Do not delete DerivedData before attempting an
   incremental build.
4. Run the task-artifact preflight and create the exact project-cache DerivedData
   descendant plus evidence root. The generated command's `artifact-run` claims
   the project/cache-key writer lease with the same run/reserve budget only
   after `heavy-run` admits capacity, then heartbeats and releases it around
   the actual child command. Classify DerivedData as `reusable-cache`, reuse
   the same path for every task, retry, and focused suite, and do not create a
   new clean tree per task. Do not issue a detached `artifact-claim`,
   `artifact-heartbeat`, or `artifact-release` for this generated sequence;
   those one-shot calls cannot own a multi-call Xcode run. Release preserves the
   original path for at least 24 hours before the separate reclaim-confirmation
   window.
5. Run `build-for-testing` once into the project-owned DerivedData path for
   runtime suites, or `build` for compile-only evidence.
6. When an explicit `.app` install or visible handoff is required, run the
   generated `installationPolicy.dryRun` command, then its `apply` command.
   This replaces the canonical App in place, removes only known legacy aliases,
   and verifies one canonical installation on the exact destination. Do not
   substitute a versioned Bundle ID or raw `simctl install`/`devicectl install`
   command.
7. Run all selected suites with `test-without-building` against that same path.
8. If only a test source changed, rebuild once, then resume
   `test-without-building`; do not use `xcodebuild test` for every retry.
9. Separate unit and UI batches. UI tests require foreground ownership and are
   expected to be slower; do not make them the default proof for model-only
   work. Keep a Simulator at one UI worker. For a physical destination, keep
   the phone unlocked during the XCTest session and never use iPhone Mirroring
   as the XCTest control plane.
   The phone runs the App, not the Mac compiler. Release build occupancy at
   child exit while continuing to account for active test/log/mirroring/profiler
   clients. Preserve exact device ownership for the bounded runtime window;
   other projects may request newly available Mac capacity.
10. The `heavy-run` wrapper refreshes its heartbeat during long work. Priority
   orders waiting child processes but never terminates an in-flight command or
   another owner's process. Record build time,
   test execution time, selected tests, destination, and
   xcresult path. Diagnose worker materialization/launch stalls separately from
   actual test runtime.
11. Let the nested `artifact-run` finalizer release the cache writer lease, then
   let `heavy-run` release the process-bound `ios-heavy` attempt. Read back both
   exact registry records; neither finalizer moves or deletes DerivedData.
   The lane release may emit priority-ranked `resource-ready` reservations for newly free
   slots and dispatch each exact registered task once. Unconsumed reservations
   expire to the queue tail; active owners are never reclaimed by age. Central cleanup first
   records a later reclaim confirmation and can remove it only after the second
   grace remains unchanged. A retained failure artifact must use a bounded
   retention time/reason and report its exact path, allocated/apparent size,
   owner, and cleanup condition.
   For a physical destination, first stop every task-owned device client and
   take one fresh `devicectl` or `xcdevice` inventory. Do not put Finder eject,
   Finder/AMP restart, device unpairing, or system/developer-volume unmounting
   in this automatic finalizer; route an explicitly requested stale-sidebar
   recovery through `ios-physical-device-testing.md`.

For UI tests with an explicit opt-in environment flag, prefer the managed
verification entry point that owns the build/test child environment. If a raw
`heavy-run` command is required, pass the non-secret flag explicitly with
`--set-env NAME=VALUE` and read back the result's `childEnvironment.names`.
Never accept a green XCTest result whose intended test may have been skipped;
the final evidence must report an executed case and zero skipped cases. A
missing opt-in is a diagnostic configuration failure, not a product pass. This
is a lightweight early check and does not require a resident watchdog or a
fixed retry count.

## Long-Running Command Contract

Follow `rules/decision-threshold-governance.md` for every build/test wait:

- Start one task-owned `xcodebuild` process in a persistent session and keep its
  process/session handle. Polling that session is not a series of new builds.
- A 240-second host wait/yield limit is one observation window only. When the
  command is still alive, inspect new output, child processes, result-bundle
  growth, and build phase, then continue waiting on the same session.
- Do not impose a short wall-clock ceiling while a build or test is making
  progress. If the command wrapper requires a total deadline and there is no
  project baseline, use at least 30 minutes for a clean build/test lane and add
  margin for dependency resolution, UI/integration tests, archive work, first
  launch, or a slow Simulator.
- Silence is not enough to declare a stall. Require at least 15 minutes without
  credible progress and three observations spanning that window, then inspect
  the exact process tree, xcresult/log, Simulator owner, and credential prompts
  before deciding whether the task-owned command should be stopped.
- A wait-window expiry returns control for diagnosis. Only the command's exit,
  an explicit fatal error, a user cancellation, or a proven stall determines the
  lane outcome.

Generate a safe command sequence when the helper is available:

```bash
node devrules/scripts/xcode-verification-plan.mjs \
  --project App.xcodeproj --scheme App \
  --destination simulator --udid <UDID> \
  --verification-context <criterion-bound-simulator-context.json> \
  --project-id <project> --task-id <task> --attempt-key <attempt> \
  --tier focused --only-testing AppTests/FeatureTests
```

The helper derives the stable DerivedData path and emits distinct hashed
result-bundle paths under `.build/devrules/evidence`; do not pass a per-task
temporary `--derived-data` path.

The helper defaults to `simulator` for backward compatibility. A
`--destination physical` plan uses `platform=iOS,id=<UDID>`, a `devicectl`
preflight, and a process-bounded `caffeinate -i` wrapper. It still does not
boot, unlock, trust, pair, launch, or run anything. Review the plan before
execution.

## Compatibility And Launch-Crash Branch

Before installing or relaunching an app after a crash, repeated warning dialog,
or version-mismatch message, read back the exact `DEVELOPER_DIR`, `xcodebuild
-version`, SDK/runtime, app bundle identifier/version, and destination runtime.
Treat the dialog as a symptom, not as evidence that dismissing it fixed the
producer state. Stop the relaunch/install loop, preserve the `.app`, xcresult,
and bounded crash evidence, and compare those identities before changing
anything else.

Resume only after one fresh compatibility readback changes: for example, a
selected compatible Xcode/toolchain, a newly built canonical Bundle ID, or a
destination runtime that matches the build. Use the generated single-canonical
installation policy for one replacement attempt. If the same popup or crash
returns without a changed identity, mark that lane `awaiting-external-change`
and continue unaffected work; do not clear all DerivedData, switch toolchains
by guess, or repeatedly dismiss/relaunch the same artifact.

## Failure Boundaries

- A successful isolated DerivedData build proves source buildability but does
  not repair a broken Xcode GUI/Canvas cache.
- A timeout waiting for workers/install/launch is infrastructure evidence, not a
  failing assertion. Preserve the xcresult and retry only the blocked lane.
- A profile/runtime/destination preflight proves eligibility, not immediate
  XCTest worker materialization. During launch silence, result-bundle file and
  byte growth is credible progress even if no `xctest` child is visible yet;
  keep the original session through the 15-minute/three-observation contract.
  An error emitted only while cleaning up an interrupted run does not prove the
  pre-interruption launch was fatally blocked.
- Do not report a build/test failure merely because an observation call reached
  its own timeout while the underlying `xcodebuild` process remained alive.
- Do not clear all DerivedData, restart Simulator globally, or stop another
  project's process as a generic recovery step.
