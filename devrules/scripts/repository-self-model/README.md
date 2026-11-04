---
description: Read-only audit boundary for repository structure, system dynamics, and document-role uniqueness.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Repository Self-Model Audit

## Files

- `model.mjs` — static/diff audit model and Git name-status parser.
- `audit.mjs` — read-only CLI.
- `selftest.mjs` — deterministic success and failure fixtures.
- `workrules-domain-selftest.mjs` — verifies the WorkRules façade, repository-self-model registration, project initialization/template-sync inclusion, `work-system-assets` classification, project module narrowing, and absence of a parallel WorkRules authority tree.
- `user-communication-contract-selftest.mjs` — verifies the always-on plain-language contract, its three-point completion report, and every supported Agent entry connection.

## Commands

```bash
node scripts/repository-self-model/selftest.mjs
node scripts/repository-self-model/workrules-domain-selftest.mjs
node scripts/repository-self-model/audit.mjs
node scripts/repository-self-model/audit.mjs --base <authoritative-base-ref>
node scripts/repository-self-model/audit.mjs --base <ref> --json
node scripts/repository-self-model/user-communication-contract-selftest.mjs
```

Static audit checks:

- required root documents and governed README coverage;
- `system-map.md` as the only root system map;
- Git-tracked and non-ignored root structural inventory, dynamic README/map
  coverage for new root boundaries, plus system-map
  subsystem/section coverage; ignored device/runtime artifacts are excluded;
- named documentation packages and role markers;
- removal of obsolete generic or parallel document owners;
- maintenance hooks in L0, context-fractal governance, docs, and the PR template.

Diff audit additionally requires:

- `system-map.md` for topology-bearing changes: an added, removed, renamed or
  copied functional file (tests and fixtures excluded), or an edit to a
  topology registry or always-on entry file. Editing an existing body,
  historical memory, collected suggestions, delivery records and the
  change-effectiveness ledger do not require a map edit;
- the nearest README for structural additions, deletions, renames, and copies.

The WorkRules-focused test does not authorize an office route, Workflow,
Knowledge Compiler, provider, Skill, release, or external effect. It checks only
the P1A structural and project-distribution boundary.

The tool never writes files, generates prose, or claims that a touched document
is semantically correct. It proves synchronization and role topology; review and
fresh evidence still prove content quality.
