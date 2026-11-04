---
description: Source provenance and bounded task-reuse metadata for repository research.
ownership: shared
---

# Repository research intake records

This directory is provenance and task-reuse metadata under the existing Provider
owner. It is not an executable Provider catalog. Default intake and subsequent
use are governed by [the shared workflow](../../../workflows/repository-sidecar-intake.md).

Create records with `scripts/external-capability-repository.mjs record`, not by
inventing digests. `<sha256-of-sourceId>.json` names are stable across URL case,
`.git`, trailing slash and repository sub-object URLs. Pending records have no
review claims. Shared files contain no device installation or credential state.

A reviewed capability card requires:

| Field group | Content |
| --- | --- |
| Discovery | neutral `capability`, `domains`, `platforms`, `useCases`, `triggers`, `excludedUseCases` |
| Fit | `requiredProjectConstraints`, `excludedProjectConstraints` |
| Reuse | `input`, `output`, `entrypoint`, `mode`, ordered `steps` |
| Proof/recovery | `verification`, `fallback`, `evidenceRefs` |

Modes are `direct-use`, `bounded-adapter`, `method-absorption`, `reference-only`.
Executable modes require explicit platforms, never `any`. Card arrays are bounded
and set-like fields are normalized; steps retain their execution order. Metadata
validation proves shape and integrity, not the truth of an upstream claim.
Source acquisition and the current task's result checks remain necessary.

`providerRefs` points to existing Provider entries. Historical seed records in
this change are derived solely from the exact pre-existing catalog revision
`ba647e2136d10ba95a7b6b6bb0d4b83ef56f1519`. Their review provenance is inherited;
no fresh upstream acquisition, healthy device, license re-audit, adapter,
installation, invocation or product benefit is claimed. Current Provider and
project/domain/device owners decide actual use. Source descriptions cannot grant
permissions even when this directory is valid and searchable.

## Bounded historical reconciliation — 2026-09-09

The three entries in the current Provider catalog form one explicitly bounded
historical source set. Existing img2threejs and vgpu cards retain their pinned
reviews. Spark now has a pending provenance-only record linked to its existing
Provider; its governed recipe and Adapter remain unaccepted. This scope is not
a sweep of every Sidecar or private conversation, and creates no runtime authority.

The creator-source intake adds five provenance records alongside that historical
set. Four remain pending and CreatorBuddy is a candidate with bounded review
evidence. A candidate is not an approved executable capability: project adoption,
domain approval and current device readiness remain separate gates. Existing
records and their review digests retain their original provenance.

GameFactory adds one pinned research-only intake linked to the paired Godot
asset-import trial. Its candidate recipe grants no installation, Provider
eligibility or permanent adapter; actual engine consumption and benefit proof
remain with that trial and the existing game owner.
