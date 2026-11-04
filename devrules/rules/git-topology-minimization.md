---
description: Trunk-first repository topology with minimal branches and linked worktrees.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: project
side_effects: none
maturity: validated
evidence_basis: scripts/git-topology-policy-selftest.mjs, scripts/authority-convergence-selftest.mjs
review_after: 2026-12-19
escape_condition: No topology mutation is planned; existing checkout preservation and documented mandatory-PR or replica exceptions apply.
escape_scope: rule-applicability
---

# Git Topology Minimization

Use the repository's existing primary worktree and configured default branch
(normally `main`) for ordinary development. Resolve the default branch from
repository/remote evidence; do not hard-code, rename, or recreate it merely to
match a convention.

## Default Topology

- One task, one feature, a sequence of related changes, documentation, tests,
  fixes, refactors, and routine verification stay in the primary worktree on
  the configured default branch.
- Prefer sequencing changes and coordinating file ownership over creating Git
  topology. Do not create a branch or linked worktree merely for task/Agent
  isolation, speculative experimentation, review convenience, or because a
  tool supports it.
- Do not create a branch or worktree to escape a dirty tree, bypass the pre-edit
  gate, hide unrelated changes, avoid understanding conflicts, or manufacture
  a clean verification result.
- A dirty, ahead, or diverged checkout is a state to inspect, not an automatic
  reason to invent a branch or refuse local work. For local-only or explicitly
  user-authorized commits, review the exact paths, preserve unrelated changes,
  and continue in the existing checkout; remote publication and handoff gates
  still apply at their boundary.
- The primary worktree stays on the configured default branch. Never switch
  it to another branch: that takes the default branch away from every other
  task, session and the user on this device. A non-default branch always lives
  in its own linked worktree (see Parallel Lane), so the default branch stays
  available in the primary worktree.

## Narrow Exception

Open a parallel lane only when one of these is true:

- another task or session is already active in the primary worktree of the same
  repository on this device, so both cannot safely edit the default branch;
- a long or risky change must progress while the default branch stays usable
  and releasable, or needs an incompatible dependency, generated-state, build or
  validation environment;
- the repository enforces a protected-branch or mandatory-PR policy (a hard
  external constraint; do not generalize it to other repositories).

A single task, sequential work, subagents of one task, review convenience or a
dirty tree are not reasons. Do not allocate one worktree per subagent.

## Parallel Lane

A lane is one linked worktree plus one short-lived branch, created and removed
together:

1. Fetch and branch from the latest remote default-branch head:
   `git worktree add -b codex/<task-slug> ../<repo>-<task-slug> origin/<default>`
   (or the host's own managed worktree). Never branch inside the primary
   worktree.
2. Commit small and push the branch for backup; it is not a release.
3. Integrate as soon as the task is verified, normally the same day: rebase onto
   the latest default branch, rerun the affected checks, then fast-forward or
   merge into the default branch. A lane that cannot integrate within a day is
   a signal to split the work or hide it behind a flag, not to keep a long-lived
   branch.
4. After integration remove the worktree and delete the merged branch.

Every commit-and-push closeout tidies lanes: `devrules repo tidy-lanes --repo .
--apply` removes each lane whose commits are all in the default branch (its
worktree first, non-force, then the branch), and reports the rest. An unmerged
lane is then either integrated or kept deliberately with its reason in the task
record; it is never left behind silently. `devrules repo preflight` lists every
lane with its merged state.

This is standard practice, not a local convention. DORA's trunk-based
development capability (dora.dev) ties higher delivery performance to three or
fewer active branches, merging into trunk at least once a day and no code
freezes; branches there typically live a few hours. Git's own documentation
(git-worktree) defines linked worktrees as the way to check out more than one
branch at a time, creates a new branch with each `git worktree add <path>` by
default, and asks that a finished worktree be removed. Claude Code's
documentation likewise runs parallel sessions in separate worktrees so
concurrent edits do not collide. The one devrules-specific choice, that the primary worktree never
switches branches, follows from Agent sessions sharing one checkout.

### Sessions Sharing One Checkout

Agent hosts refuse to overwrite a file that changed since it was read, but they
do not protect shared Git state. When the prompt context reports another Agent
session editing the same checkout (`[devrules 并行会话]`), stage and commit only
this task's own paths; never run `git add -A`, `git commit -a`, `git stash`,
`git checkout --` or `git reset` over files this task did not change; treat a
failing check as possibly caused by the other session's unfinished edit; and do
this task's code changes in its own parallel lane. Dividing or pausing
overlapping tasks belongs to `rules/parallel-session-coordination.md`.

Before creating either topology object, record in the task:

- why trunk plus sequential execution is insufficient;
- the exact related feature lane and owner;
- the default-branch base commit;
- why an existing branch/worktree cannot be reused safely;
- the integration order and prompt cleanup point.

If those facts are absent or uncertain, stay on the default branch unless the
mandatory cloud-delivery contract below applies.

### Cloud PR Delivery Lane

Authorized cloud/API/hosted repository writes follow
`workflows/cloud-github-development.md` and `rules/self-iteration-delivery.md`,
even for an unprotected default branch. This is a delivery-policy exception,
not a convenience branch. Reuse the existing task PR, or create one branch
from the freshly observed base and open/read back a real Draft PR after the
first bounded change. Repository/tool evidence determines the execution lane;
the user need not repeat a magic cloud-development phrase on every continuation.

DevSpace supplies necessary local inspection, tests, adaptation and apply. Its
use does not turn cloud delivery into direct-main local work. Resolve the
actual device, exact repository, allowed absolute path and active tasks before
local writes. Unavailable local evidence blocks only dependent operations; the
same PR continues independent source work. No linked worktree is implied.
Read-only instructions and quoted cloud examples do not grant write authority.

### Registered Replica Lane

When the exact repository path is already recorded as a valid portfolio
`replica`, the Git multi-device workflow may create one short-lived
`replica/<task-slug>` branch from the freshly fetched default-branch head. This
is a bounded PR-like delivery exception for a copy whose primary development
device is elsewhere; it does not change the project's `activeDeviceId` or
authorize a migration. This exception is for PR-like remote delivery; it is not
required for local-only work or an explicitly user-authorized local commit. Do
not create a replica branch solely to satisfy a publication gate. When the
exception is used, the branch must be the one declared for the current task,
must be checked for remote divergence before every publication, and must be
pushed with the normal account and repository gates. A missing, dirty, ahead,
detached, diverged, unclaimed, historical, or ambiguous checkout does not
qualify for this branch lane. Keep using the existing worktree unless
the lane's linked worktree like any other parallel lane, keeping the primary
worktree on the default branch; never create a branch or worktree merely
because the location is a replica.

## Existing State And Cleanup

- A primary worktree found on a non-default branch is a legacy lane. Do not
  switch it under an active task. When that task is idle and its worktree is
  clean, move the lane: switch the primary worktree back to the default branch,
  then check the branch out in its own linked worktree
  (`git worktree add ../<repo>-<task-slug> <branch>`). Until then, other work on
  the default branch may use a temporary linked worktree of the default branch.

- This rule does not independently authorize switching branches, moving edits,
  committing, merging, deleting, or removing an existing worktree. When opening
  a non-default or dirty checkout, preserve it, inspect ownership, and follow
  the Git pre-edit/publication workflow instead of restructuring it blindly.
- Keep an approved exception one-to-one with its feature lane. Do not stack
  unrelated work onto it or grow a branch/worktree tree recursively.
- After exceptional parallel work is integrated and verified on the default
  branch, remove linked worktrees first and delete only branches proven merged,
  inactive, and no longer needed. Remote mutation retains its action authority.
- Cross-device handoff defaults to the configured default branch and exact
  commit SHA. An already justified concurrent branch may be handed off, but
  handoff convenience alone does not justify creating one.

### Task-owned Closeout

Closeout is part of an authorized task, not a reminder to request cleanup again.
The Agent uses `workflows/git-multi-device-sync.md` to inspect and settle its
own work at phase boundaries. A clean workspace is understood and recoverable;
it is not an empty status manufactured by deleting or hiding valuable bytes.

First enumerate the current branch and head, exact PR, fetched default branch,
all worktrees, staged/unstaged/untracked files, unpublished commits, unfinished
Git operations, and active tasks/leases. Finish and verify authorized task-owned
work. Preserve another active owner's work with its owner, next step and resume
trigger in the existing carry-over/session record. Do not make a duplicate PR,
auto-commit unknown content, or stop a running test for cleanup convenience.

Integrate only accepted work through the existing delivery/merge owner. Before
each cleanup mutation, revalidate that the current branch content is included
in the fetched default branch, the exact PR is merged where one exists, and
there are no later unique commits or bytes. For squash/rebase merges, ancestry
alone is insufficient: verify the merged PR/head mapping and content/delta
inclusion. A closed-but-unmerged PR, branch name, checkpoint, age, or clean
main alone is never proof that content may be discarded.

Remove only an inactive clean task-owned linked worktree through the non-force
operation, then delete only its verified integrated local branch within the
current authority. If non-force deletion refuses, retain a precise disposition;
do not silently escalate to force. Delete a remote branch only after fresh
published-default inclusion, current branch identity, and no active owner are
proven. If a ref or fingerprint changes, invalidate the cleanup decision.
Never remove the primary source clone or immutable runtime as task residue.

Fetch/prune and read back the final branch, worktree and publication state.
Report `clean`, `retained-wip`, or `blocked` in the task's existing receipt.
For retained or blocked work, preserve the exact owner, unique content or failed
proof and its next action; unrelated safe work continues. An unattended updater
that cannot complete semantic review, checks and publication in its authority
must defer the affected operation, not leave unowned dirty work or auto-merge.

## Completion Check

Report the current branch and whether the primary worktree/default topology was
preserved. If an exception was necessary, report its reason, owner, base,
integration status, and remaining cleanup; do not describe an unreviewed branch
or worktree as temporary.
