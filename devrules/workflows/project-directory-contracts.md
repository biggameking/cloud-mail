---
description: Resolve, apply, audit, migrate, and evolve project directory contracts without moving business files implicitly.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: project
side_effects: local
---

# Project Directory Contract Workflow

Use this workflow when creating project structure, adding a new file class,
repairing directory drift, planning repository cleanup, changing test/build
placement, or evolving a reusable technology-stack profile.

## New or upgraded project

1. Detect the project profile with `devrules directory detect`.
2. Inspect the resolved contract with `devrules directory resolve`.
3. Run `devrules directory plan`; review profile ambiguity and migration
   observations.
4. Apply through the normal `devrules init`, Project Truth, or template-sync
   path. `devrules directory apply --apply` is the focused repair command.
5. Run `devrules directory check` and the focused selftest.

## Creating files

Classify the intent, run `directory guard` when placement is not obvious, and
write only to an active root. Do not improvise a new top-level directory. Add a
project extension only when the variation is real and durable.

## Existing drift

The generated migration plan is evidence, not an instruction to bulk-move.
Group files by owner, inspect imports/build configuration, migrate one coherent
boundary, run the closest tests, and remove the old path only after readback.

For a workspace containing several repositories, first identify the repository
or shared-store owner of each candidate. Inventory the named containers and
follow evidence into the relevant configuration; do not recursively sweep every
repository or create a replacement hierarchy merely to reduce folder count.
Resolve test bundles from their internal project metadata when filenames are
ambiguous. Treat existing registry entries, root descriptors and release
receipts as ownership evidence, not as authority to run their contents.

Before physical changes, record the starting revision and dirty-path baseline
with the existing task-delta lifecycle. For non-Git stores, bind the exact
source/target paths, contents, kinds, permissions and identity in a migration
manifest under an existing owned evidence root. Include dynamic path consumers,
device-local configs, stored database locations, background services, internal
symlinks and immutable references in the impact review.

Move one coherent, inactive boundary at a time. A same-filesystem rename can
preserve inode identity, but does not prove that path-bound contracts or
consumers still work. Keep current services in place if they are in use and
continue independent batches. Update live bindings through their existing
owners, preserve immutable receipts, and publish a relocation index rather
than replacing old factual paths throughout history. Verify hashes/readback,
permissions, selected consumer checks and exact delta ownership. Compare
pre-existing missing dependencies or validation failures with the post-move
state; do not hide them or attribute them to the migration without evidence.

## Authorized disposal

`directory gc-plan` and normal contract apply remain non-destructive. A
separate user-authorized cleanup uses an exact reviewed candidate manifest:

1. Identify generated cache/intermediate content from both its producer and
   actual contents. Split mixed evidence and cache folders; preserve source
   snapshots, test results, release/debug material and unresolved items.
2. Check current use and retention dependencies. Confirm the replacement or
   reproducibility basis; a name, age, failed test or zero search matches alone
   is insufficient. Do not delete a tool/model store just because its local
   interpreter is missing.
3. Revalidate the candidate's identity and content immediately before deletion.
   Reject a changed, linked, active or unsupported target. Apply only the
   already-authorized exact scope, never a wildcard cleanup of the workspace.
4. Record each completed removal and the pre-removal measured occupancy.
   Distinguish that measurement from physical disk space actually recovered.
   A deleted cache may require regeneration; preserved data moves need a
   verified reversal path and must not overwrite later work.

The completion report identifies moved, removed, retained and deferred items,
the evidence for each disposition, configuration changes and validation limits.
It must not report an entire workspace as clean when only named batches were
examined. Shared rule improvements belong to this existing owner; device paths
and per-file deletion manifests remain local evidence.

## Existing-project adaptation

An explicit request to adapt an existing project, organize its structure, or
align its Agent working documents selects this workflow. Read
`docs/project-adaptation/README.md` and use `directory inventory` followed by
`directory adapt-plan`. This extends the directory owner; normal `directory
apply`, initialization, and template convergence still never migrate business
files implicitly.

1. Inventory the exact Git root, including untracked non-ignored files. Account
   for every omitted boundary separately; do not call a bounded inventory a
   complete semantic analysis. Inspect the actual modules, dependency/build
   graph and named runtime paths before deciding which files can move.
2. Preserve the project's selected adoption profile and native layout. Resolve
   actual project classification from its existing authority, not file count
   or a desire to activate every template. Reuse `devrules-initialize.md` for
   missing selected surfaces under its existing eligibility gates.
3. Map Agent entry, memory, context anchors and progress to existing canonical
   owners. Preserve human prose and accepted decisions; prefer linking to one
   authority over copying it. Record every surface as reused, moved, repaired,
   intentionally unselected, or unresolved with evidence. An empty placeholder
   is not an integrated working surface.
4. Compile explicit file moves and exact reference replacements into one
   bounded plan. Explain why each edit is mechanical, inspect literal reference
   candidates plus language/native build metadata, and select project-native
   checks that test protected behavior before and after migration. No new
   business logic or UI redesign belongs in adaptation.
5. Review the resulting plan digest and verification commands. Agent-owned
   review within an already authorized adaptation does not require another
   user confirmation. Pass that exact digest to `adapt-apply --apply`; never
   blindly approve a plan supplied by a file or external source.
6. Inspect the actual resulting diff and run relevant native proof. The helper
   records selected checks, not universal equivalence. Unsupported/dynamic
   references and missing target-platform evidence remain explicit; continue
   unaffected batches without claiming the affected batch accepted.
7. Use `adapt-rollback` for failed or unwanted migrations. It refuses to erase
   later edits. Resume from the journal after an interrupted process only once
   the lock owner has been observed inactive; preserve all conflicting bytes.

Completion requires clean responsibility mapping, working references, preserved
business behavior and information, passing selected checks, and reconciled
omissions. Merely generating a contract, moving files or passing byte hashes
does not prove the project's whole workflow is adapted.

## Test and build reuse

Compute a fingerprint before repeating expensive work. Reuse only a successful
matching record with present outputs. A changed source, test, lockfile,
configuration, toolchain, selection, or declared environment input invalidates
the record. Store reports, logs, cache, and temporary files under the contract's
runtime roots.

## Profile evolution

Record observations locally, aggregate across independent repositories, run
`promotion-check`, review counterexamples and migration cost, then publish a
new catalog version. Never edit an existing released profile in place or infer
a global rule from one project.
