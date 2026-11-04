---
description: Persistent device-local carry-over review of worktrees, branches, stashes, and open PRs with explicit dispositions.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Git Sync Detail: Persistent Carry-Over Review

On-demand section of `../git-multi-device-sync.md`, read running `devrules repo carry-over` or disposing of local worktrees, branches, stashes, or PRs. The
contract is unchanged by the split.

## Persistent Carry-Over Review

Run `devrules repo carry-over --repo <repo> --fetch` to observe current local
worktrees, branches, stashes and up to 100 open PRs. Use `--apply` to retain the
observations in Git-private `devrules/carry-over.json`; this never commits or
pushes. The ledger is device-local, not a remote backup or an all-device census.
Unknown/offline devices and unavailable or partial PR observations stay explicit. A decision targeting a previously recorded PR reads back that exact PR even after it closes.

Each item binds repository, device/locator and exact commit or content revision,
with separate remote-copy, acceptance, target-release and disposition fields.
A local checkpoint is never classified as a remote copy. An item no longer
observed stays in the ledger; changed content invalidates the previous plan and
keeps its history. No missing branch, new runtime version or conflict-free Git
merge silently proves acceptance.

Review decisions use `--input <file> [--apply]` with
`{"schemaVersion":1,"decisions":[{"id":"<observed-id>","revision":"<observed-revision>","disposition":"retain","reason":"Finish the remaining validation."}]}`.
Allowed dispositions are `retain`, `candidate` and `released`. A candidate may
name `targetRelease` (`vX.Y.Z` or `next-accepted-release`); it still has pending
acceptance. Draft PRs remain retained. Release settlement requires `releaseTag`,
fresh remote evidence, an annotated upstream tag and default-branch inclusion;
PRs must actually be merged, with exact head and merge identity. This proves
release inclusion, not independent functional acceptance. Dirty snapshots and
stashes need reviewed integration into a commit before release can be proven.

Publication review reports retained work without merging or deleting it. The
ordinary release/delivery owners still verify all included functionality.
Historical carry-over alone is advisory for Git publication: an annotated remote
release cannot be required before the push that publishes it. Current worktree,
branch, source ownership and account gates remain authoritative and unchanged.
Unfinished independent work can remain explicitly retained; do not force every
offline device online or every Draft ready to release a completed feature.
