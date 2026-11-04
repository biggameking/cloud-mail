---
description: Unified update and release convention for the shared devrules template across devices, including source-controlled local-acceptance packets for feature branches and pull requests.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
---

# Unified devrules Update Convention

This is the standing convention for ALL shared-template updates, on every
device. It replaces the older "every feature/fix commit triggers a release
unless the user requests an unreleased checkpoint" default.

## Principles

- The remote `origin/main` is the authority for **published** shared-template
  history. A device-specific commit may remain local while a Nutstore or other
  file synchronizer is concurrently moving source bytes; it is never silently
  discarded. Runtime apply records such commits in the device-local commit
  ledger and leaves merge/push to an explicit authority review.
- Updates are **not released by default**. Releasing is a separate, delivery
  decision owned by devrules.
- A release is a snapshot of `main`, so it automatically carries **all**
  previously unreleased accumulated commits.
- After a release, other devices fetch and apply it automatically through the
  device scheduler (`template-auto-update`); child repositories need no manual
  sync for unreleased updates.
- A feature submitted through a pull request or shared non-main branch carries
  its own committed delivery and local-acceptance packet. Cloud execution gaps
  are explicit deferred validations, never implied passes.
- All repairs and behavior changes land in the template **source** first;
  source is the single delivery authority and an installed runtime is always
  its derivative. An immediate-effect runtime installation is always paired
  with the source commit in the same task — never runtime-only, never
  projected from uncommitted bytes (see the dedicated section below).
- Compatibility means current-version convergence by default, as defined in
  `workflows/code-change.md`. A feature that changes persisted formats, managed
  files or active entry paths includes its old-to-current migration and exit
  proof. Keeping every historical variant working indefinitely is not release
  acceptance.

## Non-release updates (default)

- **Applies to**: fixes, incremental features, documentation, governance
  tweaks, and any change that does not form a delivery milestone on its own.
- **Action**: `commit` + `push` to `origin/main` directly. Do NOT prepare a
  version/revision, tag, enter `releases/v<version>`, or advance the CHANGELOG
  version header.
- **Commit discipline** (unchanged): follow `workflows/git-multi-device-sync.md`
  / `shared-source-safety.md` (fetch, clean/equal, multi-writer convergence).
  A commit contains only this task's files; leave other in-flight
  parallel-session changes in the working tree untouched.
- **Genericity gate**: before pushing shared-template commits, run
  `devrules template release-audit --source-root <source-clone>
  --genericity-only`. A registered project name in the managed payload fails
  here, at the checkpoint, instead of blocking the next release.

## Device-specific commit retention

The runtime version lane and the mutable-source publication lane are separate.
When `template auto-update run --apply` runs, it observes the exact configured
devrules source clone and the private `biggameking/jax-skills` authority clone,
then records local-ahead commits in `~/.config/devrules/device-commit-ledger.json`
with mode 0600. The ledger is device-local and is not a replacement for Git.

This intake does not fetch, merge, rebase, checkout, reset, stash, copy, or push
either repository. Clean local-ahead commits become `pending-review`; dirty or
diverged histories remain `deferred`. The runtime may align to a verified
release while reporting that authority work remains. A later merge/push is
allowed only through the explicit source or Skill-bundle workflow after each
commit's ownership and content have been reviewed. This preserves intentionally
small device fixes without treating a file-sync arrival as permission to
overwrite another device's work.

### Required attended review after device convergence

The scheduler is a deterministic intake, not a semantic reviewer. On every
attended device update, the Agent must consume its device-commit ledger and
`source status --fetch` before claiming the device settled. Review every
local-ahead commit, noncurrent local branch, and dirty path in each declared
authority clone against the fetched default branch. Classify each item as
already incorporated (with equivalent upstream evidence), useful and owned
(port to the current architecture), unrelated/in-flight (preserve and name its
owner), or unsafe/unclear (preserve for further evidence). A divergent SHA alone
does not prove unique functionality, and byte equality alone does not prove a
whole branch can be discarded.

For useful owned content, preserve both source checkpoints, integrate from a
fresh default-branch baseline under `shared-source-safety.md` or the Skill
bundle workflow, run focused tests, and publish only the reviewed change through
the required Git readiness and readback gates. If source reconciliation cannot
proceed because another task owns dirty bytes, use an isolated review worktree;
do not silently close the ledger item or rewrite the protected worktree. Record
the exact remaining item, evidence, owner, and next safe action in the update
receipt. An attended update is a checkpoint while any reviewed item still needs
integration; a runtime `pass` is not a claim that device-specific changes reached
the next release. Repeat this review at the next attended update until each item
has an upstream acceptance or an explicit rejected/superseded disposition.

The intake must not report `current` or overall `pass` merely because the
checked-out branch equals its upstream. An incomplete branch/worktree inventory
or retained noncurrent branch, dirty linked worktree, active Git operation or
stash reports a deferred settlement state; this is an
update receipt, not a blocker for routine development. Preserve historical
ledger identities, but supersede an obsolete identity when fresh observation
names the same exact authority root. Archive reviewed equivalent branch history
before removing its local ref. Recover accidental tracked-output deletions
from committed source after preserving their exact deletion patch.

## Source-first repair and paired immediate-effect runtime relief

Source is the authority; runtime is a projection. A managed runtime directory
(Pi, Claude Code, Codex, Cursor, or any installed surface) must always be
derivable from committed source or a published release snapshot. The following
are hard requirements, not conventions:

1. **Runtime-only repair is prohibited.** A defect observed in an installed
   runtime is fixed by committing the repair to the template source (direct
   main under its finalization contract, or a PR branch with its delivery
   packet). Editing, patching, or hand-projecting the installed runtime
   without the corresponding source commit violates this convention even when
   the user asks for an immediate fix.
2. **Immediate effect is a paired operation.** When the user asks a change to
   take effect immediately, the task performs the source commit AND the
   runtime installation together in the same task. An installation that
   bypasses the release pin (projecting a worktree or branch through the
   managed installers) is permitted only when the projected template root is a
   clean, committed Git state on a named commit; dirty or uncommitted bytes
   must never be projected.
3. **Relief is recorded and bounded.** The pairing (source commit SHA and
   projection digest) is recorded in the task's delivery packet or update
   receipt, and the relief ends when the next release containing the change
   converges on the device through `template auto-update run`. A bypassing
   install never substitutes for the source commit, and a source commit
   without a release keeps the previous release running on devices — both
   halves are required for "take effect immediately, and stay effective".

## Pull request and shared-branch feature delivery

When a material feature is deliberately delivered through a pull request or
shared non-main branch, `rules/self-iteration-delivery.md` becomes mandatory.

- Commit `delivery/changes/<change-id>/manifest.json` and `report.md` on the
  same branch as the implementation.
- Record exact scope, changed paths, acceptance criteria, implementation
  details, executed validation, deferred local validation, risks, rollback,
  merge steps, and post-merge checks.
- The manifest is authoritative; a PR body only links to and summarizes it.
- A branch-only handoff has the same packet requirement even when no PR exists.
- Run `node scripts/self-iteration-delivery.mjs validate --manifest
  delivery/changes/<change-id>/manifest.json --base-ref <base-ref>` before
  handoff or readiness claims.
- Keep the PR draft and use `local-validation-required` whenever a blocking
  local command has not run.
- On the authoritative local device, run all blocking commands, bind evidence
  to each acceptance criterion, update the packet to `locally-accepted`, commit
  that acceptance update, and merge the exact tested head.
- GitHub Actions remain prohibited. Missing hosted CI is not repaired by adding
  `.github/workflows/**`; the branch packet must expose repository-native local
  commands instead.

Direct-main updates remain governed by the ordinary finalization and
verification contract and do not require an artificial branch packet.

## Parallel task finalization

- `收尾` always closes the active task first: verify its acceptance evidence,
  own only its paths or hunks, commit those units, push `main`, and read the
  remote branch back. Other tasks' dirty paths are explicit exclusions, not a
  reason to block or absorb them.
- In a devrules finalization manifest, request `release.mode=auto`. When any
  excluded delta remains, the planner deterministically resolves that request
  to a completed `checkpoint` with `release-deferred-parallel-delta`; it does
  not require version metadata, create a tag, or run convergence.
- The final task that leaves no excluded or unowned delta keeps `auto`. It
  computes the version floor from all commits since the latest annotated tag,
  including earlier tasks' pushed checkpoints, then performs the single release
  commit, annotated tag, audit, and publishing-device convergence.
- A deferred release is not an incomplete task. An uncommitted owned delta,
  failed push/readback, changed exclusion, or failed acceptance criterion is.

## Release judgment (owned by devrules)

devrules evaluates the accumulated unreleased commits (supported by
`devrules source publish-readiness` / `template release-audit`) and cuts a release
when:

1. the accumulated batch forms a complete, deliverable, cross-project-applicable
   unit; or
2. the user explicitly requests a release.

Before judging the batch ready, review each affected format, managed-file or
entry change for supported old-to-current migration, preservation, retirement,
repeat-run and recovery evidence under `workflows/code-change.md`. A skipped
version uses the owner's supported migration path. A required unresolved
migration keeps its dependent release behavior unaccepted; passing source tests
alone does not replace this review. Use existing acceptance evidence rather
than inventing another release receipt or migration scheduler.

Then, and only then, run the existing release path in order: align version
number + revision, update CHANGELOG, regenerate routing artifacts
(`routing-catalog.mjs compile --apply`), and — when the source carries
`docs/system-showcase/` — review its narrative against the new CHANGELOG
section and regenerate the page (`docs/system-showcase/README.md`; the release
audits reject a stale page), commit and pass
`template release-audit --pre-publication` (which also runs the
`registry/release-smoke.json` behavior set plus every selftest affected since
the previous release tag on the exact committed candidate) before branch/tag
publication,
push the branch and annotated tag with exact readback, pass
`template release-audit`, and run `template auto-update run --apply
--reconcile-ownership` on the publishing device.

To withdraw a published release that proved harmful, add its version, reason
and date to `registry/release-withdrawals.json` on the default branch and push;
tags are never deleted or moved. Devices skip listed versions, and a device on
one sees it in `template auto-update run`. A device owner can hold updates with
`template auto-update pin --version <v> --apply` or return to an installed
release with `template auto-update rollback [--to <v>] --apply`, pinned until
`unpin --apply`. Recovery and reports: `workflows/template-runtime-rollback.md`.

A single isolated commit that does not meet milestone value keeps accumulating;
it must not force a release just because a commit was pushed.

## Release propagation

- After a release, other devices poll the remote annotated release through
  their independently opted-in device scheduler and converge ("apply") eligible
  repositories automatically (`workflows/template-auto-update.md`). Devices that
  are offline pick it up on their next polled refresh.
- Child repositories are not manually synced for unreleased updates; they
  receive everything at the next release.
- In each child repository, template-owned content follows the release and is
  committed and published alone by the maintaining device; project-owned
  content follows the project's own commits. A template defect found in a
  child repository is fixed in the template source, not only in the project
  copy (`workflows/template-auto-update.md`).

## Supersedes

- The previous default in `workflows/template-auto-update.md` ("Publish-time
  immediate run (required): a commit/push request includes release
  publication unless the user explicitly asks for an unreleased/commit-only
  checkpoint") and the matching run instruction in
  `routing/domains/core-engineering.json`. The propagation mechanism itself
  (immediate convergence after a judged release + periodic cloud
  synchronization) is unchanged.
- References the earlier web-access commit such as
  `11da716`/`b230689` were landed under the old default; nothing about them is
  lost — they are on `origin/main` and will ride the next release.
