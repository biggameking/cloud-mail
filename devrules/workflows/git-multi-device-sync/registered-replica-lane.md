---
description: Registered replica development lane for PR-like delivery from an exact portfolio replica location without changing the active device.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Git Sync Detail: Registered Replica Development Lane

On-demand section of `../git-multi-device-sync.md`, read the exact current repository path is a registered portfolio replica and the task needs PR-like remote delivery. The
contract is unchanged by the split.

## Registered Replica Development Lane

This lane applies only when the exact current repository path is recorded in the
portfolio as `location.status=replica`, the current logical device is not the
project's `activeDeviceId`, and the portfolio is valid. A bare
`device-mismatch` or a name/repository match is not sufficient evidence.

At every entry to the project, and again after a long pause or before any new
write boundary:

1. Run `devrules projects inspect --repo . --json` and preserve the reported
   `activeDeviceId`, current `locationStatus`, and `checkoutRole`.
2. Run `devrules repo preflight --repo . --fetch --json` while on the configured
   default branch. If the local default is behind and the worktree is clean,
   integrate only with `git pull --ff-only`. If it is dirty, ahead, detached,
   or diverged, do not pull over local bytes or create a PR-like branch from
   that state; preserve and review the exact paths. An explicit local-only or
   user-authorized commit may still proceed after that review, while remote
   sync and publication wait for the full gate.
3. Resolve the latest remote default-branch head before creating or resuming a
   task branch. Do not silently pull over local bytes, rebase a dirty tree, or
   create a second branch when a prior replica branch is still the active lane.
4. Create one short-lived branch from that reviewed head, for example
   `replica/<task-slug>`, checked out in its own linked worktree so the primary
   worktree stays on the default branch.
5. Keep commits small and independently reviewable. Before each commit or
   push, fetch again and compare both the remote default branch and the remote
   task branch. If the default advanced, integrate both histories through an
   explicit reviewed merge or restack while preserving the task changes; never
   reset, force-push, or silently overwrite the other device's commits.
6. Run the repository's native checks, then validate the branch publication:

   ```bash
   devrules repo publish-readiness --repo . --fetch --verify-host \
     --replica-branch replica/<task-slug>
   git push --set-upstream origin replica/<task-slug>
   devrules repo publish-readiness --repo . --fetch --verify-host \
     --replica-branch replica/<task-slug>
   ```

   The `--replica-branch` mode retains GitHub/account/secret/readback gates
   while allowing the declared task branch to be the current branch. It treats
   a missing remote task branch as a first publication, but blocks a remote
   branch that is behind or diverged until it is reviewed. Open a Draft PR only
   when repository policy or explicit user authority permits that external
   review write; a pushed branch plus exact SHA is already a valid PR-like
   handoff.
7. Finish by recording the remote branch, exact SHA, base/default-branch SHA,
   and checks. Leave the local default branch clean and cloud-current. The
   primary device owns merge/acceptance; do not merge the task branch into the
   local default merely to make the replica appear active. `activeDeviceId`
   changes only through the explicit project promotion workflow.

The device-local hook records only project/device/path/timestamp counters for
this exact replica episode. It never records prompts, credentials, or source
content. After three days of observed replica development it gives a
non-blocking reminder, throttled to once every three days by default, asking
whether the user wants to promote this device. The thresholds may be adjusted
for a device with `DEVRULES_REPLICA_DEVELOPMENT_REMINDER_DAYS` and
`DEVRULES_REPLICA_DEVELOPMENT_REMINDER_INTERVAL_DAYS`. If the device has not
observed this exact replica for seven days, the next observation starts a new
episode instead of treating an old session as continuous; adjust that boundary
with `DEVRULES_REPLICA_DEVELOPMENT_IDLE_RESET_DAYS`. Invalid values fall back
to the defaults. A positive answer must use the existing exact-target
`projects move --user-authorized --apply` command, which retains the old copy
as a replica. The reminder does not itself change project assignment.

If the replica state marker cannot be read or written, continue with the Git
lane but report that the reminder was not proven; do not infer that no reminder
was due and do not recreate a malformed marker automatically.
