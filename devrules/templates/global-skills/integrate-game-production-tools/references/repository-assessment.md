---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Repository assessment contract

Assess a fixed commit without importing or executing repository code. A record in `assets/assessments/` is an audit trail, not a selectable catalog entry.

## Source-kind split

Classify the input before scoring:

| Source kind | Required identity | Normal outcome |
| --- | --- | --- |
| Executable repository | Canonical URL, fixed commit/tree, license and implementation entry points | Capability assessment; eligible methods may become packs/adapters. |
| Local executable source snapshot | Opaque locator, complete tree digest, implementation and license evidence | Quarantine and assess without inventing Git provenance; pin a real immutable source identity before execution. |
| Research/method library | Opaque locator, exact file ledger, claims/sources and rights notes | Absorb bounded mechanisms into existing owners; normally no runtime pack or project lock. |
| Prompt or proposed Skill patch | File ledger plus instruction-authority comparison | Reference or independently reconcile; never install wholesale by implication. |
| Asset/content bundle | Asset IDs, hashes, provenance, allowed use and source-derived graph | Route to asset/3D contracts; it is not a tool merely because files are reusable. |

For a source intended to be deleted after intake, the receipt must cover every
file, compute a deterministic tree digest, map every material capability to an
owner or exclusion, name every derived artifact, prove no runtime dependency
on the source directory, and validate both with and without the directory.

## Required evidence

- Canonical repository URL, owner/name, audited commit, review date, and repository role.
- License text and status, including commercial, platform, redistribution, notice, attribution, pass-through, and trademark obligations.
- Actual implementation evidence (source entry points, tests, or a reproducible interface). A README-only or claimed-but-missing implementation is junk.
- Inputs, outputs, files written, network domains, credentials, paid providers, serialization formats, and path behavior.
- Maintenance/release evidence and whether the current interface or license drifted from the reviewed commit.

## Capability actions

`absorb_method` means reimplement a bounded method while preserving provenance. `direct` means a stable interface is called through an allow-listed adapter. `adapt` means an adapter isolates unsafe or unstable IO. `conditional_target` requires a matching project profile. `reference_only` cannot execute. `reject` is not promotable.

Hard gates are evaluated before scores. Any failed or unknown required gate makes the capability ineligible, even with perfect scores. Promotion must preserve the rejected assessment and its reason.

Do not encode a local research package as a fake repository assessment or add
it to the selectable catalog just to show that intake occurred. A provenance
ledger and existing-owner changes are the correct durable artifacts when no
executable capability was adopted.

Use `python scripts/evaluate_assessment.py --input <assessment.json>` for deterministic evaluation. Use `python scripts/promote_assessment.py --input <assessment.json>` to preview promotion; pass `--apply` only after review.
