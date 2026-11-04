---
description: Trunk-first development, scoped local-change assessment, exact-account GitHub publication, and multi-device synchronization without unnecessary branches, worktrees, stale overwrite, or hidden local state.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
compile:
  pi:
    mode: observe
    escape: "Read-only git inspection (status, log, diff, fetch, rev-parse) always passes; --force-with-lease after a fresh fetch is the narrower form."
    protect:
      - tools: [bash]
        command: '\bgit\s+push\b[^|;&]*(?:\s-f(?![\w-])|\s--force(?![\w-]))'
        remediation: "Do not force shared history. Fetch, run `devrules repo preflight`, resolve divergence on the primary worktree/default branch, then republish through publish-readiness (workflows/git-multi-device-sync.md Hard gates)."
---

# Git Publication And Multi-Device Sync

Use the lightweight local-change assessment before the first local write in
every devrules-governed GitHub repository. Use the full clean/equal
publication/handoff path before remote sync, commit-and-push publication,
switching an active task to another clone, or creating a branch for PR-like
delivery. A local edit or an explicitly user-authorized local commit is not a
remote publication and must not wait for remote equality.

## Contract Card

- **Trigger**: Before the first local write, perform a scoped baseline and
  ownership assessment. Before remote sync, commit-and-push publication,
  branch creation for PR-like delivery, or switching an active task to another
  device/clone, run the full publication/handoff gate.
- **Inputs**: Configured remote/default branch, the handed-off branch plus
  exact commit SHA, and the project's `provider: github` binding with its
  central `accountRef`.
- **Hard gates**: The publication/handoff gate requires a clean worktree,
  attached branch/upstream, `ahead=0`/`behind=0`, the expected SHA, and a
  complete hidden-state inventory. Those are remote-boundary gates: a dirty,
  ahead, or diverged tree must be preserved and reviewed before pulling,
  merging, pushing, or handing off, but it does not block unrelated local work
  or a path-scoped, user-authorized local commit. Preserved stash entries are
  visible carry-over evidence, not implicit deletion authority. A registered
  replica lane must pass the publication gate before its PR-like branch is
  created or published; it is not required for local-only work. The mutable
  devrules source has a separate loss-resistant state machine in
  `shared-source-safety.md`; it must use `source status/checkpoint/reconcile`,
  never the ordinary clean-clone assumption. Publication requires
  `publish-readiness` with verified GitHub account/repository readback. GitHub
  Actions is universally denied and never enabled or invoked; no reset,
  force-push, auto-merge, or silent stash.
- **Key commands**: `devrules repo preflight`, `devrules repo
  publish-readiness`, `devrules repo handoff`; for the mutable devrules source,
  `devrules source status`, `source reconcile`, and `source
  publish-readiness`.
- **Done when**: The clean, integrated default branch is pushed, merged
  branches are pruned, the gate reruns clean, and `repo handoff --fetch`
  records branch plus exact SHA.
- **Escalate/stop when**: Divergence, detached HEAD, missing upstream, failed
  fetch/authentication, a dirty/ahead worktree, or uncertain remote identity
  blocks the affected remote sync, publication, or handoff until explicitly
  resolved. A `repo preflight` `blocked` result describes sync/handoff state;
  it is not a publication verdict. Run `repo publish-readiness` for the exact
  push decision. Classify the reported paths and owners, preserve unrelated
  bytes, and continue local task-owned work; do not wait for another generic
  "continue" message when the next safe action is already authorized.

## Authority And Boundaries

- The configured Git remote is authoritative for shared history.
- GitHub owns shared history, backup, synchronization, and review metadata.
  GitHub Actions is not an execution surface for any project: this workflow
  neither creates, modifies, nor runs hosted workflows. GitHub is limited to
  source history, backup, synchronization, review metadata, and development
  records.
- The devrules authority repository should be private by default: its registry contains device/workspace/project metadata and absolute local paths even though it must never contain credentials or secret values.
- Product repositories should use a separate clone on each device and should
  not synchronize an active `.git` directory through a file-sync product. A
  deliberately file-synchronized mutable devrules source is the narrow
  exception governed by `shared-source-safety.md`: compare Git ancestry and
  content fingerprints, preserve unique bytes twice, and use only safe
  fast-forward or conflict-free merge integration. Folder timestamps, raw
  `git pull`, reset, checkout replacement, and file-copy replacement are not
  source synchronization protocols.
- Each device selects one mutable shared-template source clone, one immutable
  active release runtime, and product workspace roots through one untracked
  runtime locator. Product repositories keep
  relative `devrules/...` paths; do not commit device absolute paths to tracked
  config or require the template to live under a workspace.
- The configured default branch and exact commit SHA are the default handoff
  unit. A folder timestamp, stash, untracked file, or editor state is not a
  handoff.
- Follow `rules/git-topology-minimization.md`: ordinary development stays in the
  existing primary worktree on the configured default branch, which never
  switches to another branch. Do not create feature/WIP branches or linked
  worktrees for a single task, sequential work, Agent isolation, or
  convenience. Concurrent work uses a parallel lane: one linked worktree and one
  short-lived branch, integrated and removed as soon as it is verified. Every
  commit-and-push closeout runs `devrules repo tidy-lanes --repo . --apply` and
  integrates or deliberately keeps each remaining lane.
- Across devices, every device works on the default branch: fetch and
  `git pull --ff-only` before starting, commit small, and push after each
  verified commit. When both devices advanced, rebase the local commits onto
  the fetched default branch and rerun the affected checks before pushing.
- A project location that `devrules projects inspect --repo . --json` proves is
  an exact registered `replica` is a narrow exception: use one short-lived
  task branch for PR-like delivery, while keeping the active-device assignment
  unchanged. This exception does not authorize a branch for an unclaimed,
  historical, ambiguous, or merely device-mismatched path.
- Template release propagation must also stay on the configured default branch
  unless multi-feature, simultaneous, justified branch-level execution is
  explicitly authorized.
- The narrow exception is multiple related feature adjustments that truly must
  progress concurrently, or an enforced protected-branch/mandatory-PR policy.
  Use the minimum branches; each justified branch lives in its own linked
  worktree.
- Existing non-default branches remain reviewable history; this rule does not
  authorize switching, moving edits, merging, or deleting them automatically.
  Final publication of completed work happens from the configured default
  branch after any justified exception is reviewed and integrated.
- devrules automation never resets, force-pushes, auto-merges, auto-rebases,
  deletes branches, or silently stashes changes. A human/Agent publication run
  may explicitly delete a branch only after the gate proves it is merged,
  inactive, and no longer needed.

## Registered Replica Development Lane

Read `git-multi-device-sync/registered-replica-lane.md` when the exact current repository path is a registered portfolio replica and the task needs PR-like remote delivery.

## Local Change Assessment

Before the first local file mutation in a GitHub-backed repository:

1. Record the current branch/head and a scoped `git status --short` baseline.
2. Identify task-owned paths and preserve every unrelated staged, unstaged, and
   untracked path. Do not manufacture a clean tree by stashing, resetting, or
   moving bytes to a new branch.
3. Check the requested local action for destructive, credential, Production,
   public-release, or ambiguous-target boundaries. If none apply, local editing
   and a reviewed local commit may continue without remote equality.

This assessment protects local ownership. It does not prove that a later pull,
merge, push, or cross-device handoff is safe; those actions use the gate below.

## Mandatory Publication/Handoff Gate

Before remote sync, commit-and-push publication, branch creation for PR-like
delivery, or cross-device handoff:

1. Inspect the worktree, branch, upstream, remote URL, untracked paths, every
   linked worktree, unfinished Git operation, preserved stash, and local branch.
   The inventory records branch SHA, upstream SHA, ahead/behind counts, remote
   reachability, and one digest suitable for a handoff/carry-over record; it does
   not persist stash messages or file content.
2. Fetch/prune the configured remote using the repository's approved account
   and network path. A stale tracking ref is not cloud-fresh evidence.
3. Require an attached branch, a configured upstream, a clean worktree, and
   exact local/upstream equality (`ahead=0`, `behind=0`).
4. Require the configured default branch unless the task records the exact
   concurrent-feature or hard repository-policy exception defined by
   `rules/git-topology-minimization.md`. A detached or merely convenient feature
   branch is not an acceptable default start state.
5. When a trusted handoff SHA exists, also require the checked-out and upstream
   commits to match that SHA.
6. For a GitHub-backed repository, resolve its active binding and central
   account record, then compare the effective commit identity:

   ```bash
   git config --get user.name
   git config --get user.email
   ```

   Both values must exactly match the bound account's `commitIdentity.name` and
   `commitIdentity.email`. Repository-local configuration takes precedence over
   global configuration and is the preferred way to support projects bound to
   different accounts on one device. A missing `commitIdentity` requires review
   and record completion; a recorded mismatch blocks editing intended for a
   later commit and blocks publication.
7. Only after the gate passes may the remote-bound action begin.

For the locator-selected mutable devrules source, replace the ordinary
clean/equal pre-edit requirement with:

```bash
devrules source status --fetch --json
devrules source checkpoint --apply --json   # whenever dirty or ahead
devrules source reconcile --apply --json    # only when integration is needed
```

`source reconcile` re-fetches and revalidates before mutation. Behind/equal
states may advance safely; an ahead state is preserved and never pulled over;
dirty divergence is checkpointed and blocked; clean divergence is merged only
from a conflict-free calculated tree. This exception does not relax the final
publication gate.

An external file synchronizer may transfer uncommitted working-tree bytes
between devices without creating a Git commit. Treat it as an untrusted
out-of-band writer: compare the exact source fingerprint before and after every
integration, test, staging, commit, and push boundary. `syncConflictReplicas`
or `externalSyncArtifacts` require a dual checkpoint followed by reviewed
quarantine or manual merge; an unexplained fingerprint change invalidates the
current plan even when branch ancestry remains unchanged.

Preferred evidence:

```bash
devrules repo preflight --repo <repo> --fetch --expect-sha <handoff-sha>
```

When no handoff SHA exists, fetch and prove the same branch/upstream,
clean-worktree, and `0/0` conditions with scoped Git commands before editing.
Read-only inspection may proceed while the gate is unresolved.

If the worktree is dirty or the branch is ahead, preserve and review the work;
do not automatically package unknown content into a prerequisite commit. A
path-scoped local commit is allowed when the user authorized it or the task
already owns the paths; pushing that commit or using it for handoff still
requires the full publication gate. If the branch is behind and clean, use
fast-forward-only integration when safe. If it is dirty, inspect path overlap
before integrating rather than using a raw pull. Divergence, detached HEAD,
missing upstream, failed fetch/authentication, or uncertain remote identity
blocks only the affected remote-bound action; unrelated local work continues.

When an older released-template convergence already left verified managed
residue in a product worktree, run:

```bash
devrules repo checkpoint-template-sync --repo <repo>
devrules repo checkpoint-template-sync --repo <repo> --apply
```

The dry-run must classify current changes as released `shared` template,
installed project-owned `seed`, project `local`, other project-owned, or
unmanaged paths. `universal` hook scope is applicability metadata and never
changes this ownership classification. The apply command creates one separate
local checkpoint from only the shared-template and managed-entry paths even
when project paths are dirty; it never stages, commits, resets, stashes, or
pushes those project paths. Seed and local changes settle with the owning
product work, not the template checkpoint.

A template conflict, pending sync operation, pre-existing staged change,
rename/copy, or ambiguous path blocks only the checkpoint mutation while it is
unresolved. The Agent must inspect repository evidence and continue
automatically when intent is provable:

1. compare the recorded baseline, current project bytes, and released source;
2. rerun the canonical generator for generator-owned output;
3. accept a clean three-way or semantic merge when it preserves both generic
   and project behavior;
4. three-way merge every changed seed from the previous released template,
   current project copy, and new released template; preserve `local` without
   consulting the template;
5. settle verified task-owned staged work in its owning commit while leaving
   unrelated staged/unstaged work untouched;
6. rerun the exact sync/checkpoint gate and relevant project verification.

Escalate only when repository evidence cannot disambiguate competing human or
project intent, or resolution crosses a destructive/data-loss, credential,
permission, Production, financial, legal, public-release, or material
product/architecture boundary.

### Device-local commit retention during runtime apply

Read `git-multi-device-sync/runtime-commit-retention.md` when running or interpreting `template auto-update run --apply`, the device commit ledger, or a deferred authority state.

## Persistent Carry-Over Review

Read `git-multi-device-sync/carry-over-review.md` when running `devrules repo carry-over` or disposing of local worktrees, branches, stashes, or PRs.

For concurrent local implementation in a consuming project use
`node devrules/scripts/task-delta.mjs start --repo . --task <task-id> --apply`
and the same `--task` for status/audit/clear. In the mutable devrules source
repository the corresponding path is `scripts/task-delta.mjs`. Locate the
existing helper before execution; do not guess missing root-level paths or
create a second baseline implementation. The legacy baseline remains untouched.
Pre-existing dirty bytes alone do not require a new user authorization:
content-bound assessment and exact delta ownership govern the local edit;
publication/handoff gates remain separate.

## Publication Gate

Before the final commit/push sequence, run:

```bash
devrules repo publish-readiness --repo <repo> --fetch --verify-host
```

The command is read-only and fails closed. It reports:

- current, default, local, remote, merged, unmerged, WIP, and cleanup branch state;
- remote default-branch divergence after fetch;
- `.gitignore`, untracked paths, likely temporary/build output, and likely
  secret-bearing untracked files;
- the project inventory's exact GitHub `owner/repository` and central
  `accountRef` binding;
- the active `gh` login, repository identity, visibility, and default branch
  from GitHub readback.

If a justified concurrent branch already exists and is not active in another
worktree, declare it explicitly for that review:

```bash
devrules repo publish-readiness --repo <repo> --fetch --verify-host --wip-branches <branch-a,branch-b>
```

This declaration does not merge, delete, or push anything. It only records that
the named branch was reviewed as unfinished for the current publication.

### Required order

1. Inspect `git status`, staged/unstaged changes, `.gitignore`, and every
   untracked path. Keep necessary source; remove or ignore temporary files,
   local credentials, logs, caches, and build output. Prove secret-bearing local
   files are ignored with `git check-ignore`.
   Confirm the binding-driven commit identity check reported by
   `repo publish-readiness` has no mismatch block; the active or globally
   inherited Git identity is never evidence of account selection by itself.
   If an older released template convergence is independent managed residue,
   run `repo checkpoint-template-sync --apply` first so its commit stays
   separate from product history. Continue classifying every preserved product
   and untracked path normally.
2. Confirm the project's devrules version is fresh against the released
   template authority before committing. `repo publish-readiness` reports a
   `reviewReasons` signal (never a block) when the recorded template baseline is
   behind the runtime template authority. Converge through the template-upgrade
   lane so local product work is not disturbed:

   - `devrules repo checkpoint-template-sync --repo <repo>` — review the dry-run
     classification (released `shared`, project-owned `seed`, project `local`,
     other project-owned, and unmanaged paths).
   - `devrules repo checkpoint-template-sync --repo <repo> --apply` — commit only
     the shared/seed template bytes in a separate checkpoint; seed files are
     three-way merged from the previous released template, the current project
     copy, and the new released template; project and `local` bytes stay
     untouched and unstaged. When the project worktree is otherwise clean and a
     single integrated convergence is wanted, use
     `devrules repo sync-template --apply` instead.
   - Re-run `devrules repo publish-readiness --repo <repo> --fetch --verify-host`
     and confirm the freshness `reviewReasons` entry is gone before the final
     commit/push.

   This step honors the `templateSync` ownership policy: `shared` follows the
   released template, `seed` evolves by three-way merge, and `local` is never
   synchronized. A module conflict or an explicitly excluded module defers that
   module without blocking the product's own publication.
3. Fetch the remote. In an ordinary repository, if the default branch is
   behind, use `git pull --ff-only` when possible. If history diverged, inspect
   both sides and make one explicit reviewed merge; never reset or force-push
   to discard either side. In the mutable devrules source, use `source
   reconcile --apply` instead of raw pull or branch replacement.
4. Inspect every local and remote non-default branch. Merge only functionality
   whose implementation and relevant tests are complete. Preserve unfinished
   branches as explicit WIP.
5. Check out the default branch and merge each completed branch. Resolve
   conflicts by understanding both versions and preserving all intended
   behavior; do not select one side wholesale merely to finish the merge.
6. Re-run relevant tests on the integrated default-branch tree.
7. Delete only local branches proven merged and no longer needed. Do not delete
   a branch checked out by another worktree or owned by unfinished work. Keep a
   completed remote feature branch as `cleanup-after-push` until the integrated
   default branch is safely on the remote.
8. Re-run `publish-readiness`. The final push may proceed only from the clean,
   integrated default branch with matching GitHub account/repository readback.
   After that push succeeds, delete remote branches proven merged into the now-
   published default branch, fetch/prune, and run the gate once more.
9. In the shared-template authority repository, every completed parallel task
   commits and pushes only its owned delta. Explicitly excluded paths or hunks
   remain byte-for-byte in the worktree and resolve finalization to a completed
   checkpoint rather than blocking the task or forcing a release. The final
   task that leaves no excluded/unowned delta runs `devrules source
   publish-readiness --json` to calculate the SemVer floor from every
   conventional commit since the latest annotated release, aligns release
   metadata, and publishes one cumulative immutable tag. Push the branch before
   creating the tag. After the branch and annotated tag are pushed, run
   immediate convergence on the same device:

```bash
devrules template status --fetch --json
devrules template release-audit
devrules template auto-update run --apply --reconcile-ownership
```

Other devices consume remote cloud releases through opt-in `template auto-update`
polling.

### GitHub account and repository selection

- Each GitHub repository keeps one active `provider: github` binding in
  `devrules/memory/developer-services-inventory.json`. The binding names the
  exact `owner/repository` and references a non-secret central account record in
  `devrules/registry/developer-account-records/`.
- Account selection is binding-first, never ambient-session-first. When the
  binding's referenced automation profile has a present structured credential,
  the GitHub coordinator must run its `gh`/API operation through
  `devrules services credential exec --profile <profile-id> --apply -- ...`;
  that project-bound credential takes precedence over ambient `GH_TOKEN`,
  `GITHUB_TOKEN`, and the globally active `gh` account. A verified `gh` or Git
  Credential Manager session is a fallback only when the selected binding does
  not provide a usable API credential, and its login/repository must still pass
  provider readback.
- This workflow is the GitHub provider coordinator. If a selected GitHub
  credential value must be captured, stored, or activated, invoke
  `developer-service-api-credential-automation.md` as a leaf and return here
  for `gh`/API identity readback. Prefer a verified `gh`/Git Credential Manager
  profile for human CLI use, a GitHub App that derives short-lived
  installation tokens for durable repository/organization automation, or a
  fine-grained, repository-restricted expiring PAT when appropriate; never
  expose the token through Git, logs, arguments, or task transcripts.
- Use browser UI only for initial `gh` login/OAuth consent, GitHub App
  registration/installation approval, PAT creation/one-time reveal, SSO
  authorization, or a verified current API gap. `401`, `403`, wrong
  owner/repository, or a broken local adapter is not a browser fallback.
- GitHub App installation access tokens are short-lived derived credentials
  (currently one hour). Derive them on demand with repository/permission
  narrowing and keep only the App private-key authority in durable encrypted
  storage; do not register each installation token as a long-lived secret.
- Never infer the target account from the currently active browser, credential,
  or `gh` session. Read back the active login and repository before writing.
- An account is selected only for repositories explicitly bound to its
  `github:<account>` record; it is never a universal hard-coded owner. Other
  repositories use their own recorded bindings, including non-GitHub services.
- If no remote repository exists, first select and verify the exact account,
  then create `<owner>/<repository>` as private and configure `origin`. Remote
  creation is an external write and must be part of the user's explicit publish
  request. Never create a public repository by default.
- Official credential references:
  [GitHub personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
  and
  [GitHub App installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).

## Release Identity And Versioning

Use the complete tuple `version + revision + exact commit SHA` for every stable
template handoff. A version alone orders releases for humans; it cannot prove
byte identity or resolve two devices that independently chose the same version.

- `MAJOR` (`A.0.0`): incompatible template, CLI, sync-state, or public workflow
  contract that requires explicit migration.
- `MINOR` (`A.B.0`): a backward-compatible capability, subsystem, workflow, or
  public command.
- `PATCH` (`A.B.C`): backward-compatible fixes, documentation/rule refinement,
  and test or safety corrections without a new capability.
- `template.json:revision`: increment for every stable managed-template
  publication, regardless of SemVer level. Never reuse a revision with different
  content.
- Git tag `vA.B.C`: create once on the final verified release commit. Do not move
  or recreate a published tag.
- `CHANGELOG.md`: latest heading, `template.json:version`, and the CLI `VERSION`
  must agree before publication.

Assign the final version only to the integrated release candidate, then verify
that exact version again on the default branch after merge. File inactivity or
a quiet period may prompt review but never auto-publishes incomplete work. For
Nutstore archives, include version, revision, and short SHA in the immutable
filename, for example
`devrules-<version>-r<revision>-<shortsha>.zip`.

## Start On A Device

1. Obtain the handed-off branch and exact commit SHA.
2. For shared-template work, inspect `devrules/scripts/runtime-location.md` and
   run `devrules location audit`. Configure or switch the single locator only
   after the candidate clone has been fetched and inspected.
3. Fetch and verify before editing:

```bash
devrules repo preflight --repo <repo> --fetch --expect-sha <sha>
```

4. Follow the reported state:

| State | Required action |
| --- | --- |
| clean, equal, exact SHA | Work may start. |
| behind only | Update with `git pull --ff-only`, then rerun preflight. |
| ahead only | Push and verify before changing devices. |
| diverged | Stop; review and choose an explicit rebase or merge. |
| dirty | Preserve and review it. Do not create a WIP/feature branch merely to transport or hide it, and do not hand off via stash. Complete/verify the default-branch change or request an explicit topology decision. |
| detached or no upstream | Attach/set the intended branch and upstream first. |

## Finish, Publish, And Hand Off

1. Run the publication gate above. Ordinary work is already on the default
   branch; integrate only branches created under a documented exception.
2. Run repository checks appropriate to the integrated change.
3. Commit every intended change from the default branch. Confirm no secret,
   machine-local artifact, temporary file, or build product is staged.
4. Push the default branch without force.
5. If this is the shared-template authority repository, complete the active
   task's exact checkpoint push even when other task deltas remain. Only the
   final converging task publishes the accumulated release. After that task has
   pushed the branch and annotated release tag, run:

```bash
devrules template status --fetch --json
devrules template release-audit
devrules template auto-update run --apply --reconcile-ownership
```

   This follows `template-sync` ownership policy: `shared`/`seed` module behavior and
   per-repo `templateSync` scope remain enforced, so seed-side files are not forced
   into replacement during this convergence.

6. Remove only verified merged feature branches locally and remotely, then
   fetch/prune and confirm the default branch is clean and equal to upstream.
7. Generate a verified handoff:

```bash
devrules repo handoff --repo <repo> --fetch --json
```

8. Pass the resulting version, revision, branch, and exact commit SHA to the next
   device. The next device must use that SHA with `repo preflight --fetch --expect-sha`.

## Workspace Review

Use a read-only local comparison across sibling repositories:

```bash
devrules workspace git-status --root <workspace>
```

Add `--fetch` only when network/authentication prompts are acceptable. Without it, remote freshness is explicitly reported as unchecked.

## Template Upgrade Lane

Keep template propagation separate from product work:

1. `template status` must be ready.
2. Every Git-backed product target, adopted or unadopted, must pass a
   fetch-backed repository preflight before a template apply that would write
   bytes. Require the primary worktree, configured default branch/upstream,
   clean index/worktree, and `ahead=0`/`behind=0`. A structurally complete
   adopted target still uses template-sync's per-file baseline, fingerprint,
   lock, conflict, and rollback protections; those protections supplement the
   Git convergence gate rather than replacing it.
3. Run the template dry-run and review all repositories. Reconcile
   pre-existing dirty/ahead/behind/diverged state before apply. For each
   template conflict, compare the recorded baseline, project content, and new
   template, then merge intended generic and project-specific behavior
   semantically.
4. After a template push/publish and successful release audit on the publishing
   device, run an immediate `template auto-update` apply on that device.
5. Apply in the existing primary worktree on the configured default branch.
   Use a dedicated upgrade branch only when a hard protected-branch/PR policy
   requires it or the upgrade is one of several related changes that must run
   concurrently; do not add a linked worktree unless simultaneous checkout is
   also necessary.
6. Inspect and stage only the reviewed template upgrade, entry refresh, its
   versioned `.template-sync.json` state, and any explicit semantic conflict
   merge. Run project-native checks, then commit on the configured default
   branch. When product work is already present and the template plan is fully
   current, prefer `repo checkpoint-template-sync --apply` to enforce that
   separation without staging product paths.
7. Fetch again before push. If the upstream advanced, review and merge both
   histories, rerun affected checks, and push through the registered exact
   account/repository binding. Use a PR only where repository policy requires
   it.
8. Fetch after publication and require `HEAD` to equal upstream,
   `ahead=0`/`behind=0`, no conflicted index entries, and empty
   `git status --short`. Template file writes, a local commit, or a successful
   push without this readback are not completion.

An unresolved template conflict blocks writes to the conflicted module and its
declared dependency/atomic closure, not read-only diagnosis or independent
safe modules. Do not bypass it with a full-copy replacement. If a scheduler or
other unattended caller cannot perform semantic conflict judgment,
repository-native verification, commit/push, and fetch-backed readback in the
same authorized lane, it must defer the repository before apply rather than
leave a dirty worktree. An interactive Agent with current task authority should
perform the evidence-based resolution above instead of treating the
scheduler's defer result as a terminal user blocker.

## Recovery

Template apply stores a local transaction journal under the target repository's Git directory. Failures roll back automatically. To inspect or restore a completed transaction:

```bash
devrules repo recover-sync --repo <repo> --transaction <id>
devrules repo recover-sync --repo <repo> --transaction <id> --apply
```

Recovery first validates the selected repository, transaction ID, every managed
relative destination, backup location, regular-file type, hash, and symlink
boundary. One invalid entry blocks every recovery write. A valid recovery
restores files to their pre-transaction bytes. Commit history remains the
primary durable recovery path.

## Acceptance Matrix

Read `git-multi-device-sync/acceptance-matrix.md` when changing the devrules sync, publication, or handoff tooling itself.

Last updated: 2026-07-27

### Local-cache clone delivery

For a clone obtained from a local cache, bind the intended future fetch URL
with `repo preflight --expect-remote <exact-fetch-url> --require-full-history` and carry it through
`repo handoff --expect-remote <exact-fetch-url> --require-full-history`. Matching HEAD alone is
insufficient. The supplied URL is exact (including transport); a mismatch
blocks before fetching the unexpected destination. Check history completeness
and upstream separately, and keep network freshness unchecked without fetch.
Ordinary explicitly local remotes remain supported when they are the intended
source; this is not a blanket ban on local Git remotes.
