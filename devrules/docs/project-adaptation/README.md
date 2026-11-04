# Existing-project adaptation

Adaptation brings an existing project's structure and Agent working information
into its selected devrules contracts while preserving business behavior. The
owner is `workflows/project-directory-contracts.md`; this is not another
initialization engine or automatic bulk cleanup.

## Commands

```sh
devrules directory inventory --repo /exact/project --json
devrules directory adapt-plan --repo /exact/project --input /owned/spec.json --json
devrules directory adapt-apply --repo /exact/project --input /owned/plan.json --reviewed-plan <plan-id> --apply --json
devrules directory adapt-rollback --repo /exact/project --id <plan-id> --reviewed-plan <plan-id> --apply --json
```

Save plan JSON to an owned evidence location outside the inventoried input
surface (for an adopted project, `devrules/runtime/reports/` is appropriate).
If an untracked plan/spec is added to the project after planning, it changes
the baseline and must be reconciled. Inventory is read-only. Mutation commands
require explicit `--apply` and a digest-bound review; that review is ordinarily
performed by the Agent under the user's existing adaptation authorization.
Commands run without a shell, with the current user's permissions, a two-minute
timeout per check, and bounded output. Inspect their argv and the scripts they
invoke before approving them. Test/build commands should write only ignored
runtime outputs. Their other side effects cannot be generically undone.

The plan specification has `rationale`, `invariants`, `moves`, `edits`, `checks`
and optional `profile`. See `templates/project-directory-contracts/adaptation-spec.json`.
Moves declare a directory `intent` and must pass the existing placement guard.
Moves name original paths; edits also address original paths and are applied
before a move. Replacements require exact occurrence counts. Move chains,
collisions, unsafe paths, symlinks and absent/uninventoried sources are rejected.
Replacements must resolve to an inventoried file before and its mapped path
after the move. Arbitrary code substitutions are rejected. Extensionless
imports, aliases and native group-relative references that this check cannot
prove need the native owner; do not force them through a literal replacement.
Plans bind the exact repository root, HEAD and observed baseline. The reviewed
digest changes whenever the plan changes.

## Required project review

Use inventory roles as evidence for navigation, not semantic truth. Inspect
unmapped files and native import/build/runtime references. Literal reference
candidates omit dynamic paths, aliases and large/binary content; they do not
certify that every reference is found. Keep meaningful existing layouts,
framework entry points, package boundaries and native build project structure.

Reconcile these surfaces in the existing project truth/acceptance record:

| Surface | Required disposition |
| --- | --- |
| Source, tests, assets, tooling | Actual responsibility, retained native paths or verified migration |
| Agent entry | Preserve human instructions; bind the existing routing owner |
| Memory and accepted decisions | One canonical source; no loss or silent rewriting |
| Context anchors | Useful module-level links, no per-directory empty placeholders |
| Progress and evidence | Keep current phase and evidence under the existing lifecycle owner |
| UI / Apple / other specialist capabilities | Applicable, intentionally unselected or unresolved; activate only selected workflows |
| Adoption and project classification | Preserve actual configuration and authority; higher adoption is not better |

Missing surfaces may be repaired using their existing owner and selected
profile. The migration executor deliberately cannot author arbitrary new
business logic or invent project facts. A project's supported CLI/build/test
checks, and target-specific verification when needed, determine acceptance.

## Recovery and limits

Private journals and preimages live in `devrules/runtime/project-adaptation/`.
Execution rejects tracked runtime files or a runtime not ignored by Git; do not
publish it. Journals are written
before mutation. Individual content replacements are staged and renamed;
whole batches are recoverable rather than filesystem-wide atomic. A failed
check triggers rollback of task-owned files when their current bytes match
known pre/postimages. Later user edits are preserved as recovery conflicts.
Unrelated test-command side effects require separate inspection.

Only one cooperative transaction runs per repository. After a process crash,
inspect the lock's PID and current process identity; never delete an active
lock. Once its owner is proven inactive, preserve the journal and any `.next`
or `content-*.tmp` artifacts, reconcile their state, remove only the stale lock
and conflicting task-owned staging artifacts, then invoke `adapt-rollback`.
The helper never guesses that an old lock is safe to steal. External editors
and arbitrary processes do not honor this cooperative lock; avoid concurrent
writes to a migrating boundary. Rollback may leave empty created directories.

Coverage is Git tracked and non-ignored untracked regular files. Secrets,
symlinks, hardlinks, nested repositories and files over 4 MiB are not migrated;
their omissions remain visible. Inventory caps at 50,000 names; transactions
use bounded batches with private journal size checks. Unsupported boundaries
are reviewed through their own owners, not silently classified as safe.

Passing selected tests proves only those observed behaviors. Swift source-byte
preservation is static evidence, not an Xcode build, device or App Store result.
No command enables background automation, changes adoption profile, registers
projects, publishes releases or automatically adapts other repositories.
