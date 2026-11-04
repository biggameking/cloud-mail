---
description: Safely ensure, claim, start, target, verify, and hand off the one persistent Android Emulator assigned to a project.
ownership: shared
governs: device
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Android Emulator Handoff

Use this workflow whenever an Agent ensures or starts an Android AVD, installs
or launches an app, runs device-bound tests, captures emulator evidence, hands
the emulator to the user, or works while several Android projects/devices are
online. Read `rules/android-emulator-ownership.md` first.

## Goal, Constraints, And Done

- Goal: show the intended project build on the exact profiled AVD without
  reaching another project or every connected device.
- Constraints: one persistent AVD per Git project; exact serial targeting;
  package and state isolation; no global adb/emulator cleanup.
- Done: profile and lease match, serial-to-AVD readback passes, package audit is
  clean, the expected app/variant and product landmark are visible, and the
  result remains stable after a short recheck.

## Local Paid-Capability Test Persona

When a project uses a deterministic local Pro or paid-capability persona for
Emulator QA, treat it as an ephemeral application fixture at the Emulator
runtime boundary. It is not Play/provider commerce evidence, an account token,
or a substitute for a real entitlement path.

- Reapply the fixture on every native host creation, process restart,
  UI-fidelity reset, rebuild, reinstall, and Debug/Release/Profile change.
- Do not gate it on `DEBUG`, `FLAG_DEBUGGABLE`, a build flavor, or a one-time
  launch path; do not persist it as commerce truth or credentials.
- Keep Production and public/external distribution fail-closed. Development
  physical devices and internal-only test builds may expose the same test
  persona through an internal-testing channel: an explicit internal build
  setting plus a device or tester allowlist, never a production entitlement,
  purchase record, or release configuration. When the user needs paid features
  testable on a real device or internal build, provide this channel instead of
  leaving the device without access.
- Before accepting screenshots or manual QA, verify the exact installed
  application ID/variant and the live foreground package/activity. An install
  command returning success cannot rule out a stale process showing an older
  package.

## Staged Acceptance Contract

| Stage | Objective | Acceptance gate |
| --- | --- | --- |
| 0. Admission | Prevent another heavy start while memory, commit, or a governed Windows volume is saturated. | Fresh evidence maps every declared project, Gradle, SDK, AVD, and temporary path to a physical disk; unavailable evidence fails closed; a queued runner starts no child process. |
| 1. Occupancy | Account for work already consuming the host. | Emulator/QEMU pairs count once per AVD; Gradle/controller work joins by exact process group, serial, or AVD; lifecycle metrics distinguish active, steady, residual, and unknown work; fractional weights use observed CPU/RSS when available; an unknown Android controller blocks admission without being killed. |
| 2. Isolation | Keep each repository on one persistent AVD. | The project profile validates, current serial readback equals the exact AVD name, package audit contains only the allowlist, and a second project/task cannot claim the slot. |
| 3. Recovery | Survive task, controller, or host interruption without stale takeover. | Heartbeats and host boot/session evidence distinguish ACTIVE, UNKNOWN, REUSE_GRACE, PROVEN_INACTIVE, and INTERRUPTED; only complete post-reboot absence produces a bounded reconcile plan. |
| 4. Storage | Keep slow external volumes responsive and cleanup safe. | New heavy work and artifact cleanup defer under sustained I/O pressure; cleanup has a single device authority, exact artifact ownership, grace, and apply-time revalidation. |
| 5. Operations | Ensure maintenance itself cannot amplify contention. | Task Scheduler uses `IgnoreNew`; the wrapper obtains the device mutex before logs or scans; a concurrent invocation exits without running maintenance. |
| 6. Acceptance | Prove multi-project behavior on the real Windows host. | At least three independently profiled AVDs retain distinct AVD/package identities; pressure queues a sentinel child without executing it; scheduler status is healthy; focused regression and code-health gates pass. |

## 1. Resolve Or Ensure The Project AVD

1. Read and validate
   `devrules/memory/android-emulator-device-profile.json`.
2. If the profile or exact local AVD is absent, run the deterministic ensure
   command from the ownership rule. Continue from its exact readback; do not
   create another AVD manually.
3. Record project ID, AVD name, device definition, system image/API/ABI,
   expected application IDs/variant, test packages, and package allowlist.
   The ensure operation serializes creation and reuse acceptance on the
   canonical AVD directory and exact name. A conflicting provisioning lock
   blocks without mutation; an abandoned lock is not automatically removed.
   Unlisted existing AVD paths are preserved. Failed creation can leave partial
   files: rollback is accepted only after successful deletion, absent inventory
   and absent exact paths. Failed cleanup reports residual paths (or unknown),
   rather than claiming the device was removed.
4. List adb devices, then prove the current serial mapping with:

   ```bash
   adb -s <exact-serial> emu avd name
   ```

   The returned AVD name must exactly equal the profile. An offline device,
   several matching live serials, or a mismatched AVD blocks mutation until the
   ambiguity is resolved.

## 2. Claim The Exact Boot Session

Before mutation, claim the project AVD with the profile tool's `lease-claim`
command, passing the exact task ID and serial. Heartbeat during long builds,
tests, hot-reload sessions, or manual review. A conflicting lease preserves the
other owner and blocks only this device lane.

```bash
node devrules/scripts/android-emulator-profile.mjs lease-claim \
  --profile devrules/memory/android-emulator-device-profile.json \
  --task-id <task-id> --serial <exact-serial> --apply --json
node devrules/scripts/android-emulator-profile.mjs lease-heartbeat \
  --profile devrules/memory/android-emulator-device-profile.json \
  --task-id <task-id> --serial <exact-serial> --apply --json
```

If no matching emulator is running, first claim the heavy execution lane when
resource policy requires it, then start only the profiled AVD by exact name.
Do not use a generic Device Manager selection, first-listed AVD, fixed port, or
another project's already booted emulator as a shortcut. Read adb inventory and
the AVD name again after boot completes before claiming the serial.

For repository entrypoints, prefer the managed runner so queue admission and
both finalizers cannot be skipped:

```bash
node devrules/scripts/android-heavy-run.mjs \
  --project-root . --profile devrules/memory/android-emulator-device-profile.json \
  --task-id <task-id> --attempt-key <attempt-key> --serial <exact-serial> \
  --workload ui-test -- <project-command> <arguments...>
```

For boot/build work with no current serial, omit both `--profile` and
`--serial` from the runner (its CLI requires that pair together). The boot
command must still validate its exact profile and start only that AVD; the
shared heavy lane applies, and the command claims the exact lease after serial
readback and before device-bound work.

The runner accepts `--retry-scope` for a stable distinct operation and
`--retry-reason` for an evidenced one-line diagnosis. Both reach the existing
lane owner unchanged; they do not reset history, raise limits or authorize a
further attempt after the diagnosed-retry budget is exhausted. Choose operation
scopes at their first invocation, never rename a failed operation to avoid its
retry limit. Without an explicit scope, existing task-wide accounting remains.

An exact same project/task/AVD/serial/lease-kind may reclaim its own explicit
release during grace only with fresh CLI serial-to-AVD readback and explicit
matching host boot/session identities. Every overlapping protected history
must match that owner; invalid release times or other owners remain blocked.
The old release is retained beside new reclaim evidence. This does not reduce
global reuse grace or make general reconciliation grant takeover authority.

## 3. Preflight Packages And Competing Controllers

1. Inspect active Gradle connected tests, adb mutations, Android Studio deploys,
   Flutter/React Native sessions, Appium, Maestro, and emulator processes.
2. Classify controllers by exact serial/AVD and project when evidence permits.
   An unknown controller targeting this serial protects the AVD until resolved.
3. Run `audit-packages` against the exact serial. The result must contain only
   project allowlisted third-party packages.
4. Do not uninstall an unknown package. If this task installed the contaminant,
   remove only that exact package with scoped adb, rerun the audit, and record
   the correction.

```bash
node devrules/scripts/android-emulator-profile.mjs audit-packages \
  --profile devrules/memory/android-emulator-device-profile.json \
  --serial <exact-serial> --json
```

## 4. Install, Launch, And Verify

1. Build the intended debug application/variant through the repository-native
   command.
2. Install with exact-serial targeting without clearing the persistent AVD or
   uninstalling the state-preserving manual app unless the task requires it.
3. Verify the installed application ID/variant and test package identity.
4. Launch the intended Activity on the exact serial and verify a real product
   landmark, not only command success or a running process.
5. Inspect scoped Logcat for launch/runtime failures without dumping unrelated
   device or credential data.
6. Recheck the serial-to-AVD mapping, foreground package/Activity, and product
   landmark after a short stability interval.

For UI automation, use a project command proven to target one serial. If the
command fans out to every online device, replace it with the project's explicit
serial or managed-device lane before accepting its result.

## 5. Handoff Or Release

For user handoff, keep the exact AVD window visible, preserve its state, and
convert the lease into a bounded manual reservation. Report the AVD name,
serial, application ID/variant, package-audit result, product landmark, and
reservation expiry. Otherwise release the exact lease from a finalizer.

```bash
node devrules/scripts/android-emulator-profile.mjs lease-reserve-manual \
  --profile devrules/memory/android-emulator-device-profile.json \
  --task-id <task-id> --serial <exact-serial> --minutes <minutes> --apply --json
node devrules/scripts/android-emulator-profile.mjs lease-release \
  --profile devrules/memory/android-emulator-device-profile.json \
  --task-id <task-id> --serial <exact-serial> --apply --json
```

Shutdown is a separate action. Under proven inactivity and applicable resource
policy, gracefully stop only the exact serial. Never delete or wipe the
persistent AVD as routine cleanup.

## Failure And Recovery

| Evidence | Response |
| --- | --- |
| Profile missing but identity/image/device are unique | Run deterministic ensure and consume its readback. |
| SDK, emulator, system image, or device definition missing | Leave the prerequisite explicit; do not install or guess. |
| Exact AVD already leased | Preserve the owner; continue background-safe work or wait only when requested. |
| Serial changed after restart | Run `lease-reconcile` with fresh ADB/process/boot evidence; apply only its exact recovery plan, then claim the new serial. |
| Foreign package of unknown ownership | Preserve it and stop using the AVD for acceptance. |
| Persistent state is unsuitable for the test | Use an authorized task-owned disposable AVD; never wipe the persistent one. |
| Resource gate remains closed | Release any active claim as blocked and pause only the pending emulator/test phase. |

## Handoff Report

Report exact profile path, AVD name, serial, lease state, package-isolation
result, application ID/variant, landmark/stability result, competing controller
evidence, and anything not verified. A booted emulator, an adb `device` row, or
an install command returning success is not sufficient acceptance evidence.
