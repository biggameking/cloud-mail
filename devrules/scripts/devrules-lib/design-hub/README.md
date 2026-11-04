---
description: Bounded implementation routes for Design Hub review contracts and their evidence consumers.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Design Hub review implementation

Enter through [index.mjs](index.mjs) or the exact CLI owner. For Phase 4 review,
use this map instead of loading every Design Hub family. Capability and write
authority remain in [the module](../../../modules/design-critique-pairwise/module.json)
and [the workflow](../../../workflows/design-critique-pairwise.md).

| Question | Owner | Closest proof |
| --- | --- | --- |
| Public kinds, exports and validation dispatch | [critique-contract.mjs](critique-contract.mjs) | `scripts/design-hub-critique-contract-selftest.mjs` |
| Shared scalar checks, enums and error identity | [critique-contract-primitives.mjs](critique-contract-primitives.mjs) | Same contract selftest |
| Evidence records, context lock and verification shapes | [critique-contract-evidence.mjs](critique-contract-evidence.mjs), [review-evidence.mjs](review-evidence.mjs) | `scripts/design-hub-review-evidence-selftest.mjs` |
| Role registry, requests and evidence-bearing observations | [critique-contract-observation.mjs](critique-contract-observation.mjs), [critique.mjs](critique.mjs) | `scripts/design-hub-critique-selftest.mjs` |
| Critique summaries, eligibility, repair and workspace shapes | [critique-contract-bundle.mjs](critique-contract-bundle.mjs) | Contract and critique selftests |
| Pairwise shapes, derived role coverage, vetoes and decisions | [critique-contract-pairwise.mjs](critique-contract-pairwise.mjs), [pairwise.mjs](pairwise.mjs) | `scripts/design-hub-pairwise-selftest.mjs` |
| Private review workspace lifecycle | [review-workspace.mjs](review-workspace.mjs) | `scripts/design-hub-review-workspace-selftest.mjs` verifies cleanup identity and content; `scripts/design-hub-review-filesystem-selftest.mjs` covers lock/write failure ownership. |
| Private repository snapshots and guarded content reads | [private-pilot-snapshot.mjs](private-pilot-snapshot.mjs), [private-pilot-files.mjs](private-pilot-files.mjs) | `scripts/design-hub-private-snapshot-boundary-selftest.mjs` rejects file and ancestor replacement before content reads. Synthetic fixtures only; path checks are not atomic filesystem snapshots. |
| Declared runtime files load outside the full checkout | [module selftest](../../design-hub-critique-module-selftest.mjs) | `node scripts/design-hub-critique-module-selftest.mjs` |

Contract families depend on primitives; the bundle reuses observation validation
and pairwise shapes reuse eligibility validation. Internal families never import
the public dispatcher. New implementation files must enter the module's
`review-runtime` file set or deployed imports can fail despite local success.

Shape checks alone do not prove artifact bytes or cross-record identity.
`critique.mjs` binds candidate, evidence, verification, registry and observation
inputs. `pairwise.mjs` independently checks summarized role coverage and vetoes
before trusting eligibility, then binds the board and request. A pass/partial
verdict needs an observed finding; honest `not-observed` remains a distinct
degraded result. These local checks do not establish real visual quality or
authorize preference persistence, production UI changes, or publication.

Project compilation enters through `adapter-contract.mjs`. Its primitive checks
and error identity live in `adapter-contract-primitives.mjs`; adapter catalog
policy lives in `adapter-contract-registry.mjs`, and project snapshot/plan/receipt
validation lives in `adapter-contract-project.mjs`. The implementation files are
declared by `modules/design-project-compilation/module.json`. Run
`scripts/design-hub-adapter-contract-selftest.mjs` for calendar and truncation
consistency, and `scripts/design-hub-adapter-module-selftest.mjs` for isolated
imports from the declared resource set.

Preference records remain in `preference-contract.mjs`, with one shared protocol
for observation, promotion, resolution and store events. Its contract selftest
checks mixed timestamp precision by actual instants. The per-file retain/reopen
decision is cold evidence in `docs/repository-audit/warning-index.json`; it grants
no preference persistence or project write authority.

Preference matching and precedence stay in `preference-resolution.mjs`; promotion
policy lives in `preference-promotion.mjs`, with decision grouping and scope
validation in `preference-evidence.mjs`. Every supporting attribution retains its
scope, neutral equivalence grants no preference authority, and successor records
follow parsed nondecreasing time. The original two public entrypoints remain
available from `preference-resolution.mjs`.

Preference event operations enter through `preference-store.mjs`. Filesystem,
lock, bounded read and rollback helpers live in `preference-store-files.mjs`;
`preference-store-state.mjs` owns state transitions, receipts and the shared
time/ID comparator. Reader results reject observed lock or directory changes.
The isolated store boundary selftest supplies no real preference-write authority.

Knowledge retrieval enters `retrieval.mjs` for query validation, ranking and
receipts; `retrieval-catalog.mjs` owns catalog adapters and exact project-context
admission. Its runtime file belongs to `design-knowledge-retrieval`. Preference
confirmations in `preference-evidence.mjs` bind the exact decision/project/authority
snapshot; independent decisions in one project may span authority revisions.
The preference boundary test checks that valid tuples remain accepted while
wrong decision, project, authority, user and scope bindings remain rejected.

## Phase 4 review dispatch

Phase 4 review contracts retain `design-hub/critique-contract.mjs` as their
public dispatcher. The [review runtime map](scripts/devrules-lib/design-hub/README.md)
routes to evidence, observation, bundle and pairwise contract families and their
actual consumers. Critique compilation owns source binding; pairwise selection
re-derives role coverage and critical vetoes before trusting eligibility.
