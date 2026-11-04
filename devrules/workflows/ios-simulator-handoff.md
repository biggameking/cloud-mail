---
description: Universal workflow for safely opening, verifying, and handing off an iOS Simulator without interfering with other projects or test workers.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# iOS Simulator Handoff

Use this workflow whenever an Agent opens or switches a visible Simulator window, launches an app for manual inspection, hands a simulator back to the user, diagnoses an External Display window, or works while several iOS projects or UI-test workers are active.

Read `devrules/rules/ios-simulator-ownership.md` first.

## Goal, Constraints, And Done Criteria

- **Goal:** show the intended project build in the normal window of the exact assigned simulator device.
- **Constraints:** preserve persistent development data; keep one canonical formal App on the project device; do not touch other projects' devices or processes; do not compete with active UI automation for the shared Simulator foreground.
- **Done:** the exact normal window and intended app are visible, the title does not say `External Display`, the state remains correct after a short stability interval, and the user receives the manual path when requested.

## Local Paid-Capability Test Persona

When a project uses a deterministic local Pro or paid-capability persona for
Simulator QA, treat it as an ephemeral application fixture at the Simulator
runtime boundary. It is not StoreKit/provider evidence or a substitute for an
Apple Account.

- Reapply the fixture on every native host creation, process restart,
  UI-fidelity reset, rebuild, reinstall, and Debug/Release/Profile change.
- Do not gate it on `DEBUG`, a debuggable flag, a build flavor, or a one-time
  launch path; do not persist it as commerce truth or credentials.
- Keep physical devices, signed distribution, and Production fail-closed.
- Before accepting screenshots or manual QA, verify the exact installed bundle
  identifier/build and the live foreground process/container. `simctl install`
  success alone cannot rule out a stale process showing an older package.

## 1. Resolve The Exact Lane

Read and validate `devrules/memory/ios-simulator-device-profile.json` when the
project uses the shared one-device/one-formal-App contract. Read any additional
project-owned documentation or scripts for
the destination policy, lane (if any), runtime, and device name. The shared
devrules registry does not carry Simulator models, names, counts, or UDIDs. On
the current Mac, use a read-only CoreSimulator device listing to resolve the
project-selected destination to one unique UDID, then record:

- project and scheme;
- lane: Development, QA, Tests, or disposable worker;
- simulator runtime;
- exact device name and UDID;
- expected bundle identifier and build/commit when relevant.
- project-owned bundle allowlist when the selected profile declares this device
  isolated to the project, including relevant test runners, widgets, and
  extensions.

For the default profile, resolve the canonical product identity before work
begins. `manualAcceptance.bundleId`, `automation.appBundleId`, and
`installationPolicy.canonicalBundleId` must be identical. UI-test runners,
widgets, and extensions are the only separate secondary bundles; old formal App
aliases belong in `installationPolicy.legacyBundleIds`.

Use a disposable exact UDID only when the profile classifies the run as clean
state, destructive device-wide state, identity-sensitive, or an additional
parallel UI worker. A disposable exception is task-scoped, not a new persistent
project lane.

Fail closed when the device is ambiguous. Do not substitute a generic model,
the first booted device, or a similarly named device, and do not reuse another
Mac's UDID as cross-device authority. When no device profile or exact local
destination exists, run `node devrules/scripts/ios-simulator-profile.mjs ensure
--repo . --apply --json`. Continue automatically from its one exact readback;
routine creation of that shutdown Development Simulator is already authorized
in unrestricted/no-prompt mode. Ask the user only for a genuine project identity
choice that cannot be uniquely inferred, never for permission to perform the
routine ensure action itself.

Before the first mutation, claim the exact device lease:

```bash
devrules idle lease-claim --project-root <repository-root> \
  --project-id <stable-project-id> \
  --task-id <current-task-id> --udid <exact-udid> --apply
```

Refresh it with `lease-heartbeat` during long Simulator work. An active lease
on the exact UDID blocks mutation or foreground control of that device.
Same-project tasks that do not touch the resource remain parallel; do not report
the whole project as blocked. A stale or unknown lease does not prove
that the old task is still running and must not be overwritten, but it is not a
permanent lock. Use exact `lease-reconcile` and the opted-in
`idle-resource-maintenance` path: after the exact device is observed as
`Shutdown`, Simulator, controller/process, and execution-lane inventories are
complete, targeted and unresolved owner counts are zero, no fresh exact-lane
attempt is `active`, `queued`, or `ready`, and the heartbeat TTL plus configured
orphan grace has elapsed, the reconciler may release only the resource slot
into `REUSE_GRACE`. It preserves lease history and task state; it never kills a
process or marks the task terminal. A subsequent exact-UDID claim rechecks the
resource and establishes new ownership through the normal lease path. This
resource-only path is separate from the 14-day `release-only` artifact
retirement/reclaim window; never apply that file-retention period to device
leases. The registry rejects a second claim for the same exact UDID. The
project's declared persistent-device profile may also reject a second persistent
claim in the same family; that is a device-capacity boundary, not a project-wide
task mutex. Use the project's
existing exact iPhone or iPad UDID; changing the task ID does not create a
second claim on that device. A project may hold one iPhone and one iPad
concurrently only when its schema-v3 profile enables both families.

Claim failures expose a machine-readable `errorCode` and `conflict.scope`.
`exact-udid-conflict` means that one exact Simulator resource is owned by the
reported task; `project-family-capacity` means the selected profile has no
additional persistent or disposable slot for that family and lease kind.
Neither result means that unrelated same-project source, build, documentation,
or other-resource work is blocked. Project identifiers are compared
case-insensitively at these resource boundaries so a casing difference cannot
turn the current project's own lease into a foreign owner.

After an interrupted task, first inspect the evidence without mutation:

```bash
devrules idle lease-status --project-id <current-project> \
  --task-id <current-task-id> --udid <exact-udid> --json
devrules idle lease-reconcile --project-id <current-project> \
  --task-id <current-task-id> --udid <exact-udid> --json
```

The scoped status/reconcile output includes an ownership view. Read its
`exactActive.relation` and `exactResourceConflict` fields before describing a
blocker: `same-task-exact-udid` is this task's own lease, while
`same-project-other-udid` is not a project-wide mutex. A new claim must still
respect the declared project-family capacity. Only an active lease on the
requested exact UDID is an exact-resource conflict. A report without
requester identity is `unscoped` and must not be narrated as “another task” or
as a project-wide block; if the requester identity is unavailable, collect it
before making a task-ownership claim.

`lease-reconcile --apply` has two evidence-bound paths: it may record
`INTERRUPTED` after a host-boot change with complete exact-device and process
evidence, or release only the resource slot into `REUSE_GRACE` after the
same-host orphan conditions above are satisfied. A stale heartbeat without
those conditions remains `UNKNOWN`. If the exact resource cannot meet the
bounded orphan conditions but the former owner task has been independently
confirmed terminal, use the exact recovery path below; it records
`REUSE_GRACE` and evidence instead of deleting history:

```bash
devrules idle lease-recover --project-id <old-project> --task-id <old-task> \
  --udid <exact-udid> --owner-state terminal \
  --recovery-reason "owner task confirmed terminal" --apply --json
```

The recovery command fails closed unless the exact device is observed but not
Booted, both inventories are available, and targeted plus unresolved owner
counts are zero. It is not a force flag and cannot terminate another task.
Releasing a lease does not request immediate shutdown: it starts the shared
one-hour `REUSE_GRACE`. For a manual visual handoff, reserve the exact UDID;
the default reservation is one hour and enters the same grace after expiry.
Any follow-up claim or heartbeat restores `ACTIVE` before reuse.

When the selected profile declares project isolation, list the exact device's
user-installed bundles before installation and compare them with the allowlist.
Remove a confirmed foreign project bundle only when this task installed it or
has explicit cleanup authority, then read the list again. Do not erase the
device, remove an unknown bundle, or borrow another project's assigned device
when the destination is unhealthy.

## 2. Preflight Shared Foreground Ownership

Before controlling Simulator UI:

1. Inspect active simulator devices with the full Xcode toolchain selected.
2. Inspect active `xcodebuild`, UI-test runners, `simctl`, hot-reload, and automation processes, plus live application executables whose path is inside CoreSimulator's `Devices/<UDID>/data/Containers/Bundle/Application/<container-UUID>/<App>.app/` hierarchy. A running app binary is device ownership evidence even when its controller is no longer visible; it does not prove shared desktop input.
3. Extract destination UDIDs or device names from command lines when available. For a CoreSimulator app path, use the UUID immediately below `Devices/`; the UUID under `Bundle/Application/` identifies the app container. If no lease maps the live app process to a project, keep that exact device protected from takeover or recovery. Unknown project attribution does not reserve the shared foreground.
4. Classify each active process as this task, another task in the same project, another project, or unknown. Separately determine whether its current operation controls the shared desktop or only its target device/log stream. Apply the rule's **Foreground Contention Evidence** table; `simctl launch --console` staying alive is not ongoing foreground activity.

Lease reconciliation reports exact owner counts plus same-project,
other-project, same-task, and other-task attribution counts. These counts are
diagnostic evidence, not permission to take over a device: a stale or
unresolved owner remains protected until the evidence-bound recovery path is
used.

The process check is diagnostic and read-only. Do not print credentials or unrelated environment values.

Before a window/menu/input action, inspect the current exact window. If current
evidence shows competing shared desktop input or window control, or a specific
observed controller operation leaves that action's input scope unresolved,
record the conflicting action and observation. In that state:

- background builds and exact-UDID inspection may continue;
- exact-UDID install/terminate operations may continue only when they cannot affect the other owner;
- defer window switching, shared input, UI rotation, or manual handoff only while the evidenced conflict affects them;
- exact-UDID launch and screenshots may continue when they do not interfere with the controller; screenshots prove device content, not a frontmost-window handoff;
- global Simulator restart remains prohibited while another device owner would be disrupted;
- never stop the competing process without explicit authorization.

On a fresh preflight, proceed on the owned device when there is no current
shared-input conflict and verify the intended normal window and landmark.
Do not wait for unrelated Apps or log attachments to exit. If an earlier focus
conflict clears, resume the affected action automatically; persistence of the
same foreign PID alone is not a reason to keep the action or entire task blocked.

## 3. Open The Normal Device Window

Prefer the user's manual path for handoff:

1. Open the **Simulator** application normally.
2. If the device window already exists, choose `Window → <exact device name> – <runtime>`.
3. Otherwise choose `File → Open Simulator → <runtime> → <exact device name>`.

Do not use Xcode's generic device-type `Open In` menu as a substitute for the Simulator device menu; it may collapse custom device names into repeated model labels.

Automation may drive the same Simulator menus when foreground ownership is available. It must not use `-CurrentDeviceUDID` as a visual handoff shortcut.

## 4. Launch And Verify The Intended App

After the normal window is selected:

1. Confirm the title exactly identifies the assigned device and runtime.
2. Confirm the title does not contain `External Display`.
3. Run the installation preflight and replacement on the explicit UDID. It
   preserves the persistent device and app data, installs the canonical App
   before removing only known legacy aliases, and verifies one canonical App
   afterward:

   ```bash
   devrules apple app install --repo <repository-root> \
     --destination simulator --udid <exact-udid> --app <built-app>.app --dry-run
   devrules apple app install --repo <repository-root> \
     --destination simulator --udid <exact-udid> --app <built-app>.app --apply
   ```

   Do not use a versioned Bundle ID or raw `simctl install` in this lane.
4. Launch the expected bundle on the exact owned UDID when the launch does not conflict with current shared-input activity. Visible interaction and handoff separately require the verified normal window and no conflicting foreground controller.
5. When the intended landmark requires an existing or new authenticated state,
   follow `ios-simulator-authentication-state.md`; reuse the exact App session
   when healthy and never inject credentials into the visible handoff flow.
6. Verify a product landmark from the intended app rather than relying on process-launch success.
7. When build provenance matters, verify the installed build or commit marker matches the delivery source of truth.
8. Wait a short stability interval, normally 5–10 seconds, then re-check the frontmost window title and product landmark.
9. For user handoff, convert the task lease into a time-bounded manual
   reservation with `lease-reserve-manual`, an explicit reservation duration,
   and `--apply`. If no manual handoff remains, use `lease-release --apply`.

If another window becomes frontmost during the interval, do not fight it. Re-run the ownership preflight and identify the competing process.

## 5. Recover From Wrong Window Types

### External Display auxiliary window

- Close only the auxiliary window.
- Do not treat its black content as an app failure.
- Reopen the normal device window through `Window` or `File → Open Simulator`.
- Do not restart Simulator globally if another owner is active.

### Another project keeps taking focus

- Inspect active UI-test/build destinations.
- Report the owning project/process category and target device.
- Wait or ask for authorization before stopping it.
- Do not repeatedly reopen or relaunch the desired device.

### Simulator menu or UI is stuck

- First dismiss only the affected menu/window.
- A Simulator app restart is allowed only after the preflight proves there is no competing foreground owner and the restart will not disrupt user-authorized work.
- Never use a global restart as the first recovery step.

## 6. Handoff Report

Report:

- exact device name and UDID used;
- whether another foreground owner was detected;
- normal window title verified;
- intended app landmark verified;
- stability re-check result;
- manual menu path;
- anything not verified.
- bundle-isolation result when the selected device profile requires it,
  including whether this task removed any bundle it owned.
- lease state and reservation expiry, or explicit release result.

Do not claim the simulator is ready when only the device is booted, the launch command returned a PID, the wrong window is frontmost, or another test can immediately take control.
