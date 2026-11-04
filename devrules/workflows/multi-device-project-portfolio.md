---
description: Maintain one manual global device/project authority, surface unregistered work, and complete auditable cross-device project migrations.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Multi-Device Project Portfolio

Use this workflow whenever a task inspects or changes global project scope,
logical device names, device assignment, project maintenance status, or a
handoff to another development device.

## Authority And Boundaries

The Git-authoritative source contains three conflict-minimized record sets:

- `registry/device-profile-records/` binds one stable logical device name and
  its aliases to zero or more physical runtime device IDs.
- `registry/project-records/` owns one logical project identity, maintenance
  status, exactly one `activeDeviceId` as the primary Git/synchronization
  anchor while maintained/paused, every known device/path copy, Git repository
  identities, and a bounded overview-document index. `assignedDeviceId` remains
  an equal compatibility alias. The primary anchor does not restrict ordinary
  development to one machine.
- `registry/project-event-records/` owns immutable hash-chained migration
  events. One file is one event, so devices never rewrite a shared history
  array.

The manual portfolio is the only authority for maintenance scope and device
assignment. Workspace/device registry shards are observed topology. The
device-local activity ledger and repository discovery are compatibility
observations only and are disabled for default selection. They must never add,
remove, reassign, or reactivate a portfolio project.

All commands are dry-run unless `--apply` is present. They validate the entire
portfolio before the first write, take the portfolio lock for applied
mutations, and validate again before success. A malformed record, ambiguous
alias, duplicate runtime binding, duplicate project identity, unknown device,
invalid migration transition, broken sequence, hash mismatch, or assignment
that disagrees with completed history blocks mutation.

## Normal Task Entry

At SessionStart or before project work, inspect the exact Git root:

```bash
devrules projects inspect --repo . --json
```

The inspection is read-only. Its non-current result is maintenance evidence,
not a business-task question or completion gate. SessionStart reports only the
bounded status; the first prompt-time observation writes one device-private,
deduplicated pending-decision record. An ordinary product, research, creative,
or implementation task receives no inline confirmation request and continues.

Interpret the result inside the dedicated project-maintenance/operator task as
follows:

- `registered`: continue under the identified current logical device.
- `location-unclaimed`: the logical project is uniquely recognized, but this
  exact path is not yet recorded. A dedicated project-maintenance task may
  claim the exact root after an explicit decision; an ordinary business or
  child task treats the path as a checkout and must not claim it.
- `project-unregistered`: process the queued portfolio-admission decision. Do
  not auto-add based on a scan, do not ask from the originating task, and do
  not add a task worktree merely because its directory is unfamiliar.
- `device-unregistered`: bind the physical runtime ID to the user's intended
  logical device before inferring ownership.
- `device-mismatch`: the current logical device differs from the project's
  primary synchronization anchor. Use the current device ID for this task and
  keep the primary ID as Git ownership/synchronization evidence; do not
  silently reassign it. A known current device remains eligible for ordinary
  development. Dirty or diverged Git state remains a separate publication
  gate.
- `migration-pending`: inspect history and finish or cancel the open chain
  before treating the current device as authoritative.
- `outside-maintenance`: respect `archived` or `excluded`; route any status
  change to the same maintenance decision queue.
- `portfolio-invalid` or `portfolio-unavailable`: fail closed for inference and
  repair/configure the authority first.

Add and status operations are explicit:

```bash
devrules projects add --name <project> --repo <exact-root> --device <logical-device> --apply --json
devrules projects claim --repo <exact-git-root> [--project <logical-project>] --apply --json
devrules projects reconcile-registry --apply --json
devrules projects set-status --project <project> --status maintained|paused|archived|excluded --apply --json
devrules projects device-bind --device <logical-device> --runtime-device-id <runtime-id> --apply --json
```

The operator/DRO maintenance task consumes the unified queue with:

```bash
devrules projects pending-decision list [--repo <exact-root>] --json
devrules projects pending-decision resolve --id <id> --disposition accepted|completed|declined|superseded --apply --json
```

Queue identity is derived from the exact repository, decision kind, and stable
subject. Repeated observations update one private record. A resolved unchanged
item remains resolved. Queue state is never a workflow-session obligation and
cannot block the originating task's `Stop` event.

If the queue cannot be read or updated, the maintenance context reports
`unavailable` instead of an empty result. Diagnose the existing queue without
discarding its records; ordinary business tasks remain independent. Observation
and applied resolution share one non-waiting per-decision lock. A competing
writer fails without replacing the current record or reopening a resolved item.
Read-only listing and resolution previews create no lock. An interrupted writer
may leave its PID-stamped lock; the maintenance owner must verify that writer
has stopped before explicitly removing that exact lock. Never steal locks or
discard decision records automatically.

`maintained` is the default automatic template-convergence set for the assigned
device. `paused` stays visible but is manual-only. `archived` and `excluded` are
outside maintenance. Absence from the table means unknown, never inactive.

## Project Identity And Device Copies

One record represents one logical project even when its display name, local
directory name, and Git repository name differ. Matching is conservative:

1. an already claimed exact path wins;
2. an already verified Git owner/repository identity may recognize a later
   differently named copy;
3. a unique exact or separator-insensitive display/alias/directory/repository
   name may recognize the project;
4. the first mismatch or any ambiguity requires `--project`; it is never
   guessed and never auto-added.

`projects claim` inspects only the exact Git root supplied. It records the
current bound logical device, canonical path, directory name, sanitized origin,
branch, repository identity, and the existence of a fixed set of overview
documents such as `README.md`, `PRD.md`, `AGENTS.md`, and project-truth/profile
documents. It never reads their contents. The location status is retained for
history and compatibility, while the current device ID is the authoritative
identity for the running task; claiming a path does not silently change the
project's primary synchronization anchor.

A known project location on another registered device is a supported product
checkout, not an unregistered project and not an implicit migration request.
It may enter the cloud-first, PR-like Git lane in
`workflows/git-multi-device-sync.md`; the portfolio continues to expose the
primary synchronization device as `activeDeviceId`, and ordinary development
must not silently rewrite that anchor. An explicit reassignment remains the
owner-authorized `projects move --user-authorized --apply` path.

### Parallel development without a global freeze

For deliberate work on more than one registered checkout, create a bounded
`project-parallel-coordination-request` and inspect it with:

```bash
devrules projects coordination plan --file <request.json> --json
```

The read-only plan requires declared absolute checkout roots, full base
revisions, explicit path ownership, and one publication owner on the active
device. It hashes local paths in output and blocks reused online checkouts,
online base-revision drift, and overlapping online write surfaces. The
publication owner still revalidates each received commit against the current
repository before integration; a declared path is not filesystem proof. Offline devices
remain advisory and never freeze current work or release; they reconcile from
the later authoritative revision when they return. Contributors hand off one
isolated commit plus task-delta evidence, and only the active publication owner
may integrate and release. The plan does not create another project, promote a
secondary location, attest every device, or mutate portfolio/repository state.

`projects reconcile-registry` is an explicit one-shot import of already stored
`registry/workspace-records/*.json` observations. It performs no filesystem
scan, accepts only uniquely matched registered projects on bound devices,
records every distinct observed path, and reports unbound/unmatched/ambiguous
rows as skipped. Observations can add evidence and secondary locations but
cannot add a logical project or change its active device.

`projects list --device <device>` includes both projects actively developed on
that device and projects with a known location there; each project still
exposes `activeDeviceId` and per-location status so the synchronization anchor
remains explicit.

### Cloud work handed back to a local Agent

When a cloud audit or cloud development phase leaves a local-only task, use the
registered device workspace roots as the only search boundary. Resolve the
exact Git owner/repository first, then the exact portfolio location, and use a
directory name only when the handoff explicitly permits a unique fallback:

```bash
devrules cloud-local-project resolve --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project plan --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project apply --input <cloud-local-project-handoff.json> --apply --json
```

An existing match is reused in place. If no match exists, the plan chooses a
registered repository workspace for the current device and `apply` clones the
project into a new child directory without replacing any existing path. The
default chooser prefers the workspace with current project coverage and keeps
the devrules source workspace out of automatic materialization when another
registered repository workspace is available. Ambiguous identity, an
unavailable root, a destination collision, or a source URL containing embedded
credentials stops this local lane. After a successful match or clone, the
local Agent runs project inspection, Git preflight, and the deferred audit or
development commands; the clone itself is not runtime or provider proof.

If the deferred work or its cloud continuation uses the local DevSpace/MCP
endpoint, this handoff also consumes the endpoint readiness contract from
`workflows/devspace-chatgpt-mcp-setup.md`. The receiving device must read back
the matching `profileId`, `deviceCode`, Cloudflare account/zone, tunnel and
hostname, then verify local/public health, MCP auth, OAuth metadata, DNS/route,
and tunnel connection status. `ready` permits the dependent step; `degraded`
requires explicit acceptance of the recorded fallback; `down`, `unverified`,
or `blocked` stops only endpoint-dependent work. A local project match does
not prove that Cloudflare can reach it.

### Logical project versus task checkout

The portfolio record is the identity of the logical project. A primary path,
known secondary path, linked worktree, Codex task checkout, branch, and
temporary path are locations or execution surfaces under that identity; none
creates a new project or erases the project's device/account context. A child
task must carry the parent's `projectId`, canonical root, logical device,
checkout role, and non-secret service-account snapshot, then re-read the
current authorities on entry. A `project-unregistered` result from a task
checkout is therefore a context-reconciliation signal, not evidence that the
user needs to register a new project or repeat an account answer.

`projects claim` is a maintenance mutation. When its exact root is a linked Git
worktree, it requires an explicit `--project <logical-project>` unless that
exact location is already recorded. This prevents an ordinary child task from
turning a temporary checkout into a duplicate project. The command never
changes `activeDeviceId`; device reassignment still uses the migration state
machine above.

## Migration State Machine

The normal successful chain is:

```text
migration-intent-detected? -> migration-requested -> source-ready
  -> destination-confirmed -> migration-completed
```

Any open state may transition to `migration-cancelled`. A project may have only
one open migration. The project assignment changes only after destination
confirmation; intent, request, and source-ready do not change it.

When the same user explicitly controls both devices, the target device may use
an owner-authorized direct promotion. This is a deliberate exception to the
two-device readiness handshake, not an inferred shortcut: run it on the target
runtime with `--user-authorized` and identify the exact target repository:

```bash
devrules projects move --project <id-or-name> --to-device <target-device> \
  --repo <exact-target-root> --user-authorized --apply --json
```

The command appends the same auditable request/readiness/confirmation/completion
chain atomically, promotes the target location to the one `active` location, and
retains every previous device/path copy as a known secondary location. It does not require the
source device to be online, does not delete or clean the source copy, and rejects
execution unless the current runtime is bound to the target device. If the target
already has exactly one registered location, `--repo` may be omitted; otherwise
the exact path is required. A dry-run is available before `--apply`.

1. When a prompt says that development will move/switch/handoff to another
   device, the host hook writes a private local intent receipt. It stores the
   project/device identities, source surface, time, and `sha256` prompt digest,
   but never the raw prompt.
2. Route the receipt to the dedicated project-maintenance/operator queue and
   reconcile it there:

   ```bash
   devrules projects intent-apply --intent <receipt.json> --apply --json
   ```

   If the target name was absent or ambiguous, the operator proxy resolves the
   bounded project choice when project truth supplies a defensible default; a
   genuinely human-only choice is escalated from that dedicated task only.
   Continue the same open chain with `projects move --migration <id>` after the
   decision is resolved. The originating business task never waits for this
   maintenance branch.
3. After project-native tests and the exact Git handoff are complete on the
   source device, mark it ready:

   ```bash
   devrules projects ready --migration <id> --note <evidence-summary> --apply --json
   ```

4. On the target physical device, fetch/verify the handed-off revision and run:

   ```bash
   devrules projects confirm --migration <id> --repo <exact-target-root> --apply --json
   ```

   The command rejects confirmation from any runtime not bound to the target
   logical device. A successful confirmation appends both
   `destination-confirmed` and `migration-completed`, retains old active
   locations as known secondary locations, promotes or records the destination path as the one
   `active` location, and updates `activeDeviceId`.
5. For the explicit same-owner path above, the source-ready and destination
   confirmation steps are recorded by the target-side `projects move` command;
   the source runtime need not participate. User authorization is the evidence
   for waiving source-device readiness, while the target runtime and exact path
   still remain mandatory.
6. If the handoff is abandoned, append a cancellation rather than deleting or
   rewriting earlier events:

   ```bash
   devrules projects cancel --migration <id> --note <reason> --apply --json
   ```

## Default Updater Selection

Scheduled and ordinary one-shot template updates read the manual portfolio and
resolve only projects assigned to the current logical device. Declared active
locations are tried first; project display name/aliases under registered
workspace roots are bounded fallbacks. No directory-wide repository scan or
activity-ledger read occurs in the default lane.

Repository observation remains a separate read-only diagnostic:

```bash
devrules registry inspect --root <workspace> --observe --json
```

Updater execution never promotes observed repositories into scope. Add or
update the project maintenance record first; the next manual or scheduled run
then resolves that registered device/path copy.

## Acceptance

A portfolio change or migration is accepted only when all applicable evidence
passes:

- `devrules projects doctor --json` reports `pass` and expected device/project/
  event/open-migration counts.
- Every runtime binding and human-facing alias resolves to exactly one logical
  device; every maintained/paused project resolves to one active logical
  device, with at most one `active` path and any number of known secondary
  locations.
- Project names/aliases are globally unambiguous; locations accept native
  Windows and POSIX absolute paths on every host.
- An unregistered project/device produces an advisory and no inferred write.
- A known current device whose ID differs from `activeDeviceId` produces the
  multi-device Git-lane advisory and remains eligible for ordinary development;
  it does not create a project-location pending decision, change
  `activeDeviceId`, or auto-run template convergence.
- Directory/repository/display-name differences require one explicit first
  claim; later exact repository-identity recognition is deterministic, and
  ambiguity produces no write.
- `doctor` reports location, secondary-location, repository-identity,
  overview-document, and projects-without-location completeness counts.
- Default updater selection reads only manual records; activity and workspace
  scans are demonstrably untouched. Paused records are manual-only.
- Every migration event hash and previous-event reference validates; tampering
  fails `doctor`.
- Destination confirmation is rejected on the source runtime and succeeds only
  on the bound target runtime.
- After completion, project assignment and locations agree with the last event,
  and no migration remains open.
- Personal-data audit confirms the records contain no credentials, raw prompts,
  transcripts, browser data, or secrets.

Last updated: 2026-08-24
