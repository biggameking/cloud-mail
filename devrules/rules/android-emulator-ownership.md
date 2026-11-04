---
description: Universal safety rules for one project-owned persistent Android Emulator, exact adb targeting, package isolation, and cross-task coordination.
ownership: shared
governs: device
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Android Emulator Ownership

An Android Virtual Device isolates application data only when the project owns
one exact AVD and every command remains bound to its current exact serial.
The shared adb server, Android Studio Device Manager, Gradle connected-device
tasks, and unscoped automation can otherwise reach another project's emulator
or every connected device.

## Default Ownership Model

- One Git project owns one persistent Android AVD by default, shared across its
  tasks, branches, and worktrees. A new task reuses that AVD; it does not create
  another persistent development emulator.
- The stable project identity follows the canonical repository rather than a
  task ID, branch name, worktree path, port, or transient emulator serial.
- The project profile owns the AVD name, device definition, installed system
  image, ABI, application identities, package allowlist, and permitted
  disposable reasons. The current serial is a boot-session identity and must be
  read back from adb before every mutation or acceptance claim.
- A task-owned disposable AVD is permitted only for `clean-device-state`,
  `destructive-device-state`, `identity-sensitive`, or `parallel-ui-worker`.
  It has distinct state, an exact lease, no copied credentials, and is removed
  by the same task after its bounded purpose ends.
- A physical device, cloud device, Gradle Managed Virtual Device, or another
  project's AVD is not a fallback for an unavailable project AVD. Use it only
  when the selected verification lane explicitly owns that target.

Store the project selection at
`devrules/memory/android-emulator-device-profile.json`, seeded from
`devrules/templates/quality/android-emulator-device-profile.template.json`.
Validate or deterministically ensure it with:

```bash
node devrules/scripts/android-emulator-profile.mjs --profile \
  devrules/memory/android-emulator-device-profile.json
node devrules/scripts/android-emulator-profile.mjs ensure --repo . --apply --json
```

When adopting a pre-existing project-owned AVD, pass its reviewed exact name
once with `ensure --avd-name <existing-project-avd> --apply`; ensure verifies
the installed image/config before recording the profile and never treats that
option as permission to borrow another project's AVD.

The ensure command may create one shutdown AVD only when one project
application identity, one installed compatible system image, and one local
device definition are uniquely resolved. It never installs an SDK/system image,
boots or wipes an emulator, signs in an account, uses `--force`, or changes a
valid existing profile. Ambiguity blocks only emulator mutation.

## Required Invariants

1. Resolve the exact project profile, AVD name, and current adb serial before
   install, uninstall, launch, terminate, shell, screenshot, log, permission,
   test, deep-link, file, snapshot, or emulator-console mutation.
2. Use `adb -s <exact-serial>` or an equivalently scoped project-native API for
   every device operation. `adb` without a target, `-e`, the first device,
   `emulator-*` guessed from a port, or an ambient `ANDROID_SERIAL` is not
   sufficient evidence.
3. Prove the serial-to-AVD mapping with `adb -s <serial> emu avd name`. A serial
   from a prior boot, another host, a screenshot title, or a process-list guess
   is not current authority.
4. Before a task mutates or relies on the persistent AVD, claim an exact
   device-local lease containing project ID, task ID, AVD name, and current
   serial. Heartbeat long sessions and release or manually reserve the exact
   lease when ownership changes.
5. Reject a second active persistent AVD claim for the same project and reject
   any claim whose AVD does not match the profile. A new task ID never creates a
   second project slot.
6. Gradle `connected*`, Flutter, React Native, Appium, Maestro, and other
   automation must prove that they target only the selected serial. A command
   that can fan out to all online devices is not valid acceptance evidence.
7. The exact installed application ID, build variant, test/instrumentation
   package, current Activity/process, and product landmark must match the
   intended project state before runtime evidence is accepted.
8. Compare third-party packages from the exact serial with the profile's
   project package allowlist. Android system/vendor packages are outside that
   comparison. Remove a foreign package only when the current task installed
   it or has explicit cleanup authority; otherwise preserve the AVD and fail
   closed.
9. If this task contaminates another project's AVD, stop using it, remove only
   packages installed by this task, verify the original package set, then
   continue on the current project's profiled AVD.
10. Preserve Quick Boot/snapshot, app data, permissions, test sessions, and
    account state on the persistent AVD unless the task explicitly requires a
    disposable clean state. Never use `-wipe-data` as ordinary recovery.
11. Account roles and lifecycle may be documented, but profiles and logs never
    contain emails, passwords, tokens, cookies, verification codes, or copied
    credential stores. Never clone or export another AVD's account state.
12. Do not run `adb kill-server`, `killall`, broad `pkill`, unscoped emulator
    shutdown, AVD deletion, snapshot deletion, or global Device Manager cleanup
    while another owner may be active. Graceful shutdown targets one proven
    inactive owned serial only.
13. Android emulator windows are separate; there is no iOS-style shared
    Simulator foreground. Still preserve manual reservations and do not steal
    focus, rotate, resize, relaunch, or close the user's exact emulator window
    while it is reserved.
14. Under resource pressure, reuse the already healthy project AVD, claim the
    device-wide heavy execution lane, and run the constrained launch gate in
    `device-resource-safety.md`. A queued claim starts nothing and never
    authorizes borrowing, wiping, or stopping another owner.
15. New Android boot, build, install, instrumentation, and UI-test entrypoints
    use `android-heavy-run.mjs` (or an equivalent runner with the same claim,
    exact child-process binding, heartbeat, and finalizer contract). It claims
    the shared `ios-heavy` compatibility lane with a decimal workload prior
    (currently 1.3 for emulator boot, 1.5 for build/install, and 2.2 for UI
    instrumentation), while the live inventory re-estimates resident work from
    exact target identity, lifecycle, CPU, RSS, and process-group evidence.
    The exact child PID is bound before work proceeds. An applied result other
    than explicit `startAllowed: true` starts no child process. When an exact
    serial is in scope, the runner also validates and leases the profiled AVD.

## Recovery Boundaries

- Offline serial: re-read adb inventory and the exact AVD mapping; do not guess
  a replacement target.
- Unhealthy persistent state: diagnose the app, adb, emulator process, system
  image, storage, snapshot, or resource cause. Use a disposable AVD only when
  the profile authorizes the required clean/destructive state.
- Port collision: let the emulator allocate or report its serial, then bind by
  AVD-name readback. Never make a fixed port the project identity.
- Package contamination: preserve unknown packages; remove only task-owned
  contamination and re-audit.
- Toolchain missing: report the exact SDK/emulator/system-image prerequisite.
  Installing it is a separate environment change.
- Interrupted controller/host restart: run `android-emulator-profile.mjs
  lease-reconcile --json`. Apply only a generated recovery plan. A stale
  heartbeat, missing inventory, or conflicting serial/AVD/PID remains UNKNOWN
  and never authorizes takeover.

Use `devrules/workflows/android-emulator-handoff.md` for the operational
sequence. Use `android-cross-platform-app-development.md` for build, fast
feedback, cross-platform parity, and candidate evidence.
