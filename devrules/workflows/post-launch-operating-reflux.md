---
description: Close the lifecycle's back-end gap — collect post-launch operational evidence and reflux it into product decisions instead of leaving operations knowledge scattered per provider.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: external
---

# Post-Launch Operating Reflux

## Start

Triggered when a product is in `launched` or `operating` (lifecycle state),
or on an explicit request to review how a shipped product is doing. Inputs:
the product's launch evidence, its operating surfaces (store listings,
analytics, crash reporting, payments, support channels), and the PRD's
success criteria. If the product is not launched, route to the
product-development-lifecycle instead.

## Collect

1. Enumerate the operating surfaces actually configured for this product
   (provider-agnostic: app store connect, web analytics, error reporting,
   payment dashboards, review feeds). Absent surfaces are recorded as gaps,
   not skipped silently.
2. Pull the smallest sufficient evidence per surface for the review window:
   install/download trends, active use, crash-free rate, revenue, ratings
   and review themes, support ticket themes. Record provider, observation
   time, and data limitations for each — the same evidence discipline as
   research acquisition; screenshots are observations, not proofs.
3. Never expand collection scope beyond the review question (no ad-hoc
   funnel archaeology when the window asked for crash health).

## Assess Against the PRD

1. Map each collected signal to the PRD's success criteria: on-track,
   off-track, or no-data. Criteria with no instrumentation are recorded as
   measurement gaps with the instrumentation they need.
2. Identify the top recurring themes: defects (crash clusters, review
   complaints), friction (support themes, drop-off signals), and demand
   (feature requests with volume).
3. Guard against overreaction: a single bad review is an anecdote; require
   recurrence or volume before a theme becomes a finding.

## Reflux

1. Produce the operating reflux packet: findings mapped to PRD criteria,
   each labeled fix / investigate / ignore with rationale and the evidence
   behind it.
2. Route findings to their owners:
   - Defect fixes and copy/listing changes → the product's normal change
     workflow (code-change / release lanes) as prioritized candidates.
   - Direction-level changes (pricing, scope, kill) → the human as a
     decision, presented as options with evidence, never auto-applied.
   - Measurement gaps → the instrumentation backlog, feeding the
     automation-metrics contracts.
3. Record the reflux packet in the product's governed evidence ledger. If
   a validated lifecycle state file is present, link it through that
   project's approved observation path when available.
4. Growth experiments (SEO, ASO, referral changes) are separate changes
   under this workflow's assessment discipline: hypothesis, primary metric,
   minimum sample, and a readback before any keep/kill call.

## Contract

- Inputs: launched product, operating surfaces, PRD success criteria.
- Outputs: operating reflux packet (findings + routing), updated
  measurement-gap list, and a governed evidence reference.
- Human gates: direction-level decisions (pricing/scope/kill). Agent
  autonomy: collection, mapping, defect-candidate routing.
- Failure mode: vanity-metric reporting (numbers without PRD mapping) —
  prevented by requiring every signal to map to a criterion or be declared
  a measurement gap.
