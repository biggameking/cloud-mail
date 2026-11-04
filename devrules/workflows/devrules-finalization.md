---
description: Close one task containing one or more completed features through exact evidence, per-feature commits, recoverable publication, and project-specific release adapters.
ownership: shared
governs: release
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# Task Finalization Workflow

Use this workflow when the user explicitly asks to `收尾`, finalize, wrap up,
commit and push, or complete publication for scope already established in the
active task. The scope may contain one feature or several independently
valuable features and may target an ordinary project or devrules itself.

`收尾` authorizes routine completion, per-feature commits, and Git push for the
exact task scope. Release closure is a second, repository-level decision: a
parallel task may complete after its exact checkpoint push while unrelated
task bytes remain, and the final task that leaves the shared source converged
owns the accumulated release. It does not authorize a new feature, unrelated provider write, Production
deployment not already requested, financial, credential, destructive,
force-push, tag replacement, or ambiguous-target operation.

## Phase 1: Reconstruct the Feature Ledger

1. Resolve every exact repository. For devrules/shared-template work, resolve
   the mutable source with `devrules location source`; never edit an installed
   `releases/v<version>` runtime.
2. Reconstruct features from user requirements and corrections, current Goal
   and plan, task-delta, proof/work receipts, Project Truth, Git state, and the
   implementation. Do not treat every prompt as a feature or assistant prose as
   completion evidence.
3. A feature is one independently valuable, verifiable, and reversible outcome.
   Give it a stable ID, objective, dependencies, conventional commit subject,
   release impact, owned paths or hunk IDs, and falsifiable acceptance criteria.
4. Run `devrules finalize inspect --repo <repo> --json`. Bind fresh passing
   evidence to the returned workspace fingerprint. Every changed path or text
   hunk must be owned exactly once or explicitly excluded as unrelated.
5. Store the versioned input outside tracked product files. Use
   `templates/ops/finalization/finalization-manifest.template.json` as shape
   guidance; transcript text is never executable input.

## Phase 2: Prove Every Feature Complete

Run focused behavior checks, routed audits, repository gates, and task-delta
review appropriate to each feature. Then run:

```bash
devrules finalize plan --repo <repo> --input <manifest.json> --json
devrules finalize audit --repo <repo> --input <manifest.json> --json
```

The batch is ready only when:

- every acceptance criterion has passing evidence for the exact fingerprint;
- dependency order is acyclic;
- every current delta unit is uniquely owned or explicitly excluded;
- existing staged work, detached HEAD, missing upstream, behind/diverged
  history, changed expectations, or ambiguous hunks do not remain;
- each feature has one non-empty commit unit or an already-reachable commit;
- an already-reachable commit is never mixed with new delta in the same
  feature unit; that ambiguous history must be reconciled before publication;
- release metadata, when applicable, matches the deterministic SemVer floor.

Small routine omissions already inside the requested feature—tests, docs,
generated contracts, or release metadata—may be completed and reverified.
Missing product behavior, an unresolved decision, or material scope expansion
blocks the batch. Do not silently publish only the convenient subset; a smaller
batch requires an explicit new scope.

## Phase 3: Plan Commits And Releases

- Default to one feature per independently reversible commit, including its
  tests and required docs. A separately reusable prerequisite may be its own
  dependency feature.
- Full-path ownership is preferred. Disjoint tracked-text hunks may belong to
  different features. A shared binary, untracked file, or inseparable hunk
  fails closed instead of being guessed or interactively staged.
- Compatible features in the same repository and release train form one
  release group. Different repositories or release trains use separate
  transactions.
- Breaking behavior sets a major floor, backward-compatible capability a minor
  floor, and fixes/docs/internal refinements a patch floor; the highest impact
  in each release group wins.
- `none` means verified local commits only. `checkpoint` means verified branch
  publication without inventing a release. `auto` asks the repository adapter
  to decide between a parallel-safe checkpoint and the accumulated release.
- For devrules/shared-template work, `auto` resolves to `checkpoint` when the
  exact plan contains excluded paths or hunks owned by other active tasks. The
  receipt records `release-deferred-parallel-delta`; the transaction is still
  complete after branch push and remote readback, and every excluded byte must
  remain unchanged.
- When no excluded delta remains, devrules `auto` remains `auto`. Its SemVer
  floor is the highest impact across both the current task and every committed
  change since the latest annotated release, so the last converging task carries
  all earlier checkpoint commits. Materialize the version/revision, CLI
  identities, changelog, and annotated tag only in this path.
- Generic repositories retain their declared release behavior; an `auto`
  release is never silently deferred unless their own adapter defines it.

## Phase 4: Execute Or Resume The Transaction

Apply only the exact current plan digest:

```bash
devrules finalize apply --repo <repo> --input <manifest.json> \
  --expected-plan-digest <sha256:...> --apply --push --json
```

Use `--push` only for `checkpoint` or `auto`; omit it for the local-only `none`
mode. `--converge` is valid only when the resolved plan remains a
devrules/shared-template `auto` release. A requested `auto` plan that resolves
to `checkpoint` must be applied with `--push` and without `--converge`.

For an interrupted operation:

```bash
devrules finalize status --repo <repo> --transaction <id> --json
devrules finalize resume --repo <repo> --transaction <id> --apply --push --json
```

The kernel serializes writers, revalidates every owned unit before staging,
commits in dependency order, journals after every irreversible step, fetches
and verifies remote branch state, pushes without force, creates the annotated
tag only after branch readback, and verifies the exact remote tag object and
commit. Repeated status/resume after completion is an idempotent no-op.

Generic projects stop at their declared Git/release boundary. They never gain
implicit Production deployment authority.

## Phase 5: devrules Release Adapter

For a devrules/shared-template plan whose resolved mode remains `auto`, first
align the compatible version, monotonic revision, CLI identities, changelog,
and release commit. The exact apply uses `--converge`:

```bash
devrules finalize apply --repo <source-root> --input <manifest.json> \
  --expected-plan-digest <sha256:...> --apply --push --converge --json
```

Before branch push or tag creation, the adapter must pass
`template release-audit --pre-publication` on the exact clean committed
candidate. This checks source integrity, payload genericity and personal-data
boundaries, and runs the candidate's `registry/release-smoke.json` behavior set
on that exact commit, without claiming a published release. Failure preserves local
commits, leaves remote refs unchanged and prevents runtime activation.
After branch and tag readback, the adapter must also pass `template release-audit`,
install the immutable runtime, refresh global Agent and maintained Skill
surfaces, and converge registered projects. A project ownership conflict is
reported and deferred, never overwritten. Other opted-in devices converge on
their scheduler cycle.

Before completion, distill useful facts through memory maintenance, then release
obsolete task-owned artifacts through idle-resource maintenance. Preserve active,
parallel and unknown-identity material. Existing owners handle grace and cleanup;
this adds no task ledger or completion record requirement.

## Done Criteria

- The receipt maps every feature to its acceptance results and exact commit.
- Excluded or unresolved changes are reported and remain byte-for-byte outside
  feature commits.
- Commit order, branch readback, and the release decision are exact. A deferred
  parallel release names its excluded units and leaves version/tag/convergence
  not applicable; a selected release records exact groups, version/tag, adapter
  audit, and convergence status.
- The transaction is `complete`; `interrupted`, `committed`, `pushed`, `tagged`,
  or `published-awaiting-convergence` is not a completion claim.
- No staged debris, accidental generated output, duplicate commit, moved tag,
  or unauthorized external/Production effect occurred.

Last updated: 2026-08-24
