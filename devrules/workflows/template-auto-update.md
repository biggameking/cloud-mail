---
description: Discover, verify, install, and safely converge released devrules templates across one opted-in device.
ownership: shared
governs: release
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# Autonomous Template Update Workflow

Rollback: read `template-runtime-rollback.md` first.

Use this workflow when enabling, running, auditing, or repairing device-level
devrules release updates. The updater is a control-plane service: it changes the
active shared-template runtime and locally converges eligible project working
trees. The updater may change only governed devrules and managed-entry paths.
Template-owned bytes follow the release: the maintaining device commits and
publishes them alone. Project-owned bytes follow the project: each
repository's own workflow decides when to verify, commit, push, and
fetch-read back those changes.

Local template convergence checks the existing repository's unambiguous GitHub
identity, using its configured `origin` when the current named work branch has
no upstream. It does not select an upstream, switch branches, or publish that
branch; those requirements remain owned by remote publication readiness.
The same device update refreshes WorkBuddy only after its devrules hooks were
explicitly installed. Merely installing the app or creating its home does not
enable the integration.

## Release Propagation Timing

Release updates follow a two-stage timing model:

- **One daily device-update task:** The installed scheduler is the single
  device-level daily refresh task. Every invocation checks the authoritative
  devrules release, resolves the current logical device in the manual global
  project portfolio, and converges only maintained projects assigned there.
  It checks declared project locations (with bounded name/alias fallbacks under
  enrolled workspace roots) without scanning the workspace or reading an
  activity ledger. Future device-level
  refreshes that need the same daily cadence belong in this task rather than a
  separate scheduler.

- **Publish-time run (after a devrules-judged release):**
  Release publication is decision-based, not the default for every commit.
  Per `rules/update-convention.md`, non-release updates `commit`+`push` to
  `origin/main` and accumulate; devrules judges when the accumulated work forms
  a release-worthy batch (or the user requests a release). Only then prepare
  the version/revision, CHANGELOG, and annotated tag. After the release commit
  and annotated tag are successfully pushed and `template release-audit`
  passes, run one immediate convergence on the publishing device with:

  ```bash
  devrules template auto-update run --apply --reconcile-ownership
  ```

  This triggers a near-immediate local application of release-visible changes
  to exact maintained repository roots assigned to the publishing device and
  admitted by template ownership, conflict, path-safety, and transaction gates.

- **Periodic cloud synchronization:**
  Other devices do not depend on the publishing task remaining active. Each
  independently opted-in scheduler polls the remote origin for newer annotated
  releases and converges its manually assigned maintained repositories. The
  same polling retries deferred maintained projects when the runtime release is
  current. Paused projects remain visible and manual-only; unregistered
  repositories are never inferred into scope.

## Current-Version Migration

Every release update and current-version retry follows the convergence default
in `code-change.md`. A verified release is the target contract. Supported old
schemas and layouts are migration inputs; preserve effective project data and
customizations while moving affected content to the current representation.

Use the existing template-sync plan, ownership baseline, module closure and
transaction journal. Trusted legacy sync state is persisted as current schema
4. Removed unchanged shared files and uncustomized seeds are deleted with
recoverable backups. If an old copy restores an original template-owned
retired file, remove it again; retain its verified retirement provenance.
Changed retired template content remains a semantic conflict, not an automatic
project-ownership adoption.

For preserved customized seeds or already project-owned retired files, an
attended Agent decides whether their content is still a current project
requirement, needs migration to a current owner, or can be recoverably retired.
Unknown or untrusted history is preserved until that judgment has evidence.
Do not use a broad age, filename or directory sweep. After moving valuable
content, remove obsolete active entries and references; keep recovery content
outside discovery and prompt-loading paths.

An unattended updater defers semantic conflicts at their existing module
boundary. The Agent resolves them within the authorized upgrade, reruns the
affected proof and resumes convergence. A local `applied` result proves the
transaction only; it does not prove that preserved historical project content
has been reviewed. Report unresolved migration separately from settled
surfaces. Repeated completed migration must be a no-op.

## Safety Invariants

- SessionStart remains read-only. Autonomous writes come only from the
  separately installed device scheduler or a manual `--apply` invocation.
- The latest status remains schema v1 for backward-compatible readers. Every
  authorized apply attempt also appends one device-private 0600 JSONL record
  whose digest chain, stable failure category, release identities, activation
  sentinel, project counts, and rollback outcome preserve historical evidence.
  Missing history means `never-recorded`; invalid, permissive, non-regular, or
  symlinked history blocks the next apply without rewriting the evidence.
  Dry-runs and lock contention do not mutate this ledger.
- First-time automatic initialization covers only manually registered,
  maintained GitHub worktrees assigned to the current logical device, and still requires an exact
  worktree, one verified GitHub upstream, a fetched attached branch, identical
  local/upstream commits, a clean worktree, and a complete path/ownership
  preflight. Discovery alone never authorizes a write.
- Recurring automatic convergence uses the Git-authoritative manual project
  portfolio. `maintained` is selected; `paused` is reported `manual-only`;
  `archived` and `excluded` stay outside maintenance. A missing project or
  unbound runtime device fails closed with an advisory and no inferred write.
- A registered repository that is itself the shared-template control plane is
  reported as `excluded`, not `missing`, and is never treated as a product
  project by automatic apply.
- Private device-local activity markers are not part of updater selection.
  Automatic and manual updater runs never read them, and they cannot rewrite
  portfolio scope or device assignment.
- A candidate must be a newer annotated release tag whose version, monotonic
  revision, exact commit, remote tag object, declared source repository, and
  default-branch ancestry all verify.
  These checks bind release identity and transport provenance, not a publisher
  signature. The current trust root is the declared repository and its write
  authorities; compromise of that authority can publish a malicious valid tag.
  Device opt-in must expose this trust model. Signed-tag enforcement needs a
  separately selected trusted signer and key lifecycle; never infer that key
  or claim cryptographic verification from an annotated tag.
- Runtime releases live under immutable versioned paths and are checked out at
  detached exact-tag commits. The canonical source repository still releases
  from its clean published default branch.
- The updater never checks out, resets, merges, pulls, or copies release bytes
  into the mutable `sourceRoot` as a substitute for a tagged runtime. After a
  successful `--apply`, it reconciles the configured GitHub `sourceRoot` with
  `origin` through `source reconcile` (fast-forward or conflict-free merge
  only). A blocked or dirty source is reported as `sourceSync` and does not
  roll back the runtime. Explicit source maintenance follows
  `shared-source-safety.md`. After reconciliation, the updater records a local carry-over observation. Source checkpoints, outstanding work and unknown coverage remain visible independently of runtime success; failure to observe preserves prior records and reports unknown. This does not discover offline devices, push backups or accept Draft PRs.
- Major upgrades require a one-time `--allow-major` decision or an explicit
  persisted device policy. The default scheduled policy never crosses a major
  version automatically.
- Workspace roots come from the device runtime locator as well as compatible
  registry records. Manual active project locations must remain inside one of
  those roots; display-name/alias fallbacks check only exact direct children.
  Nested repositories, archives, migration staging trees, and the shared
  template source require separate explicit enrollment. The default updater
  does not enumerate sibling directories or create branches/worktrees.
- A structurally complete adopted instance may converge locally even when the
  product repository has unrelated worktree changes. The template-sync
  planner's per-file baseline/provenance conflicts, source/target fingerprint
  revalidation, safe-path checks, repository lock, atomic writes, and rollback
  journal protect the governed paths without treating repository-wide Git
  cleanliness as an ownership signal.
- An adopted instance is structurally complete only when its required entry
  files and project manifest contract are valid. A manifest that is present but
  internally inconsistent or missing required profile/module metadata is an
  incomplete repair candidate; the updater reports it as deferred instead of
  treating a module-scope skip as a successful current sync.
- Project-instance version and revision metadata always come from the active
  immutable runtime release supplied to the apply transaction. A stale
  `devrules/template.json` inside the target project is never allowed to
  downgrade the generated manifest; the project-local copy is updated by the
  same template-sync transaction.
- Anchor convergence resolves existing directory aliases through physical
  `realpath` identity before writing. This prevents duplicate README writes on
  case-insensitive volumes while preserving distinct directories on
  case-sensitive filesystems.
- First-time initialization and repair of an incomplete instance still require
  fetch-backed attached-branch checks with identical local/upstream commit
  SHAs. An incomplete instance may resume only when a device-local 0600 receipt
  proves its exact updater-owned dirty paths and fingerprints; unrelated or
  concurrent edits invalidate that narrow authority.
- `shared` files follow the released template; `seed` files become
  project-owned after first installation; `local` files are never synchronized.
  Each project may narrow automatic updates with the project-owned
  `devrules/config.json#templateSync` module scope; invalid or unknown scopes
  fail closed, and dependency/atomic closure is mandatory.
  A module conflict defers that module plus its dependency/atomic closure while
  independent safe modules may commit in one rollback-capable transaction.
- The updater never stashes, resets, rebases, force-pushes, deletes branches,
  erases project data, or bypasses a template-sync conflict.
- For every Skill declared by `registry/skills-bundle-authority.json`, the
  private `biggameking/jax-skills` clone is the only authority. Release
  activation and current-version retry runs fetch that authority, fast-forward
  it only when Git proves a clean non-diverged worktree and the fetched commit
  passes the policy's upstream checks (`workflows/skills-bundle-authority.md`),
  then update global and eligible project Skill projections. Local projection drift, a dirty/ahead/
  diverged authority clone, or an unverifiable remote defers the Skill part and
  records the block; automatic update never overwrites local Skill work.
  Any same-ID compatibility asset embedded in the template is explicitly
  delegated in `templateDelegatedSkillIds` and remains `defaultEnabled=false`,
  so global hook refresh cannot claim or overwrite the bundle projection before
  the maintained-Skill lane evaluates it.
- Template-owned content follows the released template; project-owned content
  follows the project. Template-owned means released `shared` files, the
  devrules-managed regions of entry files (`DEVRULES:ENTRY` / `ROUTING`), and
  generated README directory maps. Seed files after installation, project
  memory, README `Project Context` sections, and product paths are
  project-owned. A template defect found while working in a project is fixed
  in the template source (`workflows/shared-source-safety.md`), never only in
  the project copy.
- The maintaining device (the project's active portfolio device, the only one
  that converges it) settles template-owned bytes after each run: it commits
  them alone as `chore(devrules): sync template <version> (revision <n>)`,
  pushes that commit to the tracked default branch, and reads it back
  (`repositorySettlement: template-settled`). It settles only when the branch
  equals its fetched upstream, nothing is staged, the template plan is current,
  and each entry or README change sits entirely inside devrules-managed
  regions. When upstream holds only template-sync commits whose bytes equal
  the local changes, it fast-forwards over them losslessly. Otherwise, and for
  updater-written project-owned paths, the project stays
  `pending-project-workflow`: the project's own workflow reviews and publishes
  them. The updater never pushes product or project-owned bytes, never opens
  pull requests, and never force-pushes. A project that tracks `devrules/`
  stays pending while its Git HEAD records an older template than its working
  copy (`templateSettlement.lagging`, counted in `settlementOverdueCount`).
- When an older updater already left a released, baseline-verified template
  residue, the authorized settlement lane may run `devrules repo
  checkpoint-template-sync --repo <repo> --apply`. That command commits only
  current template-owned paths and managed entry blocks, preserves product and
  project-owned paths unstaged, and never pushes. The normal product
  verification, push, and fetch-backed readback still follow.
- A dirty maintained project is an attended settlement task, not a permanent
  template-update exception. The Agent inventories staged, unstaged, untracked,
  ignored, linked-worktree, and branch-only changes; separates authored product
  work, generated output, and template-owned paths by content and ownership;
  preserves recoverable snapshots before Git topology changes; then commits and
  publishes only coherent reviewed units through that project's workflow.
  Reconcile fetched upstream and local branches after the owned work is safe,
  rerun template sync, and verify repository readback. A scheduled run records
  the deferral and retries; an attended update continues this work unless a
  protected or genuinely unowned boundary is evidenced. Do not infer that a
  large dirty count authorizes deletion or an all-path commit.

## Selection Observability

Every updater selection report names its `scope`, `sourceStatus`, logical device,
registered, resolved, missing, and control-plane-excluded counts, plus refresh mode. The scope is
always `manual-global-portfolio` / `manual-authority`; activity metrics remain
disabled. See `multi-device-project-portfolio.md` for registration and
migration rules.

## Commands

Read-only observation:

```bash
devrules template auto-update status --json
devrules template auto-update history --limit 20 --json
devrules template auto-update agent-status --json
devrules template auto-update run --dry-run --json
```

`template auto-update status` reports the last persisted attempt for audit
history and also performs a best-effort, read-only live-runtime readback. The
`statusSource` field is therefore `last-persisted-attempt`; use
`runtimeReadback` (and its `reconciliation.status`) for the current runtime.
If the readback is unavailable, the command remains non-mutating and reports
`runtimeReadback.status=unavailable`; it does not retry, refresh, or roll back
the runtime. A `live-runtime-confirmed-history-stale` result means the current
runtime is verified while the persisted attempt captured an older path, so no
recovery action is required.

Manual one-shot activation and convergence:

```bash
devrules template auto-update run --apply --reconcile-ownership
```

Add `--allow-major` only after reviewing the major-version migration. A manual
major upgrade does not make later major upgrades automatic.

Install or repair the independent scheduler only after device-local opt-in:

```bash
devrules location install-launcher --apply
devrules template auto-update ensure-agent --apply --reconcile-ownership
```

Remove that opt-in with:

```bash
devrules template auto-update uninstall-agent --apply
```

## Execution Sequence

1. Validate the device update lock and append-only attempt ledger. A
   schema-valid lock whose recorded process
   is conclusively absent may be recovered after token/inode revalidation;
   live, unreadable, invalid, or indeterminate ownership remains locked. Then
   acquire the lock exactly once, reject an invalid history chain without
   changing it, and write a `running` status record.
2. Resolve the active runtime profile and require a switchable device-local
   `runtime.json` for apply.
3. Validate the manual global portfolio, resolve the runtime ID to one logical
   device, and select maintained project records assigned to it. Resolve only
   declared active locations and bounded name/alias fallbacks. An unbound
   device or invalid portfolio selects nothing and reports the reason.
4. Verify the current exact release and query the authoritative remote for
   newer annotated tags.
5. Clone a candidate into staging, verify its complete release identity and
   ancestry, then install it under `releases/v<version>`. Clone, object
   verification, and candidate checkout each receive a conservative ten-minute
   operation budget rather than sharing an inferred short total deadline.
6. Atomically switch the runtime locator, freshly resolve it, and require its
   exact release identity to match the verified candidate before refreshing
   global managed assets.
   Then fetch/fast-forward the maintained Skill authority and converge its
   global projections. A successful device-level Skill sync also refreshes the
   current device's catalog observation. Refresh the idle-resource scheduler
   and template-update scheduler only when each was already installed.
   Scheduler source is loaded from the verified new release; template update
   opt-in does not grant simulator-maintenance opt-in. Each device refresh has
   a five-minute observation budget. Reaching that budget is an indeterminate
   partial-refresh state, not proof that the new runtime is bad and not
   authority for an immediate runtime rollback.
7. Resolve the current device's manually assigned records under enrolled
   workspace roots. Report missing paths and escaping/template/duplicate
   candidates without scanning siblings. Send maintained missing instances
   through the first-time initialization gates and classify paused records as
   `manual-only`. For each selected complete adopted project, run
   ownership-aware per-file transactional template sync locally without
   committing or pushing, then converge maintained Skill projections under that
   exact project root. First-time and incomplete adoption retains its
   fetch-backed Git and updater-receipt gates. Report local application and
   repository publication settlement as independent states.
   The default fair-convergence round allows up to 60 minutes, with up to five
   minutes for each fetch. Exhaustion defers untouched projects to the next run;
   it never reclassifies them as failed or abandons a partially owned process.
8. Build one release-bound activation sentinel for runtime, global assets,
   maintained Skills, each applicable scheduler, and project convergence. Each
   surface is exactly `pass`, `fail`, `deferred`, or `not-applicable`.
   Persist one accounting-complete status: every discovered project is exactly
   `applied`, `current`, `deferred`, or `manual-only`. A deferred project may
   also report `partialApplied` and its blocked modules.
9. Append the privacy-safe attempt record after the final result is known.
   Raw reasons, repository paths, tokens, and credentials never enter the
   ledger; only a stable failure category and reason digest are retained.
   Failed or deferred records may expose a `review-required` Growth candidate
   reference, but never write or promote a canonical rule, decision, or memory.
10. Reconcile the configured GitHub `sourceRoot` with `origin` through
    `source reconcile`. This does not change `sourceRoot`'s path. A blocked
    source worktree is reported as `sourceSync` and does not roll back runtime
    activation.
11. On a later run, retry every deferred maintained repository even when no newer
   template release exists. Never retry paused `manual-only` repositories
   automatically.

If runtime activation returns a deterministic failure, restore the previous
runtime and device surfaces. The failure sentinel identifies the exact failed
surface and marks later unobserved surfaces as deferred. If only a refresh
observation deadline is reached,
preserve the selected new runtime, report that re-observation is required, and
inspect current surfaces before choosing rollback; one slow command must not
trigger a second large state change.
If a project transaction fails, its journal rolls the project bytes back. A
successful partial module transaction is not rolled back merely because another
module remains deferred; that distinction is explicit in status output.

## Acceptance

- Dry-run creates no runtime, scheduler, status, or project changes. It reports
  selected maintained repositories and missing/incomplete initialization
  candidates as `unchecked`; paused repositories are `manual-only`, not
  `deferred`, because project Git gates and mutations are intentionally not
  executed.
- Agent installation is idempotent and stores its device policy outside Git.
- Exact remote release verification rejects lightweight, rewritten, stale,
  mutable-revision, wrong-repository, or non-descendant candidates.
- Project accounting satisfies
  `discovered = applied + current + deferred + manual-only` on every completed
  run.
- Selection evidence identifies the manual logical device, registered/missing
  counts, and every path exclusion; default runs do not invoke repository or
  activity discovery.
- Repeated current-version runs continue convergence and become no-ops after all
  eligible repositories and maintained Skill projections are current.
- Existing status schema-v1 readers continue to work. Missing attempt history
  is non-fatal, while truncated, tampered, permissive, symlinked, or malformed
  history fails visibly and is never silently replaced.
- Every completed apply attempt has one digest-chained history record and an
  activation sentinel covering all seven update surfaces. Failure text is
  retained only as a digest; candidate evidence remains review-only until the
  governed evolution workflow accepts it.
- A release update or current-version retry reports the maintained Skill
  authority state, projection actions, and current-device observation; a
  blocked local projection remains untouched and is retryable after an explicit
  authority/adoption decision.
- A project reported `applied` has converged its eligible local devrules paths
  to the released template. `repositorySettlement`, `templatePublication` and
  `remoteWriteAttempted` state whether its template-owned bytes were settled
  and published, or which reason keeps them pending for the project's own
  workflow. Template conflicts and unsafe
  writes still defer only the affected project or module.
- Final evidence includes release identity, scheduler health, workspace/project
  counts, per-project reasons, relevant self-tests (including the refresh-timeout
  disposition test), and a clean release audit.

Last updated: 2026-09-26
