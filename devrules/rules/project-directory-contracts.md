---
description: Hard repository-bound directory ownership, write placement, and reusable build/test runtime contract.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: project
side_effects: none
maturity: validated
evidence_basis: scripts/project-directory-contract-selftest.mjs
review_after: 2026-12-19
escape_condition: No project placement changes are planned; declared private evidence stores and host projections retain their exact owning workflow.
escape_scope: rule-applicability
---

# Project Directory Contracts

Every project file and generated artifact has one declared owner directory. An
Agent must classify a planned path before creating, moving, copying, generating,
restoring, or extracting content.

## Hard boundaries

1. Use repository-relative paths in project placement declarations and directory
   guard inputs. Absolute paths, `..` traversal, parent-folder writes, and symlink
   escapes cannot serve as project placement exceptions. A tool's absolute path
   to the same verified repository-owned target does not change that ownership.
2. Source, tests, documentation, assets, tooling, configuration, generated
   source, build output, reports, logs, cache, and temporary content must stay
   under the active roots in `devrules/project-directory-contract.json`.
3. Root files are limited to the profile's declared root contract. A test,
   report, log, scratch file, generated file, or build output must never be
   placed at repository root merely because it is convenient.
4. Before an uncertain write, run `devrules directory guard --repo <repo>
   --path <relative-path> --intent <intent> --json`. A denial must be resolved by
   using the suggested owned root or by adding a narrow, reviewed, expiring
   project extension.
5. `devrules init --apply`, repository/workspace template sync, Project Truth
   bootstrap, and template auto-update converge the directory contract through
   the existing Project Truth apply boundary.
6. Apply is non-destructive. It may create or update managed contract surfaces
   and runtime ignore state, but never moves, renames, rewrites imports for, or
   deletes business files. Existing placement debt becomes a migration plan.

This contract governs project content, not every filesystem operation on a
device. Existing owners may declare exact private evidence stores, temporary
test runtimes, canonical source clones, or host projections outside the project.
Resolve those targets through their owning workflow and current authorization;
this distinction grants no new write, upload, cleanup, credential, or publication
authority. An arbitrary external path is never an owned-store exception.

## Workspace containers and external stores

A disk root, repository collection, or projectless Agent task directory is a
container, not the default output owner for a project. Resolve the exact project
and its directory contract before creating output; neither the caller's current
directory nor an inherited temporary-directory setting establishes ownership.
Build/test commands must bind their output paths to the selected owner.

Project source, documentation, scripts and task artifacts default to the owning
repository's existing roots. Being repository-local does not require committing
generated output to Git. Reuse the declared build/report/cache/temp roots and
their ignore policy instead of creating sibling project-name suffix folders.

An existing data/runtime owner may require storage outside Git or outside the
repository itself. Preserve that distinction: an ignore rule does not satisfy
a repository-external runtime contract. Prefer one already-declared workspace
data area grouped by stable project identity over scattered sibling stores.
Keep exact physical paths in device-local configuration; do not standardize a
particular disk, directory name or user home in shared templates.

Each external store needs a discoverable owner and index describing purpose,
location binding, lifecycle, consumers, recoverability and cleanup conditions.
Shared reference libraries and cross-project services need explicit shared
ownership; do not force them into an arbitrary product or silently make a
mixed legacy folder a new repository. The index grants no execution authority.

## Project variation

Project-owned additions live in
`devrules/project-directory-contract.extend.json`. An exception requires a
narrow path, intent when applicable, reason, owner, and ISO expiry date. It may
not disable repository boundaries or make the whole root writable.

## Reuse and cleanup

A prior test/build result may be reused only when the exact successful
fingerprint still matches relevant source, tests, lockfiles, configuration,
toolchain, selection, and declared environment inputs, and all declared outputs
still exist. Runtime output belongs under `devrules/runtime/`. Cleanup is
candidate-only and dry-run; age or a directory name alone never authorizes
deletion.

When the user separately authorizes cleanup, classify exact candidates before
deleting them: disposable generated output, reusable cache, retained evidence,
release material, persistent data, or unresolved content. A broad name such as
`temp`, `results`, `builds`, `backup` or `quarantine` is not that classification.
One directory may contain several lifecycles; inspect its contents separately.

Deletion requires an in-scope owner, a reproducibility or supersession basis,
fresh checks for active writers and required consumers, and an exact manifest
with the reason and observed identity. A failed test remains evidence when it
supports diagnosis or acceptance. Preserve unique source, research, captured
media, signed outputs, debug symbols, release receipts and recovery snapshots
unless their own retention requirement has been resolved. An unreferenced file
alone is not proven disposable. Leave uncertain candidates intact and report
their retained disposition without blocking independent authorized cleanup.

Migration and deletion are separate operations. Preserve unrelated dirty work,
verify content and required metadata after relocation, update current location
bindings, and keep an old-to-new mapping for immutable historical evidence.
Do not silently rewrite signed/content-addressed history or substitute symlinks
for a runtime identity contract. Close the migration only after the affected
consumer checks pass or an existing limitation is explicitly reconciled.

## Learning boundary

Real projects may record candidate observations. Observations never mutate the
canonical catalog. Promotion requires independent repository evidence, stack
coverage, counterexamples, migration and rollback analysis, review, and a new
versioned catalog release.
