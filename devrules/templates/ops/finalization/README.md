---
title: Finalization Manifest
description: Private task manifest pattern for evidence-bound, multi-feature Git finalization and recoverable publication.
ownership: seed
governs: release
activation: explicit
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - Git repositories using devrules task finalization
  - multi-feature development conversations
  - checkpoint or release publication planning
use_when:
  - A completed task must be reconciled into feature-scoped commits and an optional release.
do_not_use_when:
  - The task still has unresolved acceptance failures or ambiguous delta ownership.
outputs:
  - finalization manifest
  - evidence-bound feature ledger
  - commit and release plan
related_workflows:
  - devrules/workflows/devrules-finalization.md
last_reviewed: 2026-08-24
---

# Finalization Manifest

Use the manifest only after `devrules finalize inspect --repo <repo> --json`
returns the exact current workspace fingerprint and hunk inventory.

1. Copy `finalization-manifest.template.json` to a private temporary location,
   not a tracked product path.
2. Replace every example value with active-task evidence.
3. Give each independently valuable, verifiable, reversible outcome one
   feature ID. A later correction to the same outcome keeps that ID.
4. Bind every passing evidence item to the inspect fingerprint.
5. Own every changed path or disjoint text hunk exactly once; explicitly
   exclude unrelated units.
6. For devrules parallel work, request `release.mode=auto`. The plan resolves
   to `checkpoint` while exclusions remain and stays `auto` only for the final
   converging task; inspect `release.requestedMode`, `release.mode`,
   `release.decision`, and the accumulated recommendation.
7. Run plan and audit. Apply only their exact current plan digest.

The JSON Schema checks shape. The CLI additionally checks Git identity,
dependency cycles, evidence freshness, delta ownership, repository relation,
SemVer floor across accumulated commits, parallel checkpoint selection, staged
state, transaction integrity, and remote readback.
