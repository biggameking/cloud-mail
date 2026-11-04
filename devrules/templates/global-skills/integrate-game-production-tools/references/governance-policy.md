---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Governance and routing policy

The formal catalog is a small curated allow-list. It is not an archive. Reviewed and rejected repository/component records stay in `assets/assessments/` and are never selectable.

Statuses:

- `approved`: eligible for the default route when the capability action is executable or an approved method.
- `pilot`/`restricted`: excluded by default; a pilot additionally requires non-empty project conditions and every `required_approvals` token explicitly supplied to selection/binding.
- `needs_review`: upstream commit, license, interface, dependency, or evidence drift; always excluded.
- `rejected`, `unavailable`, `deprecated`: retained for audit context and always excluded.

Method entries have a second, explicit Capability Pack lifecycle:
`draft`, `validated`, `pilot`, `trusted`, `needs_review`, or `retired`.
`trusted` maps to catalog `approved`; `pilot` maps to catalog `pilot`; every
other pack state is non-routeable. Pack status, catalog routing, project
binding, and game work progress remain separate records even when one
transition causes another record to require review.

Executable entries (`direct` or `adapt`) must name an adapter in the static allow-list. Catalog JSON cannot contain shell strings, arbitrary module paths, or credentials. Network, provider, credentials, and spend approvals are explicit per run. A run can produce candidate evidence but cannot mark a work package or stage accepted.

Path writes must remain below a canonical, non-symlink staging root. Reject root targets, absolute/traversal components, symlink escapes, and paths outside the root. Every mutation previews first and requires `--apply`. Upstream drift changes the capability to `needs_review` until a new assessment and promotion.

A method is not absorbed by adding prose to the catalog. It requires a
materialized, content-addressed Capability Pack with source and transformation
traceability. Any change to its method, template, schema, validator, fixture,
lifecycle ledger, assumptions, approvals, or downstream-use contract changes
the digest. Existing project locks then fail closed until reviewed and rebound.

Initial curation is deliberately narrow:

- Godogen: proof loop, runtime publisher (allow-listed adapter), and asset-generation method.
- OpenGame: dual-knowledge GDD method and bounded game tools (pilot adapter).
- InfiPlot: state/fallback/parallel-story methods only, non-executable.

U3-SDK, AlayaWorld, OpenGame Bench, Debug Repair, and third-party IP samples remain reviewed/rejected records with explicit reasons and prerequisites.
