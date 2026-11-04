---
description: Device-level memory, storage, artifact, and managed-process safety contracts for development work.
ownership: shared
governs: device
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: debug:DBG-20260826-C657D37E
review_after: 2027-02-26
escape_condition: device runs no agent hosts or MCP/browser companions, or process inventory (ps / Win32_Process) is unavailable
escape_scope: rule-applicability
decision_owner: user
side_effects: none
---

# Device Resource Safety

## One device, one authority

- A device has one `idle-resource-maintenance` scheduler plus at most its one
  managed execution-lane watchdog companion. Project instances may report
  roots, claim leases, and register task-owned processes, but must never install
  duplicate maintenance or watchdog jobs.
- Device-specific policy tuning (for example a lower Simulator soft target on a
  small-memory host) lives in `~/.config/devrules/idle-resource-override.json`.
  The file merges over the template policy for known keys only and fails closed
  on malformed content; tracked template config stays portable and identical
  across devices.
- On Windows the managed Task Scheduler definition uses
  `MultipleInstancesPolicy=IgnoreNew`, and the hidden wrapper also holds one
  device-global mutex before creating logs or invoking Node. A duplicate pass
  exits without scanning volumes or starting maintenance work.
- SessionStart and project hooks are read-only observers unless the user
  explicitly asks for a separate maintenance apply.
- Existing device-local cleaners are narrow adapters: they may observe disk
  pressure or remove their declared cache whitelist, but they may not
  independently remove build artifacts, terminate processes, or control
  Simulator devices without the same safety gates.

## Net-relief invariant

- Resource governance must consume less work than the pressure it prevents or
  removes. The normal path adds no per-project monitor, no per-child global
  process scan, and no polling loop.
- Lifecycle ownership is the first line of defense: a runner finalizes its own
  process group when the owning reason ends. Global capacity and orphan
  inventories are evidence-triggered circuit breakers and recovery tools, not
  rituals before ordinary commands.
- A parked attempt is different from an active owner: it has already been
  proven unreachable by reconciliation evidence and has no live process or
  wake reservation. When the same task supplies a new attempt key, the claim
  path may supersede that task's own parked record and retain a bounded
  cancelled terminal record, so an interrupted retry does not require manual
  registry surgery. A same-task active, queued, or ready attempt still
  remains single-owner and must be released, yielded, or resumed through its
  normal lifecycle.
- One maintenance pass shares an already collected process inventory across
  build and Simulator classification. Apply-time artifact gates may reuse the
  same observation for at most one second, then refresh it; this bounded reuse
  is not a resident watcher.
- A healthy first macOS memory-pressure sample exits the read-only pressure
  path immediately when no explicit lag exists. A low, invalid, or
  lag-correlated first sample still requires the complete sustained window
  before cleanup can be authorized.

## Heavy execution admission

- Before Apple runtime admission, apply `docs/apple-verification-stages.md` to
  the current criterion. Source/host checks and compile-only work do not reserve
  a phone or boot a Simulator. A device-ready physical runtime can relieve
  Simulator load but never removes Mac compiler, controller, log, mirroring or
  profiler occupancy. Reuse the phase turnover below: release the exact build
  child, retain observed runtime/client costs and exact device ownership, and
  admit other projects through the same queue. A device wait holds only its
  dependent check; independent work continues. Do not add another scheduler.

- Agent conversations, code editing, analysis, and other lightweight work do
  not enter `ios-heavy`. Wrap only the real heavy child process with
  `devrules idle heavy-run`. The wrapper waits locally without model polling,
  admits in project-priority/age/weight order, binds the exact child PID and
  executable, heartbeats while it runs, and releases from the same finalizer on
  success, failure, signal, or spawn error. Legacy `lane-claim` commands remain
  a compatibility surface; new generated workflows must use `heavy-run`.
- The process inventory excludes the inspector's own PID. A `heavy-run` local
  waiter therefore re-adds its exact wrapper identity to the reconciliation
  view while it is queued; a concurrent watchdog must not park a live waiter
  merely because that waiter is not itself a heavy child.
- Workload weights are bounded decimal resource units, quantized to tenths in
  the range 0.1-4.0; they are not process counts. `heavy-run` starts with a
  workload prior (for example xcode-build 1.8, xcode-test 1.9, UI test 2.4,
  archive 2.7), while the live inventory re-estimates existing work from
  process-group RSS, CPU, process count, and lifecycle evidence. Every relevant
  process is classified as `active`, `steady`, `residual`, or `unknown`.
  Residual daemons, zombie processes, idle controllers, and persistent system
  helpers are reported but contribute zero active occupancy; steady emulator or
  Simulator runtimes contribute a smaller observed fractional weight; unknown
  heavy activity remains fail-closed rather than being silently treated as
  residual. Total units derive from device memory after its reserve (three GiB
  per unit by default). That is a cold-start baseline, not a permanent device
  limit: a 24 GiB-class host initially has six units and may run three normal
  weight-two builds.
  Each device keeps a private, platform-local adaptive profile. When real
  queued demand repeatedly saturates its learned capacity while memory,
  process, and platform pressure retain configured headroom, the profile raises
  the capacity one unit after a cooldown, bounded by the memory-derived soft
  upper capacity (twice the cold-start baseline by default). Repeated pressure
  lowers it one unit more quickly. Samples are rate-limited and history is
  bounded, so queue polling cannot manufacture confidence. Profile I/O or lock
  failure is reported as degraded learning and falls back to the safe
  cold-start baseline; it cannot block the queue. The profile is not committed
  or synchronized: macOS, Windows, Linux, and differently sized hosts learn
  independently after each release is applied. Live memory, process, unknown-
  owner, and Windows disk/CPU gates still close new admission regardless of
  learned capacity.
  Incomplete inventory or unknown activity blocks the affected start but is
  recorded as inconclusive learning evidence, never as a reason to lower the
  device's long-term capacity.
- Quiet host-tuning guidance is advisory and additive. Admission bounds how
  many weighted heavy lanes run at once; it never bounds the parallelism one
  admitted build spawns internally. When a device's live memory-derived
  capacity is at the small end (at or below two units), a completed `heavy-run`
  that started its child may append exactly one bounded hint suggesting the
  project derive an intra-build parallelism cap from host memory evidence (for
  example `xcodebuild -jobs`) and expose it as an overridable project
  parameter. The hint never gates admission, never mutates files, never claims
  a universal cutoff, and is never repeated per retry within the same attempt.
- A resource phase transition changes occupancy instead of pinning the launch
  peak forever. The inventory joins helper processes by exact process group,
  serial, or AVD identity; root PID 1 is never used as a cross-process group
  key. A build wrapper releases its weighted reservation when the exact child
  exits. A remaining healthy CoreSimulator or Android Emulator runtime is
  observed as a smaller steady-state unit, not as an ongoing build. The
  admission result exposes requested weight, remaining capacity, weighted fit,
  active units, and residual processes separately so a status report cannot
  confuse six units with six processes. Unknown or incomplete process evidence
  remains fail-closed.
- The optional `heavyLaneAdmissionModel: physical-phase-pilot` uses the same
  registry and queue for phase occupancy, bounded exploration and priority
  escape. Keep `weighted-compatibility` as the portable release default;
  enable the pilot through device-local policy only after that device passes
  the retained latency, overhead and throughput goals. The current macOS
  development device has a five-round live qualification. Windows devices do
  not inherit that result. A merged implementation, one fast sample or
  synthetic fixtures cannot lift a device gate. See the
  [pilot contract](../docs/resource-phase-pilot.md).
- The watchdog writes compact state summaries, not build output. Its bounded
  log rotates at the device-policy threshold (20 MiB by default) and retains
  one previous segment; projects keep Xcode/Gradle logs in their normal
  artifact paths.

- Resource-heavy local work must use the device-local execution-lane registry
  before starting a new process. Xcode `build-for-testing`,
  `test-without-building`, UI-test, Simulator boot/automation, Android Emulator
  boot/instrumentation/UI automation, and equivalent memory-intensive lanes use
  the existing `ios-heavy` compatibility key as one shared mobile-heavy pool
  unless the device policy names a more specific coordinated lane. Android and
  Apple must not use separate pools that can admit both from the same stale
  pre-launch snapshot.
- `ios-heavy` is the legacy registry key for the device-wide shared mobile-heavy
  admission lane, not the project Simulator or Android Emulator
  policy. A new claim takes one live snapshot of total/available memory,
  memory-pressure evidence, and effective user/global `maxproc` headroom. The
  snapshot computes a current capacity, a resource target, and an elastic soft
  upper bound. Healthy spare headroom may admit another project; confirmed
  pressure or unavailable evidence admits no new lane and never interrupts an
  active one. The per-unit estimate and reserve are device-policy inputs for
  sizing, not universal RAM cutoffs; live memory pressure and process limits
  remain authoritative. There is no implicit global capacity of one.
- The Simulator lease registry enforces the project boundary: one active
  iPhone UDID and one active iPad UDID per project, across tasks. A project
  without iPad support leaves the iPad family disabled in its profile. Claims
  derive the family from simctl metadata; unknown or historical ambiguous
  family state fails closed. A released lease no longer counts as active;
  device reuse and cleanup remain subject to the normal reuse grace.
  Per-project Simulator UDIDs isolate state but do not create extra device
  capacity.
- Windows admission also samples every declared project/artifact path plus the
  active Gradle home, Android SDK, AVD home, and TEMP paths against their real
  logical and physical volumes. Available memory/commit, disk active time,
  queue length, latency, throughput, and IOPS are normalized from one CIM
  capture. Missing memory, path-to-volume mapping, or scoped volume metrics
  fails closed. A complete healthy first sample may fast-path; a pressure
  candidate requires the configured sustained window.
- The Android Emulator profile and lease registry enforce one active persistent
  AVD per project across tasks, branches, and worktrees. Claims bind stable AVD
  name plus the current exact adb serial; a task-owned disposable AVD requires
  profile-authorized lineage and reason. Per-project AVD isolation does not
  create extra device capacity.
- On macOS, run `devrules idle process-capacity --json` only after fresh
  `EAGAIN`, sustained pressure, host-wide launch failure, a suspected duplicate
  heavy lane, or an explicit device-maintenance request. A selftest selection
  that contains a lane reserving more than one slot is the one further trigger
  an Agent does not have to request: the runner measures it by default and
  announces the decision, so an operator never has to remember a flag to arm a
  gate whose absence already produced batches of false failures under load. One
  observation then
  covers the pending top-level batch; serial child steps inherit it and must
  not resample. Admission uses the live process inventory and effective
  `maxproc` limits, preserving the larger of the configured fixed reserve and
  percentage reserve. The same inventory carries bounded lifecycle metrics
  (`state`, CPU, RSS, elapsed time, and CPU time) and exact process-group/target
  keys; it must distinguish active, steady, residual, and unknown work before
  assigning fractional occupancy. If the triggered inventory or limits cannot
  be read, the pending lane fails closed. Existing work may finish; no
  replacement lane starts. A defaulted selftest admission is the deliberate
  exception to that reading: when the host denies the process-inventory read
  with `EPERM` or `EACCES` while the limits remain readable, it reports the
  degradation and runs without reservation. Other inspection failures,
  including `EAGAIN`, remain blocking. An explicit request, including
  `--check-process-capacity`, keeps the fail-closed reading. A measured
  pressure result still blocks under either reading. The waiter-liveness stream
  is complete only when
  the process inventory explicitly reports availability; an empty list from
  an unavailable or failed inventory is not absence evidence and must defer
  reconciliation rather than park a local waiter. A `heavy-run` controller is
  omitted from capacity accounting but remains present in its own liveness
  evidence while it waits.
- macOS CoreDevice/Xcode services may expose a generic `--device <UDID>` target
  without being a device controller. The inventory classifier records that
  target as metadata but requires a recognized controller marker or explicit
  serial/AVD evidence before charging unknown-controller occupancy; a truncated
  `/Library/Developer` process name alone never blocks a new start.
- Claim once per evidence-bearing attempt with project ID, task ID, and the
  progress-convergence attempt key. Start only when the applied claim exits zero
  and returns `startAllowed: true`. Exit 75 is `queued-resource`: start no
  process, perform no claim/status polling, continue only independent work, and
  suspend the Goal when none remains. A local waiter records its exact waiting
  process identity; a complete later inventory can park that waiter when its
  PID or executable no longer matches. Legacy local waiters without an exact
  identity remain report-only and are excluded from reachable-waiter selection;
  age alone never deletes or terminates them. On Codex, record the exact task
  ID, working directory, and executable as the wake target; never wake a
  different task or create a replacement attempt.
- A multi-stage task may provide a stable `--retry-scope` such as `build` or
  `physical-capture`; the bounded failure budget is isolated per scope, while
  ownership and the device-wide capacity lane remain shared. This prevents a
  failed UI-test setup from suppressing an unrelated build or evidence-capture
  operation. After the ordinary budget is exhausted, one additional attempt
  requires an explicit owner `--retry-reason`; the diagnosed retry is recorded
  and cannot be used again to create an unbounded loop. Neither scope nor
  diagnosis bypasses fresh resource, process-inventory, device, or evidence
  gates.
- An exact official artifact runner that refuses capacity before executing its
  child returns resource deferral (exit 75); it does not consume the execution
  failure or diagnosed-retry budget. Compiler exit 75, wrapper errors, and
  incomplete finalizers remain failures. Correct historical misclassification
  only through the registry owner API with the exact contemporaneous retained
  log and digest; preserve original terminal fields and all true failures.
- Heavy-lane order is priority-aware rather than unbounded FIFO. Every project
  begins with an automatic 4-8 score from device-local cross-tool activity:
  base 4, +1 for an interaction inside the active window, +1 for recent
  substantive edit/build/test/development work, +1 for interaction within
  seven days, and +1 for at least three interactions within one day. Codex,
  Claude Code, and Cursor update the same activity marker. A missing or stale marker is 4; automatic scoring never
  exceeds 8.
- `devrules idle priority-set --project-id <id> --project-root <repo> --score
  <4..10> --apply` records a device-wide manual override. Score 10 is the
  critical band, score 9 the high band. Assigning or changing 9/10 requires an
  explicit user/device-owner instruction; Agents never infer a reserved band
  from perceived importance. Forced bands outrank lifecycle and
  activity scoring. Do not hard-code private project names in the shared
  template; configure the named priorities in each device registry. The
  registry also owns `--lifecycle launched|development`. A launched project
  outranks every ordinary unlaunched project, while explicit 9/10 bands remain
  higher. Mark `launched` only after verified release readback, never from a
  README, branch name, or planned release.
- Admission first uses the live resource snapshot. If memory and process
  headroom permit an additional slot, start the higher-priority claimant
  without disturbing existing owners, up to the computed elastic bound. If
  expansion is unsafe and a strictly lower-priority owner is active, record one
  cooperative safe-yield request. Heartbeat exposes that request; the owner
  finishes its current atomic build/test/Simulator command, stops only its own
  task-owned heavy process at the next native safe checkpoint, and applies one
  matching `lane-yield`. The scheduler never sends a force signal, interrupts
  an unknown/foreign owner, or treats priority as authority to bypass pressure,
  production, destructive, credential, privacy, or financial gates.
- A 10/9 waiter receives the first admissible slot ahead of launched and
  ordinary projects; this is the scheduling guarantee. It is not a promise to
  overcommit a pressured device or corrupt an in-flight command. Within the
  launched and ordinary bands, waiting adds one bounded scheduling point every
  six hours, capped at the automatic ceiling of 8; equal ranks remain FIFO.
  Waiting age cannot cross into the 9/10 bands or from ordinary into launched.
  It prevents same-band score starvation while preserving the user's explicit
  reserved and launched precedence.
- Heartbeat the active claim during long work. Release exactly once from the
  owner finalizer with `passed`, `failed`, `blocked`, or `cancelled`. A
  terminal attempt key cannot claim again; changed root-cause evidence must
  derive a new key.
- Release and a live-capacity increase promote as many queued attempts as the
  freshly available slots permit, in priority/lifecycle/activity/age order, and emit one machine-readable
  `resource-ready` reservation per promoted attempt. A device-local
  low-frequency reconcile watchdog is the missed-event fallback. It skips
  resource sampling with no pending work and performs no model work unless it
  creates a dispatchable reservation. When admission remains closed, the same
  reconcile pass also lets the highest-priority existing waiter request one
  strictly lower active owner to yield at its next native safe checkpoint; this
  covers queues that predate a scheduler upgrade without repeated claims. The
  exact Codex task is resumed once, then must consume that reservation with one
  matching claim. An
  unconsumed reservation expires after its bounded lease and moves to the queue
  queue position so the next waiter gets a chance. That reservation is single-use and
  does not authorize Simulator mutation, cleanup, credentials, provider
  writes, or another process start.
- If a process-bound owner disappears before finalization, the watchdog may
  reclaim only when a complete process inventory proves the exact PID absent or
  proves the PID now belongs to a different executable. Stale heartbeat, quiet
  output, elapsed time, or unavailable inventory never reclaims a lane. Legacy
  owners without exact process identity remain manual-release only.

## Constrained local launch gate

Apply this gate before starting an additional local test runner, development
server, emulator, or Simulator when the host shows sustained resource pressure,
explicit lag, a recent freeze/OOM/crash on the same launch path, or an inventory
that suggests a duplicate resource-heavy lane. One observation triggers the
preflight; it does not by itself authorize cleanup or prove that the pending
launch is unsafe.

1. Hold the pending launch and reuse an already healthy task-owned runner,
   server, emulator, or Simulator when it satisfies the requested evidence.
   Never force a duplicate start merely because the usual test command would
   create one.
2. Read `devrules idle lane-status --json` first; this registry read does not
   inventory the host process table. When the trigger still indicates current
   pressure, run one `devrules idle pressure --json` observation and reuse its
   process-slot, build-lane, Simulator-owner, and memory evidence. Run
   `process-status` only when the managed registry contains a relevant entry or
   exact orphan cleanup is being considered. Run full `status` only for an
   evidenced disk/stale-artifact constraint. Unknown processes remain
   report-only; they are not orphan candidates.
3. For iOS, validate the project device profile and exact lease. The default is
   one persistent Simulator per project, reused by the canonical formal App and
   its allowed runner/extension bundles. A second persistent device is not a performance
   workaround; only a documented profile or task-scoped disposable exception
   may add another device.
   For Android, validate or deterministically ensure
   `devrules/memory/android-emulator-device-profile.json`, then prove the exact
   serial-to-AVD mapping and claim its lease. Reuse one persistent AVD per
   project; only the profile's clean, destructive, identity-sensitive, or
   parallel-worker exception may add a task-owned disposable AVD.
4. Apply only actions that the maintenance workflow and current task already
   authorize. Recheck the exact failed signal after mutation; do not rerun every
   inventory merely because a checklist contains it. Use the full artifact
   plan only when disk or stale-build output is part of the evidenced
   constraint.
5. Do not invent a universal RAM, raw process-count, or Simulator-count
   cutoff. Process admission must be derived from the host's measured
   user/global `maxproc` limits and configured recovery reserve. Keep the
   launch gate closed when configured pressure remains confirmed,
   required reclaim/ownership evidence is unavailable, or the launch would
   violate the declared runtime/Simulator/Emulator profile.

If the post-maintenance gate stays closed, pause the current task's testing
phase instead of forcing a new start or restart. If its test already started
and exact task ownership plus a native graceful pause/stop can be proven, pause
it at a safe boundary when needed; never broadly kill or disturb another task.
Continue unaffected non-runtime work and report the evidence, protected test
action, and concrete condition for resuming.

## Process contract

- A runner that creates child processes owns their complete process-group
  lifecycle. On POSIX it must create a distinct group, signal that exact group
  on timeout/interruption, check for descendants after the direct child exits,
  and fail the run if a descendant leak was found even when cleanup succeeds.
  Normal exit, failure, timeout, `SIGINT`, `SIGTERM`, `SIGHUP`, and spawn error
  must converge on one idempotent finalizer. Lifecycle ownership is the primary
  prevention; capacity admission is only a coarse batch-level circuit breaker.
  Windows runners must use an equivalent owned-tree primitive or explicitly
  report that group isolation is unavailable.
- A process is cleanable only when a project registered its exact PID, process
  group leader, executable name, task ID, and lifecycle policy in the device-
  local managed-process registry.
- Fresh heartbeats are `ACTIVE`. Explicit release enters a grace period before
  `PROVEN_ORPHAN`; a stale heartbeat alone is `UNKNOWN`.
- The optional `parent-exit` policy requires an exact identity match, a stale
  heartbeat, a dead recorded parent, and the full orphan grace period. Daemon
  processes default to `release-only`.
- Unknown, mismatched, non-leader, unreadable, or registry-invalid processes
  are report-only. Apply sends at most a graceful `SIGTERM` to an exact proven
  process-group leader and never escalates to a broad kill or `killall`.
- Reports expose process category, PID, and non-secret identity only. Never
  store or print argv, environment variables, credentials, or private tokens.

### Host companion processes

- Agent hosts and their MCP/browser companions spawn small supervision
  children (watchdogs, keepalives, render helpers). When a host session dies
  without closing its pipes, those children can outlive it for days and
  accumulate into hundreds of idle processes that exhaust process slots,
  memory, and swap without holding any listener port.
- The device scheduler's fast pressure path reports possible orphan companions
  and duplicate families. Supervision words, an absent parent and process age
  are discovery signals, not ownership or termination authority. They remain
  report-only, including previously saved heuristic termination plans.
- Termination belongs to the registered managed-process lifecycle with exact
  PID/start identity, task ownership, authority and fresh liveness proof.
  Missing evidence, unknown age or a live parent never authorizes a kill.
- Reports do not introduce vendor-name allowlists or treat absence of a
  listener as idleness proof.

## Process-slot incident evidence

`CreateProcess: Resource temporarily unavailable`, `spawn ... EAGAIN`, or
`fork(2)` `EAGAIN` is a process-creation failure boundary. Treat it as possible
global or per-user process-slot exhaustion until disproven; it does not by
itself identify the producer.

1. Stop starting new builds, tests, terminals, or diagnostic subprocesses.
   Preserve the responsive GUI and already-running evidence sources.
2. Record timestamps and cross-application failures from existing logs. If one
   already-running shell remains, capture `sysctl kern.maxproc
   kern.maxprocperuid`, `launchctl limit maxproc`, and a count-only process
   inventory. Do not loop or repeatedly retry a failing spawn.
3. Use prior-boot unified logs and application logs after recovery to separate
   the first observed failure from later victims. Xcode, Codex, or Terminal
   reporting EAGAIN proves their spawn failed, not that they created the leak.
4. Attribute a producer only from retained count/ownership evidence. When the
   exact slot owner was not sampled before the inventory command also failed,
   report it as retrospectively unproven.
5. Repair the owning runner or lifecycle boundary, rerun its original gate
   under a before/after process-count observation, and require no sustained
   growth. Never raise `maxproc`, add blind retries, or kill unknown processes
   to mask an unowned descendant leak.

## Artifact contract

- Default retention is 60 days, measured from the newest readable activity in
  the entire artifact tree. A missing or unreadable tree is `UNKNOWN`.
- Managed project artifacts include Rust `target/`, SwiftPM `.build`, Gradle
  `build/`, web `.next`/`dist`/`out`/safe `build`, and frontend `.turbo`/
  `coverage` directories. `node_modules`, package registries, source trees,
  and unregistered arbitrary temporary directories are not targets.
- Web and frontend output must be proven untracked by Git before it can enter an
  apply plan. A tracked path or unavailable Git answer is skipped.
- Every planned deletion is rechecked immediately before execution: active
  toolchain/test lanes, exact project marker, path boundary, symlink status,
  full-tree age, and inode/size/activity fingerprint must still match.
- Activity in a matching Cargo/Rust, Xcode/Swift, Gradle, Web, or test lane
  defers that lane. If process inventory is unavailable, all artifact deletion
  is deferred.

## Task-owned artifact lifecycle

Any development task that creates an isolated source copy, temporary build
root, task-specific DerivedData, generated-output tree, test sandbox, package
staging directory, or other potentially material filesystem tree owns its
complete lifecycle. This contract is storage- and platform-neutral: it applies
to internal, external, removable, network, container, and virtualized storage
on macOS, Windows, and Linux. Filesystem-specific behavior is diagnostic
evidence, never the shared policy.

Reusable build caches are the exception to task ownership: they belong to the
canonical project and stable cache key, while a task holds only a temporary
single-writer lease. They must stay under the repository's `/.build/` root or
a stable in-repository `packages/<name>/.build/` root.
An exact managed `artifact-run` may create missing descendant directories
component by component after validating the real project root. Every existing
component must be a real directory; symlink or non-directory ancestors fail
closed. This prepares a new cache path without broadening the registered root
or treating a missing parent as evidence that another writer owns the cache.
Task IDs, thread IDs, attempt keys, UUIDs, timestamps, `/tmp`, arbitrary volume
roots, and sibling source copies are forbidden cache identities or locations.
The same project/cache key transfers to a new task after the prior writer
explicitly releases it or a new exact `artifact-claim` proves the reusable-cache
recovery conditions below. That recovery transfers only the writer lease and
leaves the registered cache path and contents in place. An unverified second
writer fails closed.

Two violation classes from the 2026-08-22 storage incident are named so they
can be detected instead of relying on authoring discipline:

- **Misfiled attempt-keyed build tree.** Build trees whose directory identity
  embeds a task, attempt, or retry token — for example sibling `*-compile`,
  `*-compile-<step>` trees or a fresh clean build root per retry — violate
  the stable-cache-key contract even when they sit under `/.build/`. They are
  created per attempt, so normal age-based retention never catches them while
  the project stays active; each retry adds a full tree while old ones wait
  out the idle floor. `artifact-audit` must classify them as
  `misfiled-build-tree`. They never enter scheduled automatic deletion; a
  user-authorized device-maintenance window (`workflows/device-maintenance-window.md`)
  may reclaim one at least 24 hours after its last full-tree activity, with
  the same apply-time fingerprint revalidation as any artifact removal.
- **Unenumerated cache variant.** Purpose variants of a canonical cache
  (for example release/debug derived data) are legal only when enumerated in
  `devrules/memory/build-cache-profile.json`. Ad-hoc free-form siblings such
  as `xcode-derived-data-<improvised-suffix>` are unenumerated variants: the
  creating task must register them as task-owned artifacts with a lifecycle,
  or delete them in its finalizer.

- Before creation, declare the expected run bytes and a recovery reserve, then
  run `devrules idle artifact-preflight --artifact-root <root>
  --required-bytes <bytes> --reserve-bytes <bytes>`. Budgets come from actual
  toolchain/project evidence; devrules does not invent one universal threshold.
- The normal path is intentionally lightweight: preflight and claim use
  filesystem-capacity and exact-path metadata only; heartbeat refreshes
  ownership and rechecks the recovery reserve without recursively walking the
  artifact. A deep inventory is permitted only for an explicit user request,
  failed capacity preflight, evidenced disk pressure, evidenced abnormal
  growth, or evidenced unregistered accumulation. Calendar age alone does not
  trigger a broad workspace walk.
- A trigger authorizes read-only observation or deferring a new material lane,
  never deletion or termination. `artifact-audit` requires one of the supported
  trigger names and explicit roots, reports the largest bounded candidates by
  allocated and apparent bytes, and performs no mutation. Healthy
  `disk-pressure` probes return before the directory walk.
- Daily device maintenance must probe the platform's actual task-temporary
  roots under disk pressure, not only configured source workspaces. macOS
  includes its runtime temp root and `/private/tmp`; Windows uses the device
  `%TEMP%`; Linux/project schedulers include their runtime root, `/tmp`, and
  `/var/tmp`. This is discovery coverage only and does not authorize broad
  deletion.
- Scheduler health requires both current registration/configuration and a
  complete successful wrapper run no older than 36 hours. A fresh installation
  may use one 36-hour first-run grace. Missing execution evidence after that is
  fallback-required even when launchd or Task Scheduler reports the job as
  enabled. The 2026-08-22 incident showed a registered-but-never-successful
  scheduler being carried indefinitely by installation grace while registered
  artifacts accumulated past 200 GB: an unhealthy scheduler with a non-empty
  registry must therefore be reported as a device maintenance backlog item in
  the next session report, configuration drift (`configurationCurrent: false`)
  requires a reviewed template refresh rather than silent divergence, and the
  report repeats each session until the user explicitly repairs or declines
  repair. Installation grace never extends across a second observed failure
  window.
- Prefer one reusable task root and incremental toolchain output. Do not create
  a new full source copy or clean build tree for each retry, item, page, or
  focused test while the existing task-owned tree remains valid.
- Tool-managed storage lanes outside repository roots — for example XcodeBuildMCP
  `~/Library/Developer/XcodeBuildMCP/workspaces/<id>/{test-products,DerivedData,
  result-bundles}`, XCTest test-runner device clones under
  `~/Library/Developer/XCTestDevices`, or CI-style sandboxes under the platform
  temp root — are
  material output of the task that drove the tool. The orchestrating task
  registers them like any other artifact, or the driving workflow adds them to
  its artifact-coverage signals. When they are found unregistered,
  `artifact-audit` reports them as external-tool accumulation: they are Tier A
  candidates only inside a user-authorized device-maintenance window with
  lane-inactive proof, never scheduled deletions. A registry that covers only
  repository paths while multi-gigabyte tool workspaces grow beside it is
  incomplete governance. One carve-out keeps the carve-out bounded: XCTest
  test-runner device clones hold installed-app and device state but never
  evidence, so the device scheduler's artifact plan may reclaim an individual
  clone once it satisfies the shared idle-days floor plus the build- and
  simulator-inactivity gates; any registered evidence bundle inside a tool
  lane still waits for the maintenance-window contract.
- **Evidence-retention execution gap.** A declared `evidence.retain` policy in
  `devrules/memory/build-cache-profile.json` is a contract, not decoration: the
  device scheduler executes it by keeping the newest task-evidence directory
  plus every directory inside the evidence grace window
  (`evidenceGraceDays`, default 14), and reclaiming older task directories as
  `evidenceTask.remove` under the Xcode/Swift inactivity gates. Evidence
  directories are incident records, not bulk archives: full source copies and
  multi-version UI-test snapshots inside one task directory violate the
  evidence contract and must be reduced to patches/summaries plus
  result bundles by the owning workflow. Until that reduction happens, the
  scheduler bounds the worst case inside a task directory: when a suite was
  captured as `<suite>-v1`, `<suite>-v2`, ... only the highest version stays
  current, and older versions beyond the evidence grace floor are reclaimed as
  superseded snapshots under the same Xcode/Swift inactivity gates.
- **Stale dependency accumulation.** Cargo never garbage-collects
  `target/deps` or `target/.fingerprint` when the dependency graph changes, so
  active projects accumulate every historical crate version. The device
  scheduler prunes entries older than `rustStalePruneDays` (default 60) via
  `rustStaleDeps.prune` under the Rust inactivity gate; fresh entries and the
  incremental cache are always preserved. This is same-project hygiene by
  design: cross-project shared target directories are rejected because the
  cargo global lock serializes parallel build lanes and feature-set thrash
  defeats the expected hit rate.
- Repository initialization creates
  `devrules/memory/build-cache-profile.json`, ensures `/.build/` is ignored,
  and initializes `/.build/devrules/`. Apply mode backs up a malformed profile
  under `devrules/memory/migrations/` before replacing it. Tracked commands
  that still compute external or task-specific DerivedData/SwiftPM paths are
  reported as scoped migration work; initialization never guesses an unsafe
  executable rewrite. The profile also records an evidence-based
  `ceilingBytes` for the repository's cumulative `.build` footprint, derived
  from observed full-build evidence rather than a universal constant. When
  cumulative registered plus audited growth exceeds that ceiling, a
  `growth-anomaly` audit and a user report are required even without disk
  pressure — waiting for a full disk converts a governance signal into an
  incident.
- A command that resolves a potentially material custom build/test/staging
  directory through `-derivedDataPath`, `CARGO_TARGET_DIR`,
  `GRADLE_USER_HOME`, `--build-dir`, `--target-dir`, `mktemp -d`, PowerShell
  temporary-directory construction, or an equivalent project setting must run
  through `devrules idle artifact-run` unless the caller already implements the
  same preflight, exact claim, heartbeat, and release finalizer. The runner
  records the resolved absolute path and therefore follows the actual volume;
  it does not infer ownership from an operating-system directory list.
- `artifact-coverage --root <project>` is a bounded, read-only compliance
  diagnostic over Git-tracked command/configuration sources. It reports only
  file paths and signal classes, not command contents or arguments. A clean
  report is supporting evidence, not proof that every runtime-computed path was
  observed; exact `artifact-run`/registry state remains authoritative.
- After creating the exact descendant directory, register it with
  `artifact-claim --project-id <project> --task-id <task> --artifact-id <id>
  --artifact-root <root> --artifact-path <path> --artifact-kind <kind>
  --artifact-lifecycle <class> --required-bytes <bytes> --reserve-bytes <bytes>
  --apply`. Claim rechecks and stores the same non-zero budget, so a successful
  standalone preflight cannot be detached from a later unsafe claim. Heartbeat
  during long work; a breached reserve holds new material lanes and triggers
  read-only diagnosis but does not interrupt the active owner.
- Success, failure, cancellation, and exception paths all enter one
  `finally`/defer/trap boundary and explicitly release the exact artifact with
  `artifact-release --apply`. Release starts protection; it never authorizes
  movement or deletion in the same pass, and the original path remains usable
  throughout the lifecycle release grace.
- Preserve-on-failure is explicit and bounded. Report the registered path,
  current size, reason, owner, and cleanup condition; use a future
  `--retain-until` with `--retention-reason`, then release the artifact. Never
  leave an unregistered diagnostic copy behind or leave it permanently
  `UNKNOWN`.
- Classify ownership intent as `ephemeral`, `reusable-cache`, `evidence`,
  `release`, or `migration-snapshot`. Ephemeral output has at least four hours
  of release grace. Reusable caches, evidence, release output, and migration
  snapshots have at least 24 hours; explicit retention may extend but never
  shorten that floor.
- The first eligible cleanup pass only records a reclaim confirmation while
  leaving the original path untouched. A second grace of at least four hours
  must then elapse with the full-tree fingerprint unchanged before removal can
  be planned. A heartbeat or new release clears the confirmation.
- `release-only` is the default. `owner-exit` is allowed only when the claim
  records an exact owner process identity and the task cannot guarantee its
  finalizer. A missing owner, stale heartbeat, or old directory alone is
  `UNKNOWN`, not deletion authority. A `release-only` claim whose recorded
  owner process no longer exists, whose heartbeat has been cold for at least
  14 days, and whose tree has been equally quiet is an `ORPHANED_CLAIM`: it is
  a report item at session start and in a device-maintenance window, and its
  record may be retired (and its tree reclaimed) only through that
  user-authorized window with full apply-time revalidation — never by the
  scheduled pass. A registry full of `ORPHANED_CLAIM` records is a governance
  failure to surface, not a reason to relax this floor.
- A new exact `artifact-claim` may automatically recover a stale
  `reusable-cache` writer lease without releasing or deleting the cache. Require
  an available managed-process inventory proving the requester identity is
  present and the recorded PID is absent (a reused PID is a hard block), an
  exact recorded owner start time, and a
  heartbeat cold for at least the configured TTL (minimum five minutes) plus
  the owner-exit grace (minimum 240 minutes; current defaults are 60+240).
  Recheck the same project/cache key, path, and root identity, then use
  a fresh build-process inventory to prove no Xcode process targets that
  project and no unassociated Swift writer remains. A known Xcode build for a
  different project may continue; a missing/ambiguous target or unavailable
  inventory blocks recovery. Revalidate these facts under the registry lock
  before atomically transferring only the lease. This path is not cleanup
  authority. The transfer is separate
  from artifact retirement or deletion and applies even when the record uses
  the default `release-only` policy. The 14-day condition above governs
  retirement/reclaim eligibility for an unreleased `release-only` artifact; it
  does not delay an evidence-backed reusable-cache lease transfer. Transfer
  leaves the registered cache path and its contents in place.
- On macOS, a new `reusable-cache` claim may refresh only the recorded root's
  device ID after a host reboot when the exact root path, inode, and birth time
  still match, the recorded writer started before the observed boot, a fresh
  process inventory shows the old writer PID absent and the requester present,
  and (for an already released claim) fresh build inventory shows no writer for
  the cache. An active stale lease must still satisfy the full heartbeat-TTL,
  owner-exit-grace, and build-writer checks above. This refresh updates only
  the root identity as part of the claim; it never moves, clears, or deletes the
  cache. Changed directory identity, PID reuse, missing boot/process evidence,
  non-cache artifacts, and release or cleanup operations remain fail-closed.
- Cleanup revalidates the declared root boundary, root identity, exact owner
  state, lifecycle release grace, separate reclaim-confirmation grace, and
  full-tree identity. A symlink, replaced root, post-release or
  post-confirmation write, PID reuse, unavailable process inventory, or path
  outside the recorded root blocks removal.
- Large recursive deletion must not hold the global registry lock. Revalidate
  the exact tree, atomically stage it under the same registered root while
  holding only the short registry mutation lock, then delete the staged tree
  outside that lock. Persist staged-cleanup state so interruption is resumable;
  an exact released path already absent retires only its stale registry record.
- The registry is device-local and may store exact absolute paths because it
  controls that device only. Tracked rules and config remain path-neutral.
  Capacity and recovery-reserve checks run against every claimed root's actual
  filesystem, including a different internal/external drive or mounted volume.
  Container, VM, and WSL filesystems require the runner/registry inside that
  execution environment or an explicitly exposed host path; host temp-root
  discovery must never pretend to cover an opaque guest filesystem.
  Broad scanning or deleting of `/tmp`, `%TEMP%`, `/var/tmp`, a workspace root,
  home directory, drive root, or arbitrary volume remains forbidden.

### Dependency and migration recovery

- Dependency trees such as `node_modules`, virtual environments, package
  staging, and toolchain caches are deletion candidates only when the exact
  tree is untracked, inactive or released, and a committed manifest plus lock
  or equivalent deterministic restore input has been verified. Without that
  recovery proof they remain report-only, even when large.
- Migration copies exclude regenerable dependencies, build output, DerivedData,
  package caches, and test output by default. A retained source or target
  snapshot uses the `migration-snapshot` lifecycle and records its owner,
  verification purpose, bounded retention time, and the exact acceptance event
  that ends retention.
- Filesystem format, allocation-unit size, removable media, network mounts, and
  container volumes are diagnostic facts. When many small files materially
  amplify physical allocation, report both allocated and apparent size and
  prefer a suitable workspace/cache placement; never encode one filesystem or
  operating system as the shared policy.

## Simulator and storage contract

- Simulator count is a soft target. Shutdown still requires sustained pressure,
  exact owner visibility, lease safety, and one fresh apply-time recheck; it is
  never authorized by count or age alone.
- Simulator leases are exact-resource guards, not project-wide task locks:
  same-project tasks may proceed in parallel unless they would mutate or
  foreground the same UDID. A stale lease record is not proof that another
  task is still running; it remains `UNKNOWN` until a complete evidence path
  resolves it through `lease-reconcile` or an explicitly terminal
  `lease-recover`.
- Host reboot or terminal-owner recovery must prove the exact device inventory,
  process inventory, non-booted state, and absence of targeted and unresolved
  owners. Missing or contradictory evidence defers recovery and preserves the
  lease; elapsed time and idle output never authorize takeover.
- Swap saturation is a named diagnostic signal on macOS, not a measurement of
  current memory pressure or launch headroom. Swap used at or above the
  configured critical percent remains visible beside the effective
  `memory_pressure -Q` free% observation; it cannot by itself block a new heavy
  task or produce a `pressure.escalation` finding. Current pressure still
  requires reliable pressure evidence, and any resulting action must pass the
  lease, owner, soft-target, and apply-time revalidation gates.
- Never erase named device content, delete all unavailable devices, kill
  `CoreSimulatorService`, or globally quit/kill another project's Simulator
  owner as routine cleanup.
- Low-disk emergency cleanup may remove only an independently declared cache
  whitelist. DerivedData and project build trees remain under the central
  artifact gate; a disk monitor must defer them when an active build lane is
  present.
- Registered task artifacts use their separate exact-owner lifecycle above.
  Low disk never shortens ownership or release proof. When preflight cannot
  prove the declared build budget plus reserve, hold the new resource-heavy
  lane and reuse or clean an already owned tree instead.

## Evidence and acceptance

Every maintenance change must leave evidence for:

1. one device scheduler specification and no project duplicate;
2. active/unknown/proven-orphan process classification;
3. artifact candidates, bytes, age, Git tracking result, and deferred lanes;
4. dry-run output with no mutation;
5. apply-time revalidation and focused selftests.
6. process-slot admission, capacity-unavailable/low-headroom cases, and
   owned-descendant cleanup for any runner that launches subprocesses.

Failure to prove any item is a safe defer, not permission to guess.
