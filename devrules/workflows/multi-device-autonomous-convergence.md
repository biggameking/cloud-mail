---
description: Autonomous one-shot convergence of the shared mutable devrules source across devices while an out-of-band file synchronizer may also rewrite working-tree bytes.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: external
---

# Multi-Device Autonomous Convergence

Use this workflow whenever the shared mutable devrules source is dirty,
diverged, ahead/behind, or carrying bytes copied by an external synchronization
layer, and the goal is to preserve every device contribution in Git and let the
release→apply cycle propagate it. The external synchronizer is an untrusted
concurrent writer, never an ancestry or conflict-resolution authority.

## Principles

- The configured Git upstream is the authoritative committed baseline. Other
  devices' uncommitted content may arrive as working-tree bytes; classify and
  preserve it without trusting a force-push, reset, stash, or overwrite-copy.
- Never drop another device's content to "make the tree clean". Everything
  that is not proven upstream-equal or sensitive-by-design gets committed and
  pushed.
- Generated routing artifacts (`hooks/hooks.json`,
  `routing/recovery-index.json`) are never hand-merged: resolve the source
  manifests, then regenerate with
  `node scripts/routing-catalog.mjs compile --apply`.
- Before any integration, materialize both device-local and journal checkpoints
  so a bad merge is always restorable.

## Program

1. **Classify and checkpoint.**
   `devrules source status --fetch --json`. Compare dirty files against
   the fetched upstream and record the full source fingerprint. Create
   `devrules source checkpoint --apply --json` whenever the source is dirty or
   ahead. Never change `.gitignore` merely to bypass a checkpoint blocker.

2. **Resolve synchronization signals.**
   If status reports `syncConflictReplicas` or `externalSyncArtifacts`, preserve
   the checkpoint and stop integration. Review canonical/upstream hashes and
   quarantine only the exact provider artifact; manually merge any distinct
   content. Re-run status and require the expected fingerprint transition.

3. **Converge through the guarded state machine.**
   Run `devrules source reconcile --apply --json`. It may fast-forward a safe
   behind state or create a reviewed conflict-free two-parent merge for clean
   divergence. Dirty divergence and overlapping tracked bytes stay blocked.

4. **Regenerate derived artifacts.**
   Resolve source manifests first, then compile generated routing artifacts.
   Never select either generated candidate as a shortcut for semantic merge.

5. **Commit and verify.**
   Commit only task-accountable paths. Run `routing-catalog.mjs compile
   --apply`, `routing-catalog.mjs audit`, `routing-architecture-selftest.mjs`,
   `routing-coverage.mjs`, and a routing-query regression for affected rules.
   Re-read the source fingerprint before staging and before push. Then publish
   only exact task-owned commits and verify the fetched remote commit.

6. **Judge and cut a release (so enrolled projects receive the work).**
   - `devrules source publish-readiness --json` derives the next SemVer.
   - Align **all** version surfaces: `template.json`, `scripts/devrules.mjs`,
     `scripts/devrules-legacy.mjs`, and the `## Unreleased` CHANGELOG block.
   - `git push`, then create the **annotated** tag `v<version>` and push it
     (tag only after its commit is on the configured upstream).
   - `devrules template release-audit --json` must pass.

7. **Apply to enrolled projects.**
   `devrules template auto-update run --apply --reconcile-ownership --json`.
   This installs the immutable runtime and converges maintained projects in the
   manual global portfolio. Verify one project received each new shared rule
   and that its routing registry counts them.

## When Not To Automate

Stop and escalate when a conflict represents a genuine intent/loss decision
(e.g. two devices independently rewrote the same registry or account record),
when a provider credential or private-signing material would enter git, when
upstream is unreachable/diverged beyond a clean three-way merge, or when major-
version release policy is not explicitly enabled. Preserve the working tree and
report the exact boundary instead of guessing.
