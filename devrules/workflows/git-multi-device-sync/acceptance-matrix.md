---
description: Local acceptance suites and scenario matrix for changes to the devrules Git sync, publication, and handoff tooling.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Git Sync Detail: Acceptance Matrix

On-demand section of `../git-multi-device-sync.md`, read changing the devrules sync, publication, or handoff tooling itself. The
contract is unchanged by the split.

## Acceptance Matrix

For the devrules authority repository, run the automated suites locally first.
They use temporary repositories and local bare remotes only. This local gate is
the required release practice for the shared template; hosted automation may
supplement but does not replace its evidence:

```bash
node scripts/devrules-sync-selftest.mjs
node scripts/registry-runtime-selftest.mjs
node scripts/template-authority-selftest.mjs
node scripts/template-sync-ownership-selftest.mjs
node scripts/runtime-location-selftest.mjs
node scripts/design-selftest.mjs
node scripts/model-game-selftest.mjs
node scripts/github-actions-policy-selftest.mjs
node scripts/git-publish-readiness-selftest.mjs
node scripts/developer-services-registry-selftest.mjs
node scripts/developer-services-apple-selftest.mjs
node scripts/production-readiness-selftest.mjs
node scripts/code-health-selftest.mjs
```

Then verify the real authority repository and workspace without changing product repositories:

```bash
devrules template status --fetch --json
devrules location audit --json
devrules repo preflight --repo . --fetch --expect-sha "$(git rev-parse HEAD)" --json
devrules repo handoff --repo . --fetch --json
devrules registry refresh --root <workspace> --json
devrules workspace git-status --root <workspace> --json
git status --short
```

| Requirement | Evidence | Pass criterion |
| --- | --- | --- |
| Runtime path switching | runtime-location self-test plus `location audit` | One device-local profile independently selects a valid canonical template and workspace roots; changing it switches the next launcher process, invalid templates fail closed, and offline workspaces are reported without creating paths. |
| Template source authority | `template status --fetch` plus authority self-tests | Source is a clean, exact annotated-tag commit in its own Git repository; actual remote matches `template.json`; upstream exists; local commit, upstream, and remote tag object agree. A declaration-only, lightweight-tagged, stale, or unpublished source is rejected. |
| Exact start state | `repo preflight --fetch --expect-sha` | `ready=true`, fetch was checked, branch is attached, worktree is clean, expected/local/upstream SHA are equal, and `ahead=0`, `behind=0`. |
| Verified device handoff | `repo handoff --fetch`, `git-coordination-inventory-selftest.mjs`, and handoff self-test | Record contains branch and exact SHA, a complete hidden-state inventory digest, and the same clean/equal state. Dirty current/linked worktrees, unpublished non-current branches, unfinished Git operations, ahead, behind, detached, missing-upstream, and diverged states are blocked. Preserved stashes remain explicit advisory carry-over and are never silently dropped. |
| Conflict isolation guarantee | selective-module, dependency-closure, and conflicting-deletion self-tests | The conflicted module, its dependents, and atomic peers receive no writes; independent safe modules may apply in one rollback-capable transaction and report a partial result. Global authority/state failures leave every managed byte unchanged. |
| Transaction safety and recovery | injected-failure rollback and manual-recovery self-tests | Failed apply restores pre-transaction bytes; a completed journal can be restored explicitly; repeat sync remains valid. |
| Managed deletion safety | safe/conflicting-deletion and ownership-lifecycle self-tests | A shared file or uncustomized seed removed by a newer template follows the deletion. A customized seed survives as retired project-owned content; local content never enters the template plan. |
| Sync-state trust | forged-state, legacy migration, selective-module, and remote-authority migration self-tests | Schema 4 binds each file and module to released commit/revision provenance. Path aliases, injected hashes, unsafe state, and silent repository-identity changes fail closed. Explicit adoption preserves reviewed files; ordinary convergence updates shared content, three-way merges seed evolution with project customization, and never synchronizes local bytes. |
| Autonomous convergence | template-auto-update and scheduler self-tests | Exact annotated releases install under versioned detached paths; major upgrades require explicit authority; every runtime workspace repository is enrolled; complete adopted instances converge governed local paths transactionally without commit/push authority, while first-time or incomplete adoption retains its fetch-backed Git gates; current-version retries converge deferred projects; scheduler status, local application, repository settlement, and project accounting are observable. |
| Monotonic template identity | mutable-revision and downgrade self-tests | Reusing a revision with changed content and applying an older revision/version are rejected. |
| Shared/local hook separation | hooks self-test | Shared `hooks/hooks.json` propagates while `hooks.local.json` remains device-local and unchanged. |
| Concurrent registry safety | `registry-runtime-selftest.mjs` plus the sync lock self-test | Devices/workspaces own separate Git-authoritative records; two devices have no shared refresh path; one device retains multiple workspace registrations; aggregate views are computed in memory; malformed authority blocks before every write; lock contention blocks overlapping local writers; identical refresh produces no diff; retirement is explicit. |
| Read-only workspace visibility | `registry refresh` without `--apply` and `workspace git-status` | All intended workspaces/repositories, including the root and template repository, are reported; no product repository is mutated. |
| Local regression gate | syntax checks plus all local self-test suites | Every repository's required verification runs locally before commit/push. Hosted automation is not an accepted substitute, and workflow files are audit errors under the universal `automation.githubActionsPolicy: deny`. |
| Publication readiness | `git-publish-readiness-selftest.mjs` plus real `repo publish-readiness --fetch --verify-host` | Final publication is on the default branch; remote history is fetched; GitHub account/repository identity matches the registry; no unclassified branches, immediately cleanable refs, untracked paths, or likely local secrets/build output remain. A devrules freshness `reviewReasons` entry raised when the project baseline lags the released template is cleared through `checkpoint-template-sync`/`sync-template` convergence before the final commit/push. A remote completed branch may be `cleanup-after-push` only until its integrated default commit is safely remote, then it is deleted and the gate is rerun. |
| Final local cleanliness | `git status --short` | Output is empty after verification. |

Do not declare a cross-device handoff complete merely because the automated suites pass. The real authority repository must also have a published upstream commit, and the fetch-backed preflight and handoff commands must pass.

No active `.git` directory may be managed by a file-sync product.
