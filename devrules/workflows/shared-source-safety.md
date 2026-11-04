---
description: Loss-resistant synchronization and release planning for a mutable devrules source directory shared across multiple devices.
ownership: shared
governs: device
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
compile:
  pi:
    mode: observe
    scope:
      source-root-only: true
    escape: "hooks.local.json, memory/**, docs/** and ordinary project files stay routine; only the shared authority surfaces are checkpoint-protected."
    protect:
      - tools: [edit, write]
        path: 'devrules/routing/**'
        remediation: "Author routing changes in the catalog manifests and compile; for direct source edits run `devrules source checkpoint` first and `devrules source reconcile` after (workflows/shared-source-safety.md)."
      - tools: [edit, write]
        path: 'devrules/registry/**'
        remediation: "Registry state is checkpoint-protected on the mutable shared source; classify and checkpoint unique bytes, then reconcile (workflows/shared-source-safety.md)."
      - tools: [edit, write]
        path: 'devrules/hooks/hooks.json'
        remediation: "hooks.json is generated; author in routing/root.json + routing/domains/*.json and run the catalog compile instead of editing the registry (hooks/README.md)."
---

# Shared Mutable Source Safety

Use this workflow for the mutable GitHub clone returned by
`devrules location source`. GitHub `origin` is the committed-history authority.
There is no fixed primary device: every enrolled device may contain unpublished
source. A file-synchronization product, if still present, is an out-of-band
copy layer and not a second source-control authority.

## Authority Layers

These layers serve different purposes and must not overwrite one another:

1. The mutable source directory contains the newest observed development bytes.
2. A device-local checkpoint outside the source directory preserves those
   bytes if an out-of-band copy layer later replaces the shared copy.
3. `.devrules-source-journal/` carries a second ignored checkpoint through any
   remaining file-synchronization service.
4. The configured Git upstream is authoritative only for committed shared
   history.
5. An annotated `v<version>` tag is the activation signal for a stable release.
6. The installed immutable runtime is the only source used for automatic
   project convergence.

An ambiguous request such as “update devrules to the latest version” updates
the immutable runtime from the newest verified release tag. A successful
`--apply` then reconciles the configured GitHub `sourceRoot` with `origin`
through `source reconcile`: fast-forward or a conflict-free merge only, never
reset, force checkout, stash, or rebase. Dirty, ahead, or conflicting source
is reported as `sourceSync` and does not roll back the new runtime. Explicit
shared-source maintenance still follows the commands below.

## Scope of this gate

This gate protects mutable source and release authority, not every consuming
project. Dirty/ahead/unpublished/tag-incoherent source restricts only operations
whose safety or publication proof is unresolved; safe inspection, checkpointing and task-owned repair remain allowed
within the existing authority and state machine. Do not block the maintenance
needed to repair the condition itself.

A verified immutable release may be applied while unrelated source work remains
preserved. Product fixes and cloud PR work continue independently. Block a target
step only when it names the unreleased source revision/paths it requires and
proves the verified release is insufficient. Keep that exact `source-contract`
dependency under the delivery owner; a dirty status alone never creates it.

## Consumer-triggered Maintenance And Resumption

`source publish-readiness` and attempted post-apply `sourceSync` now expose an
additive `continuation` projection implemented by
`scripts/devrules-lib/source-maintenance-continuation.mjs`. It names the existing
owner/workflow, phase, next action, observed fingerprint, inherited delivery
lane, DevSpace assistance and original-goal resumption. It is routing-only:
no executor, scheduler, queue, new lifecycle, mutation or publication approval.
Older reports without this field use this same procedure; no new runtime is
required merely to understand the existing source condition.

1. Bind the original project goal and source/runtime identities. Inspect source
   state and checkpoint dirty/ahead bytes before source mutation. Failed
   preservation/identity proof stops the affected mutation, not safe diagnosis.
2. Reuse the existing carry-over/task record and active maintenance owner.
   Classify task-owned work, another owner's active work, completed unintegrated
   work and unknown artifacts. Repair bounded authorized task-owned causes now.
   Do not auto-commit unknown edits, duplicate a maintenance PR, or treat a
   checkpoint as integration/acceptance. An active owner gets one precise
   dependency and resume trigger; independent consumer work continues.
3. Use `code-change.md` for implementation, this source state machine for safe
   reconcile, and `git-multi-device-sync.md` plus
   `rules/git-topology-minimization.md` for accepted integration and closeout.
   Keep unfinished independent work retained rather than publishing it to
   manufacture a clean source tree.
4. Inherit the task's execution lane. Cloud/API/hosted changes remain on the
   existing real Draft PR under `cloud-github-development.md`. For required
   local inspection, tests or apply, discover and invoke available DevSpace
   read-only preflight before deferral. Verify device, exact repository, allowed
   absolute path and active tasks. `devspace-chatgpt-mcp-setup.md` owns endpoint
   recovery; this receipt never authorizes credentials, new tunnels or wider
   roots. Tool absence, connection failure and path rejection stay distinct.
5. After owned work is accepted, follow publication readiness and the release
   contract below. Never fix a missing/mismatched tag by moving it or publishing
   unrelated unfinished changes. Runtime, source settlement and release
   acceptance remain separate observations.
6. Apply only a verified immutable release through the existing transaction and
   ownership policy. Perform required framework/structure adaptation through
   `project-directory-contracts.md`, preserve project behavior and repair
   task-owned compatibility failures. Rerun the exact failed gate; re-read
   runtime/project identity and verify affected behavior before original-goal
   resumption. A blocked post-apply source sync does not undo a successful update.
7. Close the owned workspace/branch delta through the Git owner. Unknown device
   and PR coverage remains unknown; resumption guidance is not global settlement.

The first unresolved observation needs a concrete disposition and next action.
Only a real owner/user-presence/external boundary may park the dependent action
in the existing workflow session. On resume, compare source content,
carry-over/owner state, release identity and endpoint evidence. Unknown
fingerprints require observation; fresh mutation preflight remains mandatory.
Do not repeat repair/apply or unrelated audits on unchanged evidence. A new
date alone is not progress; an actual acceptance expiry may require a new audit.

## Commands

```bash
devrules source status --fetch --json
devrules source checkpoint --apply --json
devrules source reconcile --apply --json
devrules source publish-readiness --json
```

All mutation commands default to dry-run. `status` and `reconcile` fetch the
configured upstream before classifying state. Reconciliation operates on the
source root, not the active runtime.

Treat any file-sync product as an out-of-band synchronization layer, not as a
second source-control authority. It may copy another device's uncommitted bytes
into this worktree, rewrite a tracked file between two commands, or leave a
provider sidecar without changing Git ancestry. `source status` therefore
reports both `syncConflictReplicas` with canonical/upstream comparisons and
`externalSyncArtifacts` such as provider sidecars, placeholders, or partial
files. Preserve a dual checkpoint, then quarantine only the reviewed artifact
or manually merge distinct replica content before retrying reconciliation.
Never delete or overwrite an item from its filename pattern alone.

Provider artifacts are useful evidence but are not the full safety boundary:
an external synchronizer can rewrite an ordinary tracked path without leaving
one. Bind every staged plan, test receipt, commit, and publication step to the
exact source fingerprint; re-read HEAD, upstream, index tree, changed paths,
file kinds, modes, sizes, and hashes immediately before mutation. A fingerprint
change invalidates the plan even when `git status` names the same paths.

## State Machine

| Observed source state | Required behavior |
| --- | --- |
| clean and equal to upstream | No write |
| dirty and equal | Create both checkpoints; do not pull |
| clean and behind | Fast-forward only |
| dirty and behind | Checkpoint first, then fast-forward only when Git proves the local changes remain merge-safe; if file sync already materialized the remote bytes, advance the baseline only after an isolated merge-tree proves the worktree is the exact conflict-free combination |
| ahead, clean or dirty | Checkpoint; keep local history and bytes; do not pull |
| clean divergence | Checkpoint, calculate a merge tree without touching the worktree, then create an explicit two-parent merge only if conflict-free |
| dirty divergence | Checkpoint, preserve the worktree, and block automatic integration |
| synchronized conflict replica or external-sync artifact | Create both checkpoints, preserve the signal, and block integration until reviewed quarantine or manual merge |
| unfinished Git operation, unsafe untracked secret, unsupported object, unknown relation, or failed fetch | Preserve whatever can be preserved and block mutation |

No source automation may use reset, force checkout, forced branch movement,
silent stash, destructive clean, rebase, or overwrite-copy as reconciliation.
A failed fast-forward or merge calculation must leave the source worktree and
branch unchanged.

## Checkpoint Contract

Before any source integration that could change tracked bytes, create:

- a private device-local checkpoint under
  `~/.config/devrules/source-checkpoints/`; and
- an ignored shared mirror under `.devrules-source-journal/`.

Each checkpoint records the exact repository identity, device identity, HEAD,
upstream SHA, changed paths, missing paths, symlinks, content hashes, state
fingerprint, and an ahead-commit Git bundle when applicable. Directories use
mode `700` and files use mode `600`. Secret-like untracked files and unsupported
filesystem objects block copying and therefore block reconciliation.

Checkpoint payloads are content-addressed by device and source fingerprint.
Repeating the command for an unchanged fingerprint validates and reuses the
existing dual copy instead of writing another full snapshot. If exactly one
validated copy is missing, it is reconstructed from its verified peer. An
invalid or disagreeing existing copy blocks reconciliation and is never
silently replaced; a changed source fingerprint creates a new recovery point.

The source fingerprint is revalidated before and after capture. A change during
capture produces preserved-but-stale evidence and requires a fresh inspection;
it never authorizes integration.

This gate protects Agent and devrules operations. It cannot intercept a human
running raw destructive Git commands, nor can it reconstruct bytes that a
file-sync service overwrote before any device observed and checkpointed them.
Therefore every source-maintenance session begins with `source status`, and
every dirty/ahead state is checkpointed before further work.

## Unfinished Work After Updating

An installed release and preserved local source are separate outcomes. Inspect
`repo carry-over --fetch` and save reviewed observations with `--apply` before
claiming settlement. Local checkpoints are recoverability evidence only.
Unpublished work is not promised to the next release until its exact content
has been integrated and accepted; retain unfinished items with their next step.
Use the persistent carry-over contract in
`git-multi-device-sync/carry-over-review.md`.

## Automatic Version And Tag Decision

The Agent owns the release decision after implementation rather than asking the
user to choose a version:

- a commit with an explicit breaking marker requires the next major version;
- a completed backward-compatible `feat` requires the next minor version;
- compatible fixes, documentation, tests, and refinements require the next
  patch version;
- the highest required increment since the latest annotated release tag wins.

`source publish-readiness` derives the candidate from commits after the latest
annotated release and checks `template.json`, the CLI version, revision,
changelog heading, branch publication, and annotated local/remote tag state.
Conventional-commit text proposes the SemVer floor; it does not prove feature
completeness.

Feature completeness requires all of the following:

1. the current Goal and acceptance criteria are satisfied;
2. the task delta contains no unexplained or unintended paths;
3. focused regression tests and routed audits pass;
4. the final diff and release notes describe one coherent stable capability;
5. known blockers are resolved or explicitly keep the work unreleased.

When complete, align the monotonic revision and version surfaces through the
applicable Git delivery lane; cloud changes remain PR-first. After accepted
integration on the configured default branch and within current publication
authority, run source and repository publication readiness, push the branch,
create/push the annotated tag, pass release audit, install the immutable runtime,
and converge registered projects. A tag is never created before its commit is
available upstream. A Draft PR is not accepted or release-ready source.

## Acceptance

The mechanism is accepted only when repeatable tests prove:

- equal, behind, ahead, dirty, and divergent states take the documented path;
- non-overlapping dirty work survives a fast-forward and overlapping work
  refuses without byte changes;
- clean divergence merges without checking out intermediate remote bytes, while
  a conflict leaves the worktree untouched;
- ahead commits are captured in a restorable bundle and never pulled over;
- unsafe checkpoint input blocks mutation;
- version planning distinguishes development, ready-for-push, ready-for-tag,
  tagged, and released states;
- the final tagged runtime passes release audit and project convergence is
  idempotent.
