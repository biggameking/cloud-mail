---
description: Universal safety rules for iOS Simulator device isolation, foreground-window ownership, and cross-project coordination.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# iOS Simulator Ownership

CoreSimulator devices isolate application data, but the macOS Simulator app is one shared foreground UI. Different UDIDs prevent data corruption; they do not prevent another project's UI test, launch, or window command from changing the visible simulator window.

## Ownership Model

- **Device ownership** covers one explicit simulator UDID, its boot state, installed apps, containers, permissions, keychain, files, and logs.
- **Foreground ownership** covers the shared Simulator app, its active window, menus, External Display windows, orientation, scale, and user-visible focus.
- A task may mutate its assigned device without owning another device. Shared foreground contention requires current evidence of competing desktop input or window control; a live process on another UDID does not establish it.
- A booted device is not proof that its normal main window is open, frontmost, stable, or showing the intended application.
- A task-owned disposable device may coexist with the project's persistent
  device only through an exact lineage lease: the persistent selector is the
  source identity, the disposable target has a distinct UDID with the same
  family/runtime/device type, and its reason is explicitly allowed by the
  project profile. The lease applies only to the disposable UDID; the source
  device is never borrowed, cloned for credentials, or mutated by that claim.

## Project Task Concurrency Boundary

The lease is a device-resource mutex, not a project-wide task mutex. Multiple
tasks from the same project may continue in parallel when they do not mutate or
foreground the same exact Simulator slot. Only the exact UDID, its app data,
boot state, and shared Simulator foreground controls are exclusive. A report
that says an entire project is blocked merely because one old lease record
exists is inaccurate; it must identify the exact resource and the evidence
that protects it. A profile-declared persistent family slot may still reject a
second persistent claim for that slot, while unrelated same-project source,
build, docs, or non-Simulator work remains independent. That profile capacity
boundary must never be reported as a project-wide task block.

Lease diagnostics must be read from the requesting task's perspective. Use
`lease-status` or `lease-reconcile` with the current project ID, task ID, and,
when a device is in scope, exact UDID. The returned ownership view distinguishes
`same-task-exact-udid`, `same-project-other-udid`, `other-project-exact-udid`,
released history, and `unscoped`. `unscoped` output is an inventory report, not
evidence of another task. Never turn the mere presence of a project lease or a
stale/unknown record into the phrase “another task occupies this project”.
Only `exactResourceConflict: true` for the requested active UDID blocks that
exact resource; the view's `projectWideTaskMutex` is always false under this
contract. `same-project-other-udid` means the observed lease is not a
project-wide task mutex; it does not by itself grant another Simulator claim,
because the declared project-family capacity may still return
`project-family-capacity`. A missing heartbeat remains UNKNOWN and is not an
idle-release signal.

If `exactActiveRecords` contains more than one entry, treat the registry as an
integrity conflict and inspect every listed relation; a current-task record
must not hide another active owner of the same exact UDID.

## Foreground Contention Evidence

Device ownership and shared foreground contention are separate observations.
Process inventories protect the identified device and its data; they do not
grant a global foreground lock. Apply the following scope to the current action:

| Current evidence | Protected boundary and allowed continuation |
| --- | --- |
| Another UDID has a booted device, live App, or active lease | Preserve that device; continue on the task's own exact UDID. |
| Another UDID has an attached `simctl launch --console` or `--console-pty` process | The attachment streams application output and may remain alive for the App's lifetime. It does not prove ongoing window switching or shared desktop input. Continue on the owned device without terminating the attachment. |
| A live App maps to another exact UDID but its project is unknown | Protect that exact device from takeover or recovery. Unknown project attribution alone does not block the task's own window. |
| An active controller is observed using shared desktop input, changing the selected window, or repeatedly taking focus | Pause only the conflicting foreground action. Continue safe exact-UDID work; do not fight or stop the controller. |
| A controller's current input scope is unresolved and its observed operation could affect the next action | Inspect that controller's command/destination and current window once more; defer only the affected input while the conflict remains unresolved. A process name, PID, age, or prior window switch alone is insufficient. |

An `xcodebuild` or UI-test process targeting a different UDID is not by itself
proof of shared desktop contention. Distinguish device-targeted automation from
automation driving Simulator's shared menus, windows, keyboard, or pointer.
Do not require all foreign Apps, log streams, builds, or tests to exit before
launching on or inspecting the owned device.

Bind a foreground blocker to the next action, current conflicting observation,
target/controller when known, and a concrete recheck condition. Do not carry a
historical focus conflict forward solely because the same App or console PID
is still alive. On recheck, verify the exact intended window and product
landmark; resume automatically when current conflict evidence is absent and
the window remains stable. Device-targeted screenshots remain usable evidence
of that device's contents, but do not prove the desktop window is frontmost.

## Device Profile Boundary

This shared rule does not choose a Simulator model, runtime, name, number of
devices, or single-device policy. Those are project/device-profile decisions.
A profile may select a persistent project device, isolated development and test
lanes, shared explicitly assigned devices, or disposable devices. Use one
persistent Simulator per project by default, with one canonical formal product
App installed at a time. UI-test runners, widgets, and extensions are separate
secondary bundles and belong in the same exact bundle allowlist; a second formal
App identity is not a parallel version of the product. When an allowlisted
`ui-test-runner` names the Xcode UI-test target bundle, the install preflight
also recognizes only its deterministic `<target-bundle>.xctrunner` host App;
this is an exact derived identity, not a prefix or wildcard exemption.

Store that selection at
`devrules/memory/ios-simulator-device-profile.json`, seeded from
`devrules/templates/quality/ios-simulator-device-profile.template.json`, and
validate it with `node devrules/scripts/ios-simulator-profile.mjs --profile
devrules/memory/ios-simulator-device-profile.json`. The profile is a shared
portable contract: it names devices by selector (name, runtime, bundle IDs) and
records the canonical App replacement policy and known legacy aliases; it never
stores a resolved machine-local UDID. Simulator UDIDs are generated per
machine and differ across devices; each machine resolves its own exact UDID by
selector (for example with `ios-simulator-profile.mjs ensure`) and keeps that
resolved identity in a `*.local.*` sibling or runtime lease, never in the
tracked profile. A profile that pins a UDID fails validation and must be
corrected before persistent-device mutation. A project may choose a
different documented profile, but must not silently create a second persistent
device of the same family merely because automation is running. Schema v3 uses
`one-persistent-device-per-family`: iPhone is one slot and iPad is an optional,
separate slot for projects that actually support iPad. The device-local lease
registry enforces those two family slots across device claims; a second
iPhone or a second iPad claim fails closed until the matching family lease
is released. This is a declared persistent-device capacity limit, not a
lock on the project's source, build, documentation, or other independent
tasks.
Claims use simctl metadata, never a caller-supplied family label.

Schemas v2 and v3 also record the authentication-state policy for the host developer
identity, app test sessions, the Simulator Apple Account, and StoreKit sandbox
identity. It records roles and lifecycle only, never emails, passwords, tokens,
verification codes, cookies, or Keychain values. Follow
`devrules/workflows/ios-simulator-authentication-state.md` for sign-in,
session reuse, refresh, recovery, or account migration. A legacy schema-v1
profile remains readable but does not prove that authentication state is
managed.

Preserve the project's existing selection. When the profile or its exact local
device is missing, run `node devrules/scripts/ios-simulator-profile.mjs ensure
--repo . --apply --json`. This is a routine Development mutation: with
unrestricted/no-prompt access it does not require a separate user confirmation.
The ensure command may create exactly one shutdown persistent iPhone and the
project profile only when one scheme, application bundle identity, current iOS
runtime, device type, and name/runtime destination are uniquely resolved. It
reuses an exact existing destination, preserves a valid profile, performs an
authoritative `simctl` readback, and rolls back a device created by the same
failed attempt. It never boots, erases, signs in, changes an account, or creates
a second matching device. Genuine identity ambiguity, duplicate matching
devices, or an unavailable profile runtime blocks only Simulator mutation; it
does not create a permission question or block independent work.

## Development And Real-Device Stage Boundary

- A normal application-development computer is not assumed to have a physical
  phone or tablet connected. Repository, build, and UI-development acceptance
  uses the project's one explicitly assigned persistent Simulator by default.
- Physical-device-only checks are collected in a release checklist and run
  after the exact candidate reaches TestFlight internal testing. Android and
  other mobile platforms use the equivalent internal distribution track before
  their real-device checklist.
- The absence of a physical device must not block earlier implementation,
  simulator verification, repository acceptance, packaging preparation, build
  upload, or internal distribution. Mark only the physical-device release
  evidence as pending; do not keep the completed development phase open.
- Do not claim a physical-device behavior passed from Simulator evidence.
  Before public store review or release, complete the applicable checklist on
  the distributed candidate, unless the user explicitly accepts that item as a
  documented residual risk.
- Move a real-device check earlier only when the user explicitly requests it or
  the feature cannot be developed safely without hardware evidence, such as a
  hardware-only sensor, accessory, radio, camera, or performance constraint.
  That exception changes the affected feature gate, not the default ordering
  for unrelated development.

## Required Invariants

1. Resolve the exact project lane and UDID before any mutating `simctl`, `xcodebuild`, Xcode, or Simulator action, and before accepting device-specific evidence. When absent, use the deterministic ensure command above and consume its exact readback; do not stop for redundant authorization. Read-only discovery may list booted devices, but never use `booted`, a generic device name, or another project's device as the mutation or verification target.
2. Before opening, switching, restarting, rotating, or otherwise controlling Simulator UI, inspect active `xcodebuild`, UI-test, automation, and simulator-launch processes, plus live application executables whose path is inside CoreSimulator's `Devices/<UDID>/data/Containers/Bundle/Application/<container-UUID>/<App>.app/` hierarchy, and identify their destination UDIDs when available. A running app binary is ownership evidence even when its controller is no longer visible.

   The UUID immediately below `Devices/` is the Simulator device identity; the UUID below `Bundle/Application/` is an app-container identity and is not a second device. If a live app process resolves to an exact UDID but no known project lease, keep the owner unresolved and protect that exact device from takeover or recovery. Do not infer a project from the app name or ignore the process as stale installed-bundle evidence. This is device ownership evidence, not proof of shared foreground contention.
3. Apply Foreground Contention Evidence above before declaring a foreground blocker. Pause only actions that conflict with an evidenced shared-input owner; another device's live App, console attachment, or test process alone must not stop owned-device work. Never compete for focus when a real controller conflict is observed.
4. Do not terminate another project's tests or processes without explicit authorization.
5. While another simulator owner is active, do not run global UI actions such as `killall Simulator`, Close All, global shutdown, or unscoped Simulator restarts.
6. Do not use `open -a Simulator --args -CurrentDeviceUDID ...` for visual handoff. It does not prove a normal device window and can surface an External Display auxiliary window.
7. A visual handoff must use the normal Simulator window selected by exact runtime and device name. Its title must match the intended device and must not contain `External Display`.
8. Point-in-time success is insufficient. Re-check the exact frontmost window and visible application after a short stability interval before declaring readiness.
9. When the user asks to open the simulator manually, provide the exact Simulator menu path and stop automating the foreground unless the user asks for further control.
10. When the selected device profile declares a persistent device isolated to
    one project, its user-installed applications must match that project's
    bundle allowlist and contain exactly one instance of the canonical formal
    App after installation. During a managed migration, only aliases explicitly
    listed in `installationPolicy.legacyBundleIds` may appear temporarily and
    they must be removed by the install helper. Test runners, widgets, and
    extensions produced by the project count as owned secondary applications;
    they do not justify a second formal App.
11. When isolation is part of the selected profile, compare user-installed
    bundles on the exact UDID with the project-owned allowlist before accepting
    test or visual evidence. A profile-registered legacy alias is a bounded
    migration target for `devrules apple app install`; it is not an allowlist
    exemption after the helper's final readback. Remove a confirmed foreign
    bundle only when the current task owns that contamination or has explicit
    cleanup authority. If ownership is unknown or the app is active, fail
    closed and preserve the device; never erase it as cleanup.
12. If the current task contaminates another project's device, stop using it,
    remove only the bundles installed by the current task, verify the original
    project's allowlist remains, and resolve an authorized destination matching
    the current project's selected device profile before continuing.
13. Before a task mutates or relies on a persistent Simulator, claim an exact
    device-local lease with project ID, task ID, and UDID. Refresh the heartbeat
    during long Simulator work; explicitly release it from a success/failure/
    cancellation finalizer, or create a time-bounded manual reservation when
    handing the device to the user. If the task is interrupted, run
    `lease-reconcile` at the next safe boundary before attempting recovery. An
    opted-in device-maintenance scheduler runs the same reconciliation on every
    normal maintenance pass, so cleanup does not depend on the interrupted task
    ever returning to execute its finalizer.
14. Classify devices as `ACTIVE`, `MANUAL_RESERVED`, `REUSE_GRACE`,
    `PROVEN_INACTIVE`, `UNKNOWN`, or `INTERRUPTED`. An explicit release starts
    a reuse grace; it does not prove immediate reclaimability. An explicitly
    reclaimable manual reservation also enters the same grace after expiry.
    Only after that grace remains elapsed with no exact-UDID owner may the
    device become `PROVEN_INACTIVE`. A stale heartbeat by itself, missing or
    contradictory evidence, a Booted exact device, or an unavailable inventory
    is `UNKNOWN`, not idle. A host-reboot interruption is recorded as
    `INTERRUPTED`, with evidence and reuse grace, rather than silently deleting
    the lease. There is one bounded orphan path: when the exact UDID is observed
    as `Shutdown`, Simulator and controller/process inventories are complete,
    targeted and unresolved owner counts are zero, and no fresh execution-lane
    attempt is `active`, `queued`, or `ready`, `lease-reconcile --apply` may
    release only the resource slot after the heartbeat TTL plus the configured
    `simulatorLeaseOrphanGraceMinutes` (default 240 minutes). It records
    `REUSE_GRACE`, preserves the lease history, and leaves the task state
    unchanged; a later task attempt must claim the resource again.
15. Owner evidence is project-scoped: associate a controller with the exact
    UDID and its task lease when available. System helpers such as
    `SimulatorTrampoline` are not project owners; a real controller without
    exact project/device evidence remains `UNKNOWN` and protects only the
    affected resource and maintenance decision. The bounded orphan path does
    not require a terminal task marker because it proves absence at the exact
    resource boundary; it never claims that the task completed. Use explicit
    terminal recovery only for exceptional cases that do not qualify for the
    resource-only path (for example a confirmed terminal owner with a
    non-Shutdown exception), with the exact, evidence-bound command:
    `devrules idle lease-recover --project-id <id> --task-id <id> --udid <udid>
    --owner-state terminal --recovery-reason <reason> --apply`.
16. Count above the soft target never authorizes cross-task interruption. When
    sustained pressure remains after every proven-inactive device is exhausted,
    report the condition to the user in the observing task first. Do not send a
    cross-task, cross-thread, or cross-session message unless the user explicitly
    asks for that notification. An authorized notification may ask the oldest
    active lease owner to release one exact UDID, but it does not authorize
    stopping, interrupting, killing, or cleaning the owning task. Refusal,
    silence, or identity ambiguity stays in the observing task's report.
17. In the default one-device/one-formal-App profile, manual acceptance and
    automation use the same canonical Bundle ID on the same exact project
    device. The installation policy replaces that App in place, preserves its
    app data, and removes only known legacy aliases. Persistent-device
    automation is single-worker and app-container-only. Clean-device-state,
    destructive device-wide state, identity-sensitive, and parallel UI-worker
    runs use task-owned disposable devices and tear them down under the same task.
18. A cross-task notification is advisory only. The receiving task must not
    mutate its device, processes, build, or artifacts until the user confirms
    that exact action in the receiving task. Do not send automatic acknowledgments,
    progress updates, completion notices, or "resource restored" messages between
    tasks. A machine-issued execution-registry `resource-ready` reservation is
    not an Agent message: a supporting host may surface that exact bounded event
    once, and it authorizes only consumption of the matching lane claim. One
    user-authorized release request is the maximum for one pressure episode and
    exact UDID; later updates remain in the observing task unless the user
    explicitly requests another notification.
19. Preserve an active Simulator/build/automation session until the user
    explicitly stops or pauses it, requests a restart, an ownership/safety
    gate requires stopping, or its exact owner accepts a higher-priority
    `safe-yield` request at the next native checkpoint. Priority never stops an
    in-flight atomic command or a foreign owner. A quiet interval or macOS display lock is not an
    idle verdict. A lock screen pauses only GUI/Accessibility and foreground
    window control; keep the exact lease and continue background-safe build,
    test, log, and `simctl` work. After unlock, rerun the foreground ownership
    preflight before touching Simulator UI. Never inject credentials or bypass
    the lock screen to regain control.
20. When device performance may make another Simulator boot or test worker
    unsafe, wrap that exact boot/build/test child with device-level `ios-heavy`
    `heavy-run` and run the
    constrained local launch gate in `device-resource-safety.md` before
    starting it. Reuse the project profile's existing exact device—one persistent
    Simulator per project by default—and run the shared
    idle-resource workflow rather than creating another persistent device or
    cleanup daemon. `lane-status` is inventory only: its `startAllowed` field is
    `null`, and it cannot grant or deny execution. Only one exact `lane-claim`
    decides admission. A resumed queued/expired-ready attempt performs one fresh
    resource snapshot, preserves device priority plus bounded-aging order, and consumes newly available
    capacity in that same claim. A queued claim starts nothing. On an opted-in
    device, the execution-lane watchdog re-evaluates a non-empty queue every
    minute, but first performs a fresh process, memory, and process-slot
    admission check; it never infers release from silence alone. An explicit
    lane release promotes the next eligible waiter in the same transaction,
    while a ready reservation that is not consumed returns to the queue after
    the bounded three-minute lease. After one successfully started wake misses
    that lease, its automatic wake target is disarmed before the next waiter is
    promoted; a later natural claim may register a new target, but the watchdog
    never launches repeated resume processes for the same abandoned reservation.
    Simulator-device reuse grace is independent
    from execution-lane capacity and must not keep an otherwise free ios-heavy
    slot occupied. If the
    post-maintenance gate remains closed, release an active claim as `blocked`
    and pause the current task's pending test phase; do not force the boot,
    borrow another project's device, or stop another owner.

## Prohibited Recovery Shortcuts

- Do not erase or recreate a persistent development device to fix a window-selection problem.
- Do not restart the shared Simulator app while another project is testing merely to clear a stuck menu or focus state.
- Do not repeatedly relaunch the target app while another UI test is stealing focus; diagnose the competing owner first.
- Do not treat an External Display window, black auxiliary window, stale generic device, or test harness terminal state as acceptance evidence.
- Do not use another project's named device as a temporary healthy fallback, even for headless unit tests.

Use `devrules/workflows/ios-simulator-handoff.md` for the operational preflight, opening, recovery, and verification sequence.
Use `devrules/workflows/ios-simulator-authentication-state.md` for account and
session lifecycle; device ownership never authorizes credential extraction,
token copying, two-factor bypass, or account mutation.

## Idle Boot Pressure

Booted devices can consume significant memory, but the shared rule does not set
a universal hard maximum. The shared maintenance seed uses three devices as a
soft target and current machine pressure to decide whether cleanup is useful.
The default pressure gate uses five observations over two minutes. A released
device remains protected for at least one hour; the default manual handoff
lasts one hour and then enters that same one-hour grace. Idle maintenance
must remain read-only until a shutdown action is authorized by the selected
profile or the user, skip UDIDs owned by active tests or builds, and never erase
or delete persistent devices as routine pressure cleanup. Rank eligible devices
by longest proven idle time, not by oldest original claim.
Routine maintenance may gracefully shut down one eligible exact UDID and later
quit an idle Simulator.app; it must not kill `CoreSimulatorService`, Xcode,
build/test runners, launch helpers, or another project's processes.
