---
description: Candidate-bound product acceptance against PRD scope, critical journeys, UX, data/recovery, and known product risks.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Product Acceptance

Use this workflow when the product is ready for release-scope acceptance and
before commercial submission. An authorized end-to-end launch request includes
this prerequisite after code assurance; no separate acceptance request is
needed. It answers one question the code audit cannot:
does the shipped candidate satisfy the intended product and user experience?

## Contract

- **Inputs:** Current PRD, execution plan, design authority where present,
  release exclusions, critical user journeys, candidate build, and current
  simulator/device evidence.
- **Output:** A `product-acceptance` assurance receipt bound to the exact
  candidate ID, source commit, marketing version, and build number.
- **Done:** PRD scope is reconciled; every release-critical journey passes;
  UI, interaction, localization, and accessibility are accepted; applicable
  persistence/migration/recovery behavior is accepted; every known limitation
  has an owner and explicit ship decision.
- **Not owned:** Repository-wide code quality, App Review policy, ASO research,
  TestFlight distribution, App Store Connect writes, review submission, or
  public release.

## Efficient sequence

First consume the full code-audit baseline plus any required accepted delta.
Use the resulting local product build for acceptance; missing store materials
or TestFlight upload do not block this local product check. Later exact-build
distribution validation closes only candidate/environment-specific gaps.

1. Freeze the release scope and record explicit exclusions. Do not treat every
   future roadmap item as a launch blocker.
2. Build a PRD-to-shipped-scope matrix and a short list of critical journeys.
3. Locate the last accepted product scope, source and journey evidence. Compare
   current changes and affected behavior; reuse unchanged coverage with an
   evidenced comparison, even when a later commit changed unrelated inputs.
4. Test only the missing or invalidated acceptance paths.
5. Record findings once. Fix release blockers at root cause; assign nonblocking
   polish to backlog with an owner.
6. Run `devrules assurance audit --track product-acceptance ... --apply`.

Preserve the first completed product acceptance and subsequent accepted deltas
in the existing ledger. Recheck changed screens, interactions and affected
journeys, not every screen because the commit changed. Shared navigation, data
or entitlement changes may widen the affected journeys; justify that impact
instead of applying a fixed file-count threshold. If acceptance finds a code
defect, return only that defect/impact closure to code assurance and then rerun
the affected acceptance; do not restart the complete audit/acceptance chain.

Keep original runtime/build identity and timestamps. Current revalidation must
link historical evidence, the dependency comparison and new observations;
never simply rewrite the old receipt to name the new candidate. A later
Distribution/TestFlight build still needs its required exact-build smoke and
environment-specific checks, not another full product acceptance by default.

`not_applicable` is permitted only with rationale, evidence, and a decision
reference. A passing receipt is local product acceptance, not authorization for
an Apple write.

The assurance plan uses schema version 2. Every passed item must name a
falsifiable acceptance criterion and an observed outcome. Evidence enters as a
`candidate`, binds current repository-local bytes with SHA-256, declares exact
claim IDs, scope, result, limitations, contradictions, and a method capable of
observing that claim. The audit gate—not the producer—changes valid evidence to
`verified` in the receipt.

Do not use a mutable URL, generic review document, populated evidence folder,
status word, score, or one artifact relabeled several times as product proof.
Runtime journeys need runtime or integrated evidence; UX, accessibility,
localization, migration, recovery, and risk claims retain their own appropriate
modalities. Any failed or not-observed claim-scoped evidence contradicts a pass
until the product or underlying evidence changes.
