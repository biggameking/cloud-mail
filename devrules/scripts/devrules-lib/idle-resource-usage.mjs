export function usage() {
  return `idle-resource-maintenance.mjs

Usage:
  node devrules/scripts/idle-resource-maintenance.mjs status [--root <dir>] [--json] [--detail]
  node devrules/scripts/idle-resource-maintenance.mjs pressure [--json] [--apply]
  node devrules/scripts/idle-resource-maintenance.mjs process-capacity [--process-slot-reserve 128] [--process-slot-warn-percent 15] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs host-companion-audit [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs plan [--root <dir>] [--idle-days 60] [--soft-booted-target 3] [--memory-pressure-free-warn-percent 15] [--simulator-reuse-grace-minutes 60] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs apply --apply [same options as plan] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs install-agent|ensure-agent [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs uninstall-agent [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs agent-status [--json]
  node devrules/scripts/idle-resource-maintenance.mjs process-gates|process-status|process-plan [--json]
  node devrules/scripts/idle-resource-maintenance.mjs process-cleanup --apply [--json]
  node devrules/scripts/idle-resource-maintenance.mjs process-claim|process-heartbeat|process-release --project-id <id> --task-id <id> --pid <pid> [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-preflight --artifact-root <dir> --required-bytes <n> --reserve-bytes <n> [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-status|artifact-plan [--artifact-file <file>] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-audit --audit-trigger explicit|disk-pressure|preflight-failed|growth-anomaly|unregistered-accumulation --root <dir> [--audit-limit 20] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-coverage --root <project> [--root <project>] [--coverage-max-files 5000] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-run --apply --project-id <id> --task-id <id> --artifact-id <id> --artifact-root <dir> --artifact-path <dir> --artifact-kind <kind> --artifact-lifecycle <class> --required-bytes <n> --reserve-bytes <n> [--artifact-heartbeat-seconds 300] [--run-cwd <dir>] -- <executable> [args...]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-claim --project-id <id> --task-id <id> --artifact-id <id> --artifact-root <dir> --artifact-path <dir> --artifact-kind <kind> --artifact-lifecycle <class> --required-bytes <n> --reserve-bytes <n> [--artifact-orphan-policy release-only|owner-exit] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-heartbeat|artifact-release --project-id <id> --task-id <id> --artifact-id <id> [--retain-until <iso> --retention-reason <text>] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs artifact-cleanup --apply [--artifact-file <file>] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-status [--project-id <id> --task-id <id> --udid <udid>] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-migrate-families [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-claim --project-root <repo> --project-id <id> --task-id <id> --udid <udid> [--source-udid <persistent-udid> --disposable-reason <reason>] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-heartbeat|lease-reserve-manual|lease-release --project-id <id> --task-id <id> --udid <udid> [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-release-task --project-id <id> --task-id <id> [--udid <udid>] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-reconcile [--project-id <id> --task-id <id> --udid <udid>] [--lease-heartbeat-ttl-minutes 60] [--simulator-lease-orphan-grace-minutes 240] [--simulator-reuse-grace-minutes 60] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lease-recover --project-id <id> --task-id <id> --udid <udid> --owner-state terminal --recovery-reason <reason> [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs priority-status [--project-id <id> --project-root <repo>] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs priority-set --project-id <id> [--project-root <repo>] [--score 4..10] [--lifecycle development|launched] [--reason <text>] --apply [--json]
  node devrules/scripts/idle-resource-maintenance.mjs priority-clear --project-id <id> --apply [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-status [--lane <name>] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-configure --lane <name> --capacity <n> [--apply] [--json] (fixed lanes only; ios-heavy is live)
  node devrules/scripts/idle-resource-maintenance.mjs lane-claim|lane-heartbeat --lane <name> --project-id <id> --task-id <id> --attempt-key <key> [--retry-scope <scope>] [--retry-reason <one-line-diagnosis>] [--attempt-id <sha256> --dependency-digest <sha256>] [--ready-reservation-minutes 3] [--no-wake] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-yield --lane <name> --project-id <id> --task-id <id> --attempt-key <key> [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-release --lane <name> --project-id <id> --task-id <id> --attempt-key <key> --outcome passed|failed|blocked|cancelled [--ready-reservation-minutes 3] [--no-dispatch-ready] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-reconcile --lane ios-heavy [--ready-reservation-minutes 3] [--no-dispatch-ready] [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs lane-watchdog --lane ios-heavy [--apply] [--json]
  node devrules/scripts/idle-resource-maintenance.mjs heavy-run --project-id <id> --task-id <id> --attempt-key <key> --workload-kind xcode-build|xcode-test|xcode-ui-test|xcode-archive|simulator-boot|android-build|android-instrumentation|android-emulator-boot [--retry-scope <scope>] [--retry-reason <one-line-diagnosis>] [--resource-weight 0.1..4.0] [--set-env NAME=VALUE ...] [--run-cwd <dir>] -- <executable> [args...]

macOS: Simulator boot pressure, unavailable device reporting, Simulator.app quit when
idle, DerivedData and CoreSimulator/Caches age prune.
Workspace roots: stale Rust target/, SwiftPM .build, Gradle build/, web .next/dist/out/build, and frontend .turbo/coverage directories.
\`pressure\` is the fast path (simulators/processes only; no disk walks).
JSON output summarizes the host process inventory and long report lists;
add --detail for every sampled process and report.
On macOS, process-slot admission preserves both a fixed and percentage reserve
below the effective user/global maxproc limits. Inventory failure, including
EAGAIN, fails closed for new heavy work. It never terminates unknown processes.
Device scheduler runs the no-disk-walk pressure path and exact released-artifact
cleanup daily. It never starts a broad workspace scan merely because a calendar
day elapsed. Full project inventory requires an explicit supported trigger.
Task-owned build, test, generated-output, and isolated-workspace directories are
never discovered on the normal path. Prefer \`artifact-run\` for a material command:
it preflights the actual artifact volume, creates or reuses one exact descendant,
claims it, heartbeats while the child runs, and releases it from a finalizer on
success, failure, interruption, or spawn error. Direct claim/heartbeat/release
remains available for integrations that already own an equivalent finalizer.
The read-only \`artifact-coverage\` command inspects bounded Git-tracked command
sources and reports custom path signals that lack a lifecycle wrapper; it never
grants deletion authority. Cleanup
revalidates owner state, root identity, full-tree identity, lifecycle release
grace, and a separate reclaim-confirmation grace before removal. Release never
moves the path in the same pass. A triggered \`artifact-audit\` is read-only and reports allocated plus
apparent size; its threshold never grants deletion authority. The same contract
is available on macOS, Windows, and Linux.
Simulator count is a soft target. Shutdown requires sustained macOS pressure or
lag corroborated by reliable pressure samples, exact owner visibility, and a
one-hour post-release reuse grace followed by a fresh apply-time recheck.
Thresholds: config.json idleResourceMaintenance, then CLI flags. Legacy
--max-booted and --memory-free-warn-percent aliases remain accepted.
Simulator task leases live in a device-local registry. A claim verifies the UDID
against simctl and serializes the exact device; the project profile may also
limit persistent iPhone/iPad family slots, but neither rule is a project-wide
mutex, so unrelated same-project tasks continue in parallel. A disposable claim additionally binds the exact
persistent source selector, source/target family, runtime, device type, and an
authorized profile reason; it never leases or mutates the persistent source itself.
unknown device families fail closed. Lease mutation is dry-run unless --apply is
present; manual reservations are explicitly time-bounded. \`lease-reconcile\` records
host-reboot interruption only when complete simctl and process inventories prove
the exact device is absent and unowned. A stale heartbeat alone remains UNKNOWN
until the exact device is observed Shutdown, controller and unresolved-owner
inventories are complete, and the heartbeat has exceeded the configured orphan
grace. That automatic path releases only the resource slot, preserves task state,
and starts normal reuse grace; active/queued/ready execution-lane entries,
booted devices, unavailable inventories, and unresolved owners remain protected.
\`lease-recover\` is an explicit terminal-owner path requiring exact identity and
the same complete absence evidence; it records reuse grace instead of deleting
history.
Use the optional project/task/UDID fields with \`lease-status\` or
\`lease-reconcile\` to obtain a requester-scoped ownership view. It labels the
current task's exact lease, same-project work on another UDID, foreign exact
resource conflicts, released history, and unscoped records separately. An
unscoped report is not evidence of another task and must not be narrated as a
project-wide block. A booted or incompletely observed stale lease remains
UNKNOWN; elapsed time alone never authorizes takeover, but complete Shutdown /
no-owner evidence plus the bounded orphan grace authorizes a resource-only
release without requiring the task itself to have emitted a terminal marker.
\`heavy-run\` normally passes through the launcher environment. A caller may add a
non-secret deterministic child flag with repeated \`--set-env NAME=VALUE\`; the
machine-readable result reports names only and never values. Use the credential
service boundary for secrets instead of putting them on a command line. This
overlay changes only the child process and does not bypass resource, identity or
production gates.

Heavy execution lanes use a separate device-local priority registry. There is no
implicit global \`ios-heavy\` capacity of one; each new claim uses one live
memory/process resource snapshot, counts actual \`xcodebuild\`/\`xctest\`
process groups even when they lack a registry owner, and reports the current capacity plus its
adaptive profile and soft upper bound. The hardware-derived capacity is a
cold-start baseline; each host learns upward only from rate-limited real demand
with healthy live signals and backs off faster after repeated pressure. Its
bounded private profile is not synchronized across devices or platforms. A
claim must return \`startAllowed: true\` before the
process starts. A queued Codex task registers its exact task ID, working
directory, and executable when \`CODEX_THREAD_ID\` is available; \`--no-wake\`
disables that registration. Queued and repeated claims return immediately
without admission or caller polling. Release and the device-local queue-gated
\`lane-watchdog\` fallback promote every waiter covered by newly available
capacity and emit bounded \`resource-ready\` reservations. The dispatcher starts
exactly one detached \`codex exec resume\` for each reservation and the resumed
task must consume it with one matching claim. An unconsumed reservation expires
after the configured lease (default 3 minutes), returns to the queue tail, and
cannot hold capacity indefinitely. A wake that started but did not produce a
matching claim is automatically disarmed on expiry, so it cannot create repeated
resume processes or keep winning the same slot; the task may register a fresh
wake target during its next natural claim. A failed or untrusted wake also
releases the reservation and removes the unreachable wake target before requeueing. Elapsed
time never reclaims an active owner. Registry schema migration, expired-ready
cleanup, and device-local executable-trust initialization occur automatically on
the first applied lane/watchdog path after a compatible devrules upgrade. An
already opted-in maintenance scheduler is refreshed from the activated release;
an unregistered device is not opted in implicitly.
Automatic project scores range from 4 to 8 and use device-local cross-tool
activity. Explicit 10 and 9 bands stay above launched projects; launched projects
stay above ordinary development projects. Within a band, six-hour waiting-age
increments prevent lower scores from starving behind newly arrived same-band
peers while equal ranks remain FIFO.
When live capacity cannot expand, a strictly higher-priority waiter may request
one lower-priority active owner to cooperate. The owner may run \`lane-yield\`
only at a native safe checkpoint; the scheduler never kills an in-flight build,
test, unknown process, or foreign owner.
The fallback runs every configured interval (default 1 minute while the opted-in
device scheduler is installed). It first
reads only the tiny lane registry and skips memory/process sampling when no
queued or expired-ready work exists; it starts no model unless reconciliation
produces a newly dispatchable reservation.
Writes require --apply. Never erases named Simulator device content by default.`;
}
