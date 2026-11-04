---
description: Seed workflow for one device-level scheduler that monitors memory/storage pressure and safely reclaims idle Simulator resources, managed orphan processes, and aged cross-stack build artifacts.
ownership: seed
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Idle Resource Maintenance

User-requested application-state and network-environment hygiene enters through
`workflows/device-maintenance-window.md`. This scheduler continues to reclaim
only its registered resources under the existing ownership and liveness gates;
the hygiene audit never broadens the periodic pass or its deletion authority.

Keep developer machines responsive through one device-level scheduler. Its
normal schedule observes lightweight pressure signals, reclaims safe Simulator
pressure, cleans proven managed orphan processes, and removes exact registered
task artifacts whose release/retention lifecycle is complete. Triggered,
explicit full plans may remove stale Xcode DerivedData /
CoreSimulator caches, stale XCTest test-runner device clones under
`~/Library/Developer/XCTestDevices`, project task-evidence directories beyond
the project profile's declared retain policy (always keeping the newest task's
evidence plus a 14-day grace window) and superseded multi-version suite
snapshots inside those task directories (keeping the highest `-vN` version),
aged Rust `target/{deps,.fingerprint}`
entries (default: 60 days) inside otherwise-active projects, SwiftPM `.build`, Rust/Cargo `target/`, Gradle `build/`,
web `.next`/`dist`/`out`/safe `build`, and frontend `.turbo`/`coverage` trees
after long idle periods (default: 60 days for disk artifacts). Broad project
walks never run solely because a weekly calendar interval elapsed. The default
Simulator capacity is a soft target of three Booted devices, not a hard
maximum. Read `rules/device-resource-safety.md` with this workflow.

It also owns the cross-platform registry for task-created isolated source
copies, build roots, generated output, test sandboxes, and staging trees.
These paths are never discovered on the normal path: the creating task must
preflight, claim, heartbeat, and release one exact descendant. A bounded,
read-only fallback inventory is available only after a named pressure,
preflight, growth, accumulation, or explicit-request trigger.

The fast pressure path reports possible host companion leaks. Use
`host-companion-audit` for a read-only review. Command-text supervision,
parent absence and age never prove ownership; orphan and duplicate findings
remain report-only even with `--apply`. Exact registered processes use the
managed-process lifecycle and its independent authority/liveness checks.

The governing invariant is net relief: normal development must not pay a
continuous diagnostic tax to prevent a rare resource incident. No project adds
another monitor, ordinary child processes do not run capacity scans, healthy
memory observations exit after one sample, and a maintenance pass reuses its
bounded process snapshots. Broader or sustained sampling begins only after
current evidence makes it useful.

## Contract Card

- **Trigger**: Booted count above the soft target with sustained pressure or
  explicit lag, evidenced large/abnormally growing build artifacts, failed
  capacity preflight, a proven-orphan managed process, or a user request to free
  memory/disk; also a pending local test, development
  server, emulator, or Simulator launch that could exceed evidenced device
  capacity.
- **Inputs**: Runtime locator workspace roots (`devrules location show`),
  `config.json` `idleResourceMaintenance` thresholds, and the device-local
  lease registry.
- **Hard gates**: Dry-run by default; mutation requires `--apply`. Thresholds
  authorize observation/defer only, never deletion. Deep artifact inventory
  requires a supported named trigger and explicit roots. One
  scheduler per device; SessionStart is `agent-status --json` only. At most one
  Simulator shutdown per pass; `ACTIVE`/`MANUAL_RESERVED`/`REUSE_GRACE`/
  `UNKNOWN`/`INTERRUPTED` leases never shut down; active build lanes defer.
- **Key commands**: `agent-status`, `process-capacity`, `status`, `pressure`,
  `plan`, `apply`, `host-companion-audit`,
  `ensure-agent`, and the execution-lane/lease/process/task-artifact
  registration commands.
- **Done when**: Planned reclaims apply with pre-apply ownership/pressure
  rechecks passing, then a fresh observation either admits the pending launch
  or records the current task's testing phase as paused for device resources.
- **Escalate/stop when**: Cross-task release requests need explicit user
  instruction; contested UDIDs or unresolved owners are report-only; never
  force a pending test launch when post-maintenance pressure or ownership/profile
  gates remain unresolved.

## Single-device boundary

The `seed` / `device` ownership in this workflow means one scheduler per
device, not one scheduler per repository. Project Agents use the existing
device agent and only contribute exact workspace roots, Simulator leases, and
managed process registrations. They must not call `install-agent --apply` as a
project bootstrap or create a project-specific cleanup daemon.

The expected macOS roles are:

| Role | Authority | Allowed scope |
| --- | --- | --- |
| `com.devrules.idle-resource-maintenance` | central device scheduler | pressure, leases, managed processes, cross-stack artifact plan/apply |
| safe storage monitor | disk-pressure sensor plus declared cache whitelist | cache whitelist only; build trees defer to central gates |
| Simulator janitor | existing device-local Simulator adapter | its native safety boundary; it must not be duplicated per project |

If two roles report overlapping cleanup, keep the central plan as the source of
truth and narrow the adapter rather than adding another scheduler.

Simulator owner evidence is project-scoped. A controller is associated with
the exact UDID and its task lease when available; a controller for another
project does not become a global owner of this project's device. CoreSimulator
helpers such as `SimulatorTrampoline` are system services, not project owners.
An actual controller without exact device evidence remains unresolved and
protects the affected maintenance decision rather than being assigned to every
project.

Every opted-in maintenance pass also reconciles Simulator leases. A stale lease
may enter `REUSE_GRACE` automatically only after the exact device is observed
as `Shutdown`, Simulator and controller/process inventories are complete, the
execution-lane inventory is complete, targeted and unresolved owner counts are
zero, and the heartbeat TTL plus orphan grace has elapsed. This releases only
the resource slot and never marks the task terminal.

## Simulator lease orphan recovery

The automatic path is deliberately evidence-bound:

```text
stale heartbeat
  + exact Simulator observed Shutdown
  + complete Simulator and controller/process inventories
  + complete execution-lane inventory
  + zero targeted/unresolved owners
  + no fresh active/queued/ready lane attempt
  + heartbeat TTL + orphan grace elapsed
  -> release resource slot into REUSE_GRACE
  -> preserve lease history and task state
```

`parked` or unobserved execution-lane records do not keep a proven-shutdown
device reserved forever. An `active`, `queued`, or `ready` record protects the
slot while its own activity record is fresh; an equally stale lane record is
treated as an orphan candidate under the same evidence gates. A Booted or
unavailable exact device, incomplete inventory, unresolved owner, contradictory
identity, or missing freshness evidence fails closed as `UNKNOWN`. The default
orphan grace is 240 minutes after the 60-minute heartbeat TTL and may be raised
through `idleResourceMaintenance.simulatorLeaseOrphanGraceMinutes` (minimum 60).
`lease-recover` remains available for explicit terminal-owner recovery when the
resource-only path cannot be used; it records evidence and reuse grace rather
than deleting ownership history.

## Scheduler Status And Explicit Enablement

1. On Windows or macOS, the SessionStart scheduler check is read-only:

```bash
node devrules/scripts/idle-resource-maintenance.mjs agent-status --json
# or: devrules idle agent-status --json
```

   This command may inspect scheduler registration and managed files, but it
   must not create directories, wrappers, LaunchAgents, scheduled tasks, or
   other persistent state. Missing, disabled, stale, or misconfigured
   schedulers are reported; SessionStart does not repair them by default.

2. Installation or repair is a separate device-maintenance decision. Use a
   dry-run first, then apply only when the user or project has explicitly
   selected device-local scheduling:

```bash
node devrules/scripts/idle-resource-maintenance.mjs install-agent
node devrules/scripts/idle-resource-maintenance.mjs install-agent --apply
node devrules/scripts/idle-resource-maintenance.mjs ensure-agent --apply --json
```

   SessionStart remains status-only even when repair was selected previously.
   Run the explicit `ensure-agent --apply` command in a deliberate maintenance
   window; a hook observation must not interrupt scheduler registration.

3. An explicitly enabled scheduler is healthy only when its registration and
   managed files are current **and** its complete maintenance wrapper recorded
   a successful run within the last 36 hours. A newly installed wrapper gets
   one 36-hour first-run grace; after that, a missing or stale success marker
   requires project fallback rather than a false healthy result. Do not
   reinstall a configuration-current scheduler merely to refresh execution
   evidence. `status`/`plan` walk project artifact trees and therefore belong
   only to an explicit maintenance request or an evidenced storage trigger.

4. If status inspection fails or the scheduler is unsupported, report that
   device automation is unavailable. Run project-local `pressure` / `status` /
   `plan` only when the current task or an explicit project policy calls for
   maintenance; do not turn an unhealthy status into an implicit install.
   Even an explicit `ensure-agent --apply` confirms an unhealthy status twice,
   five seconds apart, before replacing registration. Install/uninstall checks
   every scheduler command result and preserves managed files when registration
   removal or replacement is not confirmed.

5. Process-slot monitoring is a separate, evidence-triggered admission signal
   from memory and disk cleanup. On macOS, `process-capacity` reads only UID/PID counts and effective
   `maxproc` limits; it never captures argv or environment. It preserves the
   larger of `processSlotReserve` (default 128) and
   `processSlotWarnPercent` (default 15%) for both the user and the host. A
   failed inventory—including `EAGAIN`—blocks only new heavy work and grants no
   termination authority.

## Purpose And Trigger

Use this workflow when:

- the Booted count is above the configured soft target and sustained macOS
  memory pressure or explicit Simulator lag is present;
- Simulator.app is open with no booted devices;
- a repository or workspace has large idle `target/`, `.build`, or DerivedData
  folders;
- a repository or workspace has old untracked `.next`, `dist`, `out`, safe
  `build`, `.turbo`, or `coverage` output;
- a task-owned development process was explicitly released, or a registered
  one satisfies the opt-in parent-exit orphan policy after its full grace;
- a pending local test, development server, emulator, or Simulator launch may
  freeze or crash the host because of evidenced resource pressure or duplicate
  resource-heavy lanes;
- the user asks to free memory/disk after unused Apple, Rust, or Swift work;
- a SessionStart read-only check reports that an explicitly desired scheduler
  is not healthy.
- the scheduler registration exists but its last complete success marker is
  missing or older than 36 hours.

## Constrained Local Launch Preflight

For new work, use `heavy-run` around the exact build/test/boot command. The
manual claim sequence below is retained only for legacy integrations that
cannot yet place the real child process behind the wrapper.

Use this preflight before the pending resource-heavy local launch, not after a
forced duplicate has already made the host unresponsive:

1. Hold the pending test/server/emulator/Simulator start. Reuse an existing
   healthy task-owned lane when it can produce the requested evidence.
2. Read `devrules idle lane-status --lane ios-heavy --json` first. This is an
   inventory report, not an admission verdict: `startAllowed` is `null`, while
   `resourceCapacity.startAllowed` describes only the fresh device signal. If the
   trigger remains current, run one `devrules idle pressure --json` snapshot;
   it shares one process inventory across build and Simulator-owner
   classification. Add `lease-status` when an exact Simulator handoff is
   involved. Add `process-status` only for a relevant managed-process record,
   and full `status` only for an evidenced disk/stale-artifact constraint. A
   stale heartbeat alone remains `UNKNOWN`.
   Treat `effectiveState: expired-ready` as non-occupying even when the stored
   legacy state is still `ready`. Compare registered active owners with
   `observedHeavyCount`; it is a weighted decimal unit count, not a process
   count. The live inventory classifies each relevant process as `active`,
   `steady`, `residual`, or `unknown`, using bounded state/CPU/RSS/elapsed
   evidence. Residual daemons, zombie processes, idle controllers, and
   persistent system helpers remain visible but consume zero active occupancy;
   steady runtimes consume a smaller fractional weight; unknown activity keeps
   admission fail-closed. Process groups join by exact PGID, serial, or AVD,
   never by root PID 1. Foreign occupancy evidence closes admission without
   being terminated or assigned to a guessed owner.
   `resourceCapacity.adaptiveProfile` reports this device's cold-start baseline,
   memory-derived soft upper bound, current learned capacity, evidence counters,
   and latest adjustment. A weighted request that cannot fit the remaining
   units counts as saturation evidence even when the numeric occupancy is one
   unit below capacity. Only rate-limited, sustained demand with healthy memory,
   process, ownership, and platform signals raises capacity; queued demand is
   included in that observation. Repeated pressure backs it off sooner. This
   private profile persists across releases on the same device and is never
   copied to another host.
3. For iOS, ensure and validate the project device profile before mutation.
   When it or the exact local destination is absent and project identity is
   unambiguous, run `node devrules/scripts/ios-simulator-profile.mjs ensure
   --repo . --apply --json` automatically. Reuse one
   persistent Simulator per project by default, with one canonical formal App
   identity plus allowed runner/extension bundles on the same exact UDID. Only the profile's
   documented or task-scoped disposable exception may add a device; do not
   create or boot a second persistent Simulator as a capacity workaround.
   For Android, ensure and validate
   `devrules/memory/android-emulator-device-profile.json` through
   `android-emulator-profile.mjs`, prove the exact serial-to-AVD mapping, audit
   project packages, and claim the exact lease. Reuse one persistent AVD per
   project; only a profile-authorized task-owned disposable may add another.
4. Run `devrules idle pressure --json`. If its fast plan is non-empty and the
   existing safety/authority gates allow mutation, run
   `devrules idle pressure --apply --json`. Use `plan` / `apply --apply` only
   when disk or stale build artifacts materially constrain the launch.
5. Recheck the exact signal that failed; do not replay unrelated inventories.
   Apply one `lane-claim --lane ios-heavy` with the
   project/task/attempt identity. Proceed only when configured pressure no
   longer blocks the launch, required inventories and ownership are known, the
   selected lane conforms to the project runtime/Simulator/Emulator profile, and the claim returns
   `startAllowed: true`. A queued or expired-ready attempt uses this one claim
   to sample current resources, retain priority plus bounded-aging fairness, and consume available
   capacity immediately. The configured `minimumCapacity` is a real operational
   floor when memory evidence is available, memory pressure is not confirmed,
   and process-slot evidence is healthy; the conservative per-unit headroom
   estimate cannot reduce an otherwise healthy idle device below that floor.
   Confirmed pressure and process-slot gates still override the floor. Exit 75
   queues the attempt without starting anything;
   do not poll it.

If the recheck still fails, pause the current task's testing phase. Do not
force a new start or restart. A running test may be gracefully paused or
stopped at a native safe boundary only when it is proven to belong to the
current task and the safety gate requires it; unrelated processes and active
owners remain untouched. Continue non-runtime work when useful, and report the
failed evidence plus the exact condition required before tests resume.

The device-local execution registry is a priority admission gate. A claim uses one
live memory/process resource snapshot; the registry records the current
capacity for the next release but does not treat that value as permanent
policy. An active owner heartbeats and releases from one finalizer; release
reserves the freed slot for the highest-ranked reachable attempt only when the
fresh resource gate still admits it. A capacity increase may
reserve each additional available slot for the next ranked waiters. Ranking is
forced 10, forced 9, launched lifecycle, then automatic activity score 4-8;
ordinary wait time gains one bounded point per six hours and equal ranks remain
FIFO. Each
promotion emits one bounded `resource-ready` record; the dispatcher resumes
only its exact registered Codex task, and that task must consume the reservation
with one matching claim. Status calls never wake a task or deny admission.
The entry's owner project is derived from its project root and is reported
separately from any delegated workload project; priority metadata cannot turn a
workload label into lane ownership.
One claim made by a genuinely resumed queued task may use changed live capacity;
repeated unattended polling remains prohibited. A legacy or interrupted queued
entry without an exact wake target remains visible but cannot consume a ready
reservation or block later reachable work. If that exact task genuinely resumes,
its own matching claim may still consume available capacity directly.
An unconsumed ready reservation expires to the queue tail; elapsed time never
reclaims an active owner. A wake validation or spawn failure follows the same
capacity-safe path: release the reservation, remove the now-unreachable wake
target, retain bounded failure evidence, and requeue instead of leaving a ghost
ready occupant.

When a higher-priority claim cannot use safe elastic capacity, the registry may
attach one cooperative yield request to a strictly lower-priority active owner.
The owner sees it on heartbeat and may apply `lane-yield` only after the current
atomic heavy command completes and the task-owned runtime reaches a native safe
checkpoint. Yield requeues the same attempt without a terminal outcome, then
re-evaluates priority. No scheduler path force-kills or pauses an unknown,
foreign, or in-flight owner.

The installed device automation includes a separate low-frequency
execution-lane watchdog. Every configured interval (default 120 minutes) it
first reads only the tiny lane registry. With no queued attempt or expired
ready reservation it exits without memory/process sampling. Only pending work
runs one live admission snapshot, expired-ready rotation, priority promotion, and
exact ready dispatch. If live admission is still closed, it also backfills one
cooperative safe-yield request from the highest-priority existing waiter to one
strictly lower active owner. This makes queues created before a scheduler
upgrade converge without a model turn or repeated claim. It performs no cleanup
or workspace scan and starts no model when nothing becomes ready. Release remains the immediate event path;
the watchdog is only the missed-release and capacity-change fallback, so a
queued conversation never spends turns polling.

The lane registry is schema-versioned device state. A compatible runtime reads
legacy schema into the current model, derives owner/workload identity where old
entries conflated them, and persists the migration under the registry lock on
the next applied lane mutation or watchdog reconcile. Wake executable trust is
also initialized device-locally from one structurally valid canonical Codex
realpath, or lazily by the next wake-configured claim when no candidate exists;
multiple or invalid legacy candidates fail closed. Released-template
activation refreshes this watchdog only on devices whose maintenance agent was
already installed, so opted-in devices self-migrate while absent schedulers are
never installed implicitly.

## Safety Contract

- Default is dry-run (`status` / `plan`). Mutation requires `--apply`.
- Simulator count alone never authorizes shutdown. A first healthy
  memory-pressure sample with no explicit lag ends the read-only observation
  immediately and authorizes no mutation. A low or invalid first sample, or an
  explicit `--simulator-lag-observed` signal, enters the full window: automatic
  planning then requires at least five reliable samples spanning at least two
  minutes, and lag must be corroborated by pressure in at least half of them.
- Explicit lease release starts a one-hour reuse grace. It never authorizes
  same-pass shutdown. The default manual handoff protects the device for one
  hour, then enters the same one-hour grace before it can become a candidate.
- One maintenance pass may plan at most one Simulator shutdown. Apply samples
  pressure and rechecks exact-UDID ownership again immediately before shutdown.
- An unavailable owner inventory, unresolved controller, active owner, or
  changed pressure state blocks shutdown. Absence of evidence is not evidence
  that a device is idle.
- Never erase or recreate a named persistent project Simulator to free space.
- Do not shut down a Simulator UDID that an active `xcodebuild` / XCTest owner
  is using.
- Respect `devrules/rules/ios-simulator-ownership.md`: no global
  `killall Simulator` while another owner is active.
- Do not delete `~/.cargo/registry` or `node_modules` by default.
- Do not run privileged `purge` / memory scrubbers; reclaim RAM by shutting
  unowned Simulators and quitting idle Simulator.app after the final planned
  shutdown.
- Do not automatically kill arbitrary `cargo`, `rustc`, dev-server, IDE, or
  user processes from a global age heuristic. A project Agent may stop only a
  process it can prove belongs to its completed task.
- On Windows, pressure and cleanup planning include the actual volumes for
  registered workspace roots, Gradle, Android SDK/AVD homes, and TEMP. Active
  time, queue, latency, or incomplete mapping closes cleanup admission; the
  maintenance pass defers deletion rather than adding an I/O spike to a busy
  mechanical disk. Apply reuses the same block and cannot override it.
- Register task-owned processes through the device-local managed process
  protocol before asking the central agent to clean them:

```bash
devrules idle process-claim --project-id <project> --task-id <task> \
  --pid <pid> --process-group-id <pid> --parent-pid <parent-pid> \
  --process-name <executable> --process-kind <kind> --apply
devrules idle process-heartbeat --project-id <project> --task-id <task> --pid <pid> --apply
devrules idle process-release --project-id <project> --task-id <task> --pid <pid> --apply
devrules idle process-plan --json
devrules idle process-cleanup --apply --json
```

  `process-plan` is always report-only. A stale heartbeat without an explicit
  release is `UNKNOWN` unless the task selected the exact `parent-exit` policy
  and its parent-exit proof is complete.
- Register material task-owned filesystem output before work:

```bash
devrules idle artifact-preflight --artifact-root <root> \
  --required-bytes <estimated-run-bytes> --reserve-bytes <recovery-reserve>
devrules idle artifact-claim --project-id <project> --task-id <task> \
  --artifact-id <stable-id> --artifact-root <root> --artifact-path <path> \
  --artifact-kind <build|test|source-copy|staging|generated> \
  --artifact-lifecycle <ephemeral|reusable-cache|evidence|release|migration-snapshot> \
  --required-bytes <estimated-run-bytes> --reserve-bytes <recovery-reserve> --apply
devrules idle artifact-heartbeat --project-id <project> --task-id <task> \
  --artifact-id <stable-id> --apply
devrules idle artifact-release --project-id <project> --task-id <task> \
  --artifact-id <stable-id> --apply
devrules idle artifact-plan --json
devrules idle artifact-cleanup --apply --json
devrules idle artifact-audit --audit-trigger <supported-trigger> \
  --root <explicit-project-or-workspace> --audit-limit 20 --json
devrules idle artifact-coverage --root <project> --json
devrules idle artifact-run --apply \
  --project-id <project> --task-id <task> --artifact-id <stable-id> \
  --artifact-root <root> --artifact-path <resolved-exact-path> \
  --artifact-kind <kind> --artifact-lifecycle <class> \
  --required-bytes <estimated-run-bytes> --reserve-bytes <recovery-reserve> \
  -- <executable> <arguments...>
```

  Use the exact native host task/session ID as `--task-id` when a supported
  closeout hook should find the record. Codex and Claude Stop, Cursor stop, and
  Pi agent-settled advance at most four already-released records of that exact
  task through the existing cleanup owner. Turn end never releases active
  material or certifies task completion. The opted-in scheduler handles later
  grace windows and interrupted cleanup. Root/tree identity mismatches remain
  `UNKNOWN`; elapsed time alone never authorizes their deletion.

  Prefer `artifact-run` for new integrations. It preflights the actual
  filesystem containing the resolved root, creates or reuses one exact
  descendant, claims it to the runner, exports `DEVRULES_ARTIFACT_ROOT` and
  `DEVRULES_ARTIFACT_PATH` to the child, heartbeats during execution, and calls
  release from one finalizer after success, failure, interruption, or spawn
  error. It never logs child arguments. Existing orchestrators may use the
  separate commands only when they provide an equivalent finalizer.

  `artifact-coverage` reads only bounded Git-tracked command/configuration files
  and reports custom-path signal classes that lack a lifecycle wrapper in the
  same file. It never walks generated dependency trees or authorizes cleanup;
  wrapper helpers and runtime-computed paths can require human interpretation.

  Use the same commands and state model on macOS, Windows, and Linux. The
  resolved claimed path, rather than a platform temp-directory list, selects
  the capacity/pressure volume. Containers, VMs, and WSL must run the same
  boundary inside the guest or expose an exact host path. The default
  `release-only` policy relies on the task finalizer for explicit release and
  never grants cleanup of an unreleased claim. Opt-in `owner-exit` still
  requires exact owner identity, stale heartbeat, full grace, and apply-time
  revalidation. When a new exact claim requests an existing `reusable-cache`,
  the registry may recover a dead writer lease after the heartbeat TTL plus
  owner-exit grace and a fresh project-scoped Xcode/Swift activity check. This
  transfers only the lease; it never cleans the cache. Missing or ambiguous
  process evidence remains blocked. Failure evidence is released with a future `--retain-until`
  plus a non-empty `--retention-reason`. Installed macOS and Windows device agents run only the
  fast pressure path and exact registered-artifact cleanup every maintenance
  day; Linux and unsupported schedulers use the same
  `artifact-cleanup --apply` command from the declared project/device scheduler.
  Releasing the same unchanged tree again preserves its original release
  timestamp, explicit retention and reclamation confirmation. A changed tree
  or deliberately changed retention requires a fresh release baseline.
  Explicit release preserves the original path for at least four hours;
  reusable/evidence/release/migration classes receive at least 24 hours. The
  first eligible pass records confirmation only, and final removal needs
  another four unchanged hours and a later pass.
- Simulator reclamation means one exact `simctl shutdown` and, only after its
  separate idle grace, a graceful Simulator.app quit. Never kill
  `CoreSimulatorService`, Xcode, XCTest/build runners, launch helpers, or
  another project's related processes as routine cleanup.
- Before scanning or removing DerivedData, Rust `target/`, SwiftPM `.build`,
  Gradle `build/`, web output, or frontend caches, inspect active build/test
  processes. If the matching toolchain is
  active—or process inventory is unavailable and the target cannot be proven
  unrelated—defer that artifact lane and retry after the build finishes.
- Re-check the process inventory immediately before apply so a build that
  started after planning cannot race an aged-directory removal. Recheck before
  every deletion, not once for the whole batch; a newly active lane defers all
  remaining actions in that lane. Routine output exposes only process category,
  PID, and executable name, not full commands.
- Web/frontend output is eligible only when its exact path is untracked by Git;
  a tracked path or unavailable Git check is skipped. `.tmp`, arbitrary `tmp`,
  `node_modules`, Cargo registries, package-manager stores, and source folders
  remain outside the automatic target set.
- Registered task artifacts are the narrow exception to that discovery rule:
  registration never authorizes a parent, wildcard, workspace, home, drive
  root, or temp root; only the exact recorded descendant can become an action.
- The read-only `artifact-audit` discovery fallback is not an exception to the
  deletion rule. It requires a named trigger and explicit root, limits traversal
  and output, and never converts an unregistered candidate into a remove action.
- Artifact age uses the latest readable activity anywhere in the artifact tree,
  not only the root directory mtime. Unreadable metadata is `UNKNOWN` and is
  skipped. Apply requires the exact root inode and full-tree activity/size
  fingerprint observed during planning to remain unchanged.
- CoreSimulator cache cleanup also requires Xcode, Swift, Simulator, and
  CoreSimulator process lanes to be inactive and observable.
- Unavailable Simulator devices are report-only. Never turn a planned count
  into `simctl delete unavailable`; that command can delete a different, larger
  set at execution time. Delete an exact reviewed UDID only through a separate
  user-authorized maintenance action.
- Simulator.app quit requires zero Booted devices, zero owners, every managed
  lease explicitly inactive, and at least one hour since the newest lease or
  device-tree activity. Missing lease history is `UNKNOWN` and blocks quit.
  Recheck all of this immediately before quitting; a deferred/failed shutdown,
  recent device activity, or newly booted device cancels the quit.
- CleanMyMac or other GUI cleaners are not substitutes for `simctl` control.
- Thresholds come from `devrules/config.json` → `idleResourceMaintenance`,
  overridable by CLI flags. Missing/malformed JSON, wrong value types, or unsafe
  mutation sample windows fail closed; they never restore cleanup defaults.

## Inputs

- Device runtime locator workspace roots (`devrules location show`).
- Optional overrides: `--idle-days`, `--soft-booted-target`,
  `--memory-pressure-free-warn-percent`, `--pressure-sample-count`,
  `--pressure-sample-interval-ms`, `--critical-swap-usage-percent`,
  `--simulator-lag-observed`,
  `--simulator-reuse-grace-minutes`,
  `--simulator-app-idle-grace-minutes`, `--audit-trigger`,
  `--audit-max-depth`, `--audit-limit`, and `--root <workspace>`. Legacy `--max-booted` and
  `--memory-free-warn-percent` spellings remain compatibility aliases.
- Device-specific policy tuning (for example a lower Simulator soft target on
  a small-memory host) lives in `~/.config/devrules/idle-resource-override.json`.
  The file merges over the template policy for known keys only, fails closed on
  malformed content, and keeps tracked template config portable across devices.
- Xcode toolchain via `DEVELOPER_DIR` or
  `/Applications/Xcode.app/Contents/Developer`.

## Device-Local Lease Protocol

The registry defaults to `~/.config/devrules/simulator-leases.json`; it is
device-local and must not be committed. Mutation is dry-run without `--apply`:

```bash
devrules idle lease-status --project-id <current-project> --task-id <current-task> \
  --udid <exact-udid> --json
devrules idle lease-claim --project-id <project> --task-id <task> --udid <udid> --apply
devrules idle lease-claim --project-root <repo> --project-id <project> --task-id <task> \
  --udid <disposable-udid> --source-udid <persistent-udid> \
  --disposable-reason clean-device-state --apply
devrules idle lease-heartbeat --project-id <project> --task-id <task> --udid <udid> --apply
devrules idle lease-reserve-manual --project-id <project> --task-id <task> \
  --udid <udid> --manual-reservation-minutes 60 --apply
devrules idle lease-release --project-id <project> --task-id <task> --udid <udid> --apply
devrules idle lease-release-task --project-id <project> --task-id <task> --apply
devrules idle lease-reconcile --project-id <current-project> --task-id <current-task> \
  --udid <exact-udid> --json
devrules idle lease-reconcile --project-id <current-project> --task-id <current-task> \
  --udid <exact-udid> --apply --json
devrules idle lease-recover --project-id <old-project> --task-id <old-task> \
  --udid <udid> --owner-state terminal \
  --recovery-reason "owner task confirmed terminal" --apply --json
```

`lease-release-task` is the project conversation-stop boundary. It releases
only the exact task's active leases and starts the one-hour reuse grace; it does
not stop a Simulator, quit Simulator.app, or invoke the device scheduler.
The device scheduler remains a separate pressure/idle-maintenance lane.

Always prefer the requester-scoped form for diagnosis. The JSON `ownership`
view labels the requested identity and each active lease's relation. Read
`ownership.exactResourceConflict` before reporting a block: the current task's
`same-task-exact-udid` is reusable by that task. `same-project-other-udid` is
not a project-wide mutex, but a new claim must still respect the declared
project-family capacity. An unscoped
`lease-status` or `lease-reconcile` result is safe inventory only; it must not
be summarized as “another task occupies the project”.

When Simulator.app idle quit is deferred, the JSON result includes
`protectedLeases` with each exact project/task/UDID/state that keeps the shared
foreground app protected. A lease from another project is a shared
Simulator.app safety blocker, but it is not evidence that the observing project
is blocked. A stale heartbeat, process absence, or elapsed time alone never releases
a lease. An opted-in maintenance pass may use the bounded same-host orphan path
above only after the exact Simulator is `Shutdown`, all device,
controller/process, and execution-lane inventories are complete, targeted and
unresolved owner counts are zero, no fresh exact-lane attempt is `active`,
`queued`, or `ready`, and the heartbeat TTL plus configured orphan grace has
elapsed. That path releases only the device slot into `REUSE_GRACE` and preserves
task state and lease history. The 14-day artifact-retention period does not
apply to a device lease.

These leases serialize exact device resources, not whole projects. Same-project
tasks may continue with independent source, build, documentation, or other
device work. A second claim is blocked when it would occupy the same exact UDID;
the project's declared persistent-device profile may additionally limit one
persistent family slot. That capacity rule is a device/profile limit, never a
project-wide task block. If a task disappears without an explicit release,
`lease-reconcile` first reports the evidence; silence or heartbeat age alone
does not infer task termination or authorize takeover. Once the bounded orphan
conditions above hold, the same reconciler may release only the resource slot
into `REUSE_GRACE`, preserving task state and lease history. Host-reboot recovery
records `INTERRUPTED` only after a changed boot identity and complete exact-device
and process inventories prove absence. If neither automatic path applies but an
owner task is independently confirmed terminal, `lease-recover` records an
auditable release and reuse grace; it never deletes the old record or stops a
process.

The disposable form is a lineage claim, not a name-based exception. The
persistent source must match the exact v1/v2 single selector or enabled v3
family selector, including an optional selector UDID. The disposable target
must be a different available UDID with the same family, runtime, and device
type, and the reason must appear in `disposableDeviceRequiredFor`. The registry
records only the disposable target as leased together with its non-secret
lineage; it never leases, boots, erases, or mutates the persistent source.
One persistent and one disposable slot may coexist for a project/family, while
each slot kind remains exclusive. The task that creates the disposable device
must delete that exact device and release its exact lease from one mandatory
success/failure/cancellation finalizer.

| Lease state | Meaning | Automatic shutdown |
| --- | --- | --- |
| `ACTIVE` | Fresh task heartbeat or exact-UDID controller. | Never. |
| `MANUAL_RESERVED` | Time-bounded user verification handoff. | Never before expiry. |
| `REUSE_GRACE` | Explicit release, or an explicitly reclaimable reservation that expired, still lies inside the one-hour reuse buffer. | Never. Wait; do not request another owner to release merely to bypass this buffer. |
| `PROVEN_INACTIVE` | Release/reservation expiry and the reuse grace both elapsed without a new claim or exact owner. | Candidate only under confirmed pressure above the soft target. |
| `UNKNOWN` | Missing/stale lease, unavailable registry, or ambiguous ownership. | Never. |
| `INTERRUPTED` | A host boot/session change plus complete exact inventory absence evidence released the prior owner safely. | Never during its reuse grace; the state remains auditable. |

If pressure persists above the soft target, no proven-inactive device exists,
and every Booted device is still `ACTIVE`, the plan may identify the oldest
active lease as a release-request candidate. `REUSE_GRACE`, `MANUAL_RESERVED`,
or `UNKNOWN` devices defer that request rather than becoming a shortcut around
their protection.
Report that candidate to the user in the observing task. Do not send a request
to another task unless the user explicitly asks for that notification. It must
name the exact UDID and must never stop, interrupt, kill, or clean the owning
task.

## User Reporting And Cross-Task Notifications

Resource reporting belongs in the task that performed the observation. Use one
concise commentary update when user attention is useful, or include it in that
task's final response when no immediate decision is needed. Routine healthy
status and scheduler output stays in the command result/log and does not need a
user-visible interruption.

Use this report shape:

```text
Resource status: <booted-count> Booted (soft target 3); sustained pressure
<present/absent>; active or unresolved owners <summary>. No build, device, or
artifact was changed. If release is needed, specify the project and exact UDID.
```

The reporting and authorization boundary is strict:

- Count above the soft target without sustained pressure is informational. Do
  not send any cross-task message.
- Even under sustained pressure, report in the observing task first. A
  cross-task notification requires an explicit user instruction to send it.
- Send at most one advisory request for one pressure episode and exact UDID.
  Do not send automatic acknowledgments, reminders, progress updates,
  completion notices, or resource-restored messages.
- The receiving task treats the notification as context only. Stopping a build,
  shutting down a device, or deleting artifacts requires the user to confirm
  that exact mutation in the receiving task.
- If the user does not authorize contact or mutation, continue background-safe
  work where possible and report the limitation in the observing task.

## Execution

### 1. Process-capacity admission (macOS)

```bash
node devrules/scripts/idle-resource-maintenance.mjs process-capacity --json
```

Run only after fresh pressure, `EAGAIN`, host-wide launch failure, suspected
duplicate heavy work, or an explicit maintenance request. One check covers the
pending top-level batch; serial children inside the same runner-owned lane
inherit it. Do not repeat the inventory between children. Exit 75 or
`startAllowed: false` means the pending lane must not start. The inventory
reports lifecycle class, exact process-group/target identity, CPU/RSS/elapsed
metrics, fractional weight, and residual processes separately; root PID 1 is
never a grouping key. A queued local waiter carries its exact waiting-process
identity, while a legacy waiter without that identity remains report-only and
cannot block a reachable waiter. If process inventory is unavailable, its
empty result is not complete absence evidence and waiter reconciliation must
defer rather than park a local waiter. A waiting `heavy-run` controller is
excluded from capacity accounting but remains in its own liveness evidence.
Existing work may finish, and only exact task-owned process groups may be
cleaned. On unsupported platforms this check
reports unsupported and leaves their existing platform-specific admission
contract in force.

### 2. Status (explicit full read-only inventory)

```bash
node devrules/scripts/idle-resource-maintenance.mjs status --json
```

This command can walk declared workspace artifact trees. Use `pressure`,
`artifact-status`, and preflight for the normal lightweight path. JSON output
summarizes the host process inventory (`buildActivity.processInventory`) and
caps long report lists; add `--detail` only when a decision needs every
sampled process. Use full
`status` only after an explicit maintenance request or evidenced storage
trigger, then report reliable pressure samples, host free-memory diagnostics, booted
simulators, owner-inventory availability, competing/unresolved owners,
device scheduler health, active build lanes, deferred cleanup lanes, and stale
artifact counts. Active-lane deferral is expected safety behavior, not a reason
to terminate the build.

### 3. Pressure (fast, simulators/processes only)

```bash
node devrules/scripts/idle-resource-maintenance.mjs pressure
node devrules/scripts/idle-resource-maintenance.mjs pressure --apply
```

Use after Simulator handoff or when RAM feels tight. No disk walks.
One healthy first sample exits immediately when there is no explicit lag; a
possible pressure/lag signal continues through the configured sustained
window. The fast path shares one process snapshot across build and
Simulator-owner classification, so memory pressure from
active Cargo/Rust, Xcode/Swift, Gradle, Web, or test work is visible without
terminating it. It also includes process-slot admission; an apply pass is
blocked when the count/limit inventory is unavailable or the configured reserve
has been reached.

On macOS the memory observation also samples swap usage each cycle. Swap
saturation (used >= `--critical-swap-usage-percent`, default 90) is retained as
a diagnostic finding only: swap allocation is historical and does not measure
current launch headroom. The hard pressure signal comes from fresh
`memory_pressure -Q` evidence (the maintenance pressure command corroborates
it over the configured sustained window) plus the platform-specific commit
signal. Effective free% from that command is used for capacity calculations
rather than macOS's raw immediately-unused page count. Load average, core
count, and uptime are reported as read-only diagnostics only. When confirmed pressure
coexists with Booted simulators but every shutdown candidate is protected by an
ownership gate, the report carries a `pressure.escalation` finding with the
exact UDIDs and lease states; an applied pass records one bounded episode
(deduplicated per hour, capped at ten) in
`~/.config/devrules/pressure-episodes.json`, and `agent-status` summarizes it
as `pressureEpisodes` so the next session sees the unresolved pressure
backlog. Escalation is report-only: swap saturation never authorizes a
shutdown at or below the soft target and never bypasses a lease or owner
gate.

### 4. Plan (triggered full disk + simulators)

```bash
node devrules/scripts/idle-resource-maintenance.mjs plan \
  --idle-days 60 \
  --soft-booted-target 3 \
  --memory-pressure-free-warn-percent 15
```

Typical planned actions:

- at most one `simulator.shutdown` when two-minute sustained pressure is
  confirmed, count is above the soft target, the one-hour reuse grace elapsed,
  and the exact UDID is safely unowned; choose the longest-idle eligible UDID;
- Apple-unavailable device records are reported, never deleted by the scheduled
  plan;
- `simulator.quitApp` only after zero Booted/owners and one hour of proven
  managed inactivity; a single zero-Booted snapshot is insufficient;
- `derivedData.remove` for DerivedData folders idle >= threshold;
- `coreSimulatorCache.remove` for `CoreSimulator/Caches` entries idle >= threshold;
- `rustTarget.remove` for workspace `target/` trees idle >= threshold;
- `swiftBuild.remove` for workspace SwiftPM `.build` trees idle >= threshold;
- `gradleBuild.remove` for workspace Gradle `build/` trees idle >= threshold.
- `webBuild.remove` for untracked `.next`, `dist`, `out`, or safe `build`
  output idle >= threshold;
- `frontendCache.remove` for untracked `.turbo` or `coverage` caches idle >=
  threshold;
- `managedProcess.terminate` only for an exact, registered, proven-orphan
  process-group leader after its grace period.
- `taskArtifact.confirmReclaim` records the first post-grace unused observation
  without moving the original path.
- `taskArtifact.remove` only for an exact registered artifact after lifecycle
  release grace or complete owner-exit proof, a separate reclaim confirmation,
  at least four more unchanged hours, and fresh root/full-tree validation.
- `taskArtifact.retireMissing` only removes an exact stale registry record when
  its released/staged path is already absent.

Run `artifact-audit` instead of `plan` when the goal is to diagnose custom or
unregistered accumulation. Its supported triggers are `explicit`,
`disk-pressure`, `preflight-failed`, `growth-anomaly`, and
`unregistered-accumulation`. A healthy `disk-pressure` probe returns without a
tree walk. The macOS scheduler probes both the runtime temporary directory and
`/private/tmp`; Windows probes its device `%TEMP%`; Linux/project schedulers
probe their runtime temp root plus `/tmp` and `/var/tmp`. The scheduled probe
remains read-only and bounded: it detects historical accumulation but never
converts an unregistered path into deletion authority.

### 5. Apply

```bash
node devrules/scripts/idle-resource-maintenance.mjs apply --apply
```

Agents should show the plan summary before the first apply in a session unless
the user already requested cleanup.

## Agent Autonomy Rules

| Device state | Agent duty |
| --- | --- |
| SessionStart on Windows/macOS | Run `agent-status --json` only. Do not create or repair scheduler state. |
| LaunchAgent / Task Scheduler configuration-current with a success marker newer than 36 hours | Optional `status` only when pressure is visible. |
| Configuration current but success marker missing/stale | Report execution freshness failure and use project fallback; wait for or deliberately invoke one successful scheduled wrapper run. Do not rewrite the registration. |
| Scheduler explicitly selected but registration/configuration missing or stale | Report the finding. Use a reviewed `install-agent --apply` or `ensure-agent --apply`; do not defer an implicit repair to a later SessionStart. |
| Scheduler repair is desired | Run `ensure-agent --apply` in a deliberate maintenance window; SessionStart stays read-only. |
| Scheduler unsupported | Use project-local `status` / `pressure` / `plan` when the current task or selected project policy requires maintenance. |
| Active ownership conflict | Do not shutdown contested UDIDs; follow ios-simulator-ownership instead. |
| Owner inventory unavailable or controller unresolved | Fail closed; report only. |
| Lease registry unavailable, lease stale, or device unleased | Classify as `UNKNOWN`; report only. |
| Manual reservation active | Preserve it even if the owning task is quiet. |
| Lease newly released or manual reservation newly expired | Preserve `REUSE_GRACE`; do not shut down or ask another task to release merely to bypass it. |
| Pressure persists, count is above target, and all leases are active | Report the oldest active lease candidate in the observing task. Contact it only after explicit user instruction; never stop its task. |
| Count above soft target without sustained pressure | Report only; do not shut down or contact another task. |
| Cargo/Rust, Xcode/Swift, or Gradle build active | Defer only the matching artifact lane, never kill the build, and retry cleanup after it finishes. |
| Build process inventory unavailable | Fail closed for build-artifact deletion and retry when inventory works. |
| Process-slot inventory unavailable or reserve reached | Exit 75 and start no new heavy child. Preserve unknown processes; finish or clean only exact task-owned groups. |
| Heavy attempt queued | Continue independent non-heavy work. When none remains, suspend without polling; release or the no-model watchdog resumes the exact task after a bounded ready reservation is available. |
| User is mid-demo on a Simulator | Skip shutdown/quit; only report. |

After iOS handoff or UI verification, a count above `--soft-booted-target`
remains informational unless sustained pressure or explicit lag is also
present. Do not contact another task merely because the soft target is exceeded.

## Verification

- Confirm three Booted devices produce no shutdown action.
- Confirm four or more Booted devices without sustained pressure produce no
  shutdown action.
- Confirm one pressure pass plans at most one shutdown and apply blocks when
  pressure or ownership changes after planning.
- Confirm reclaimable file deletes are gone or shrunk.
- With a toolchain build active, confirm its matching lane is reported as
  deferred and produces no remove action; re-run after the build exits.
- Confirm `agent-status` reports the correct scheduler, registration, current
  configuration, last-success freshness source, and healthy status without
  changing device state. A stale/missing marker beyond the first-run grace must
  force fallback without reinstalling a configuration-current scheduler.
- Confirm a default SessionStart check creates or modifies no wrapper,
  LaunchAgent plist, scheduled task, or scheduler directory.
- Confirm repeated `ensure-agent --apply` reports `changed: false` and does not
  recreate a healthy task. A disabled or drifted fixture remains unchanged
  after default SessionStart and is repaired only by an explicit maintenance
  apply outside SessionStart.
- Confirm a constrained local-launch prompt runs status, managed-process, and
  applicable lease checks before any new test/emulator/Simulator start; after a
  safe pressure apply, persistent pressure or unresolved ownership/profile
  evidence keeps the pending test phase paused.
- Confirm `process-capacity` admits healthy headroom, blocks measured
  low-headroom, and fails closed when `ps` returns `EAGAIN`.
- Confirm a selftest selection of ordinary hermetic tests performs zero
  process-capacity diagnostics, and that any selection containing a lane which
  reserves more than one slot measures capacity once by itself and announces
  the decision. Confirm an implicitly armed admission degrades loudly only
  when the host denies process inventory with `EPERM` or `EACCES`, that measured
  pressure and other inspection failures block it, and that
  `--check-process-capacity` fails closed on the same
  evidence. With `--check-process-capacity`, confirm exactly one admission
  check covers the suite. Every POSIX selftest child runs in a runner-owned
  process group: direct-child success with a live descendant fails the test
  and cleans that group; timeout, `SIGINT`, `SIGTERM`, `SIGHUP`, and spawn
  error converge on the same idempotent finalizer.
- Confirm a healthy first memory sample starts no extra samples or wait window;
  possible pressure still completes the sustained sample budget. Confirm one
  maintenance pass shares build/Simulator and managed-process inventories, and
  apply-time build observations refresh after the one-second reuse bound.
- Confirm macOS swap saturation (used >= the critical threshold) remains a
  diagnostic finding and does not confirm current pressure when effective
  `memory_pressure -Q` headroom is healthy; confirm the `pressure.escalation`
  finding is driven only by current pressure, lists exact UDIDs with lease
  states, and the bounded episode journal caps at ten entries with hourly
  dedupe and surfaces through `agent-status`.
- Logs: `~/.config/devrules/logs/idle-resource-maintenance.*`

## Memory Updates

- Record a short lesson only when a machine-specific path or threshold needed
  local tuning.
- Do not store device UDIDs with secrets; UDIDs alone are acceptable in
  project-local notes when needed for ownership.

## When Not To Use

- Do not use this workflow to fix a stuck External Display window (use
  `ios-simulator-handoff.md`).
- Do not use it to delete a project's only assigned Simulator device.
- Do not broaden into general home-directory cleanup.

Last updated: 2026-08-28

## Physical phase pilot (not the release default)

The existing admission owner accepts `--heavy-lane-admission-model
physical-phase-pilot` for an explicitly scoped trial, or the same
`heavyLaneAdmissionModel` in the device policy. The compatibility default and
rollback value is `weighted-compatibility`. Use the flag on the actual
`heavy-run` command, with the existing device profile and lane registry; status
alone never admits a process. Android's native runner reads the same policy.

The result exposes `model`, `qualification`, `phaseObservations`,
`physicalProfile`, `legacyWeightDiagnostic` and the exact snapshot fence. It
shares one brief observation per registry among concurrent waiters. There is
no new persistent scheduler or task owner. Pilot failures remain failures;
read [resource-phase-pilot.md](../docs/resource-phase-pilot.md) for unqualified
measurements and the remaining acceptance criteria before enabling by default.

The existing opted-in device scheduler also runs release-only retention against
the selected runtime installation root. It keeps the active release and newest
five versions, skips non-version entries, and preserves recovery quarantine.
Unknown runtime identity or a stale retention plan blocks deletion. Scheduler
logs rotate above 5 MiB into one previous copy; this rotation concerns only the
scheduler-owned logs, never native conversation archives.
