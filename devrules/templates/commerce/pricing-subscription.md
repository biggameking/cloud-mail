---
title: Pricing And Subscription
description: Pattern for product packaging, local-app lifetime pricing, subscription lifecycle, provider abstraction, experiments, and customer-facing billing surfaces.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - pure-local paid applications
  - SaaS plans
  - AI subscription products
  - usage-limited products
  - desktop apps with cloud billing
use_when:
  - A product needs one-time purchase, paid tiers, trials, upgrades, downgrades, cancellation, or billing portal integration.
outputs:
  - product-archetype decision
  - pricing package model
  - subscription state map
  - provider integration boundary
  - pricing experiment and KPI plan
  - customer billing UI checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/release.md
  - devrules/workflows/web-payment-integration.md
last_reviewed: 2026-08-05
---

# Pricing And Subscription

Pricing is product packaging plus an entitlement contract and a measurable
hypothesis. Never copy one catalog across products whose future delivery costs
are materially different.

## Classify The Product First

| Archetype | Default packaging | Lifetime boundary |
| --- | --- | --- |
| Pure-local utility with negligible recurring cost | monthly, yearly, and one-time lifetime; or one-time lifetime only | lifetime may unlock the complete local feature set |
| Local app with optional cloud add-on | one-time local core plus recurring or metered cloud add-on | never promise unbounded future cloud service in the lifetime product |
| Cloud, AI, content, sync, or material support cost | monthly/yearly, credits, or usage pricing | omit lifetime or reserve it for a clearly bounded local core |
| Professional, team, or high-ROI product | tier, seat, or usage pricing | decide from value and service liability, not the low-cost local-app preset |

Use `local-app-pricing-policy.md` only when the first row is evidenced. A low
development cost is not enough; ongoing storage, inference, content, human
support, licensing, and compliance liabilities must also be negligible.

## Pure-Local Lifetime-First Preset

For a competitive pure-local app, penetration pricing can maximize paid reach
when marginal delivery cost is near zero. Monthly, yearly, and lifetime options
create self-selection by commitment horizon. The monthly price establishes the
low-commitment reference, the yearly price is a real usable alternative and
anchor, and the lifetime price is the primary conversion target.

The shared starting reference is:

| Market | Monthly | Yearly | Lifetime | First-three-month lifetime offer |
| --- | ---: | ---: | ---: | ---: |
| USD base / Europe-America starting point | USD 2.99 | USD 29.99 | USD 49.99 | USD 29.99 |
| Mainland China reach profile | CNY 8.8 | CNY 68 | CNY 98 | CNY 68 |
| Mainland China value profile | CNY 8.8 | CNY 68 | CNY 128 | CNY 68 |

These are launch priors, never mandatory prices or universal industry
standards. Before every concrete product, research current competitors and
substitutes, compare actual functions and differentiation, assess audience price
sensitivity, and present a numeric recommendation with reasons to the user. The
user must approve the exact values before provider configuration. A proposal may
move down or up; for a pure-local product, prefer greater activated paid reach
and require product-specific evidence before accepting a higher price.

At configuration time, select the nearest current provider price point, record
customer price and proceeds, and read them back. Other territories
start from Apple equalization or the provider's supported localized-price
mechanism, then receive manual overrides only from observed conversion,
retention, refunds, proceeds, and local purchasing context.

The three-month offer intentionally makes lifetime equal to yearly to create a
strong launch commitment incentive. It is acceptable only when:

- the app is truly pure-local;
- the yearly product is genuine, usable, and not a fabricated decoy;
- the paywall displays the exact offer end date, not only “limited time”;
- lifetime is described as a one-time purchase or permanent unlock, never as
  an auto-renewing “lifetime subscription”;
- the normal lifetime price, promotional price, billing cadence, renewal, and
  cancellation terms are all visible before purchase;
- an active subscription is not silently cancelled by a later lifetime
  purchase, so the UI instructs the customer how to avoid another renewal.

Do not extend or restart the launch deadline for each viewer. A countdown must
derive from the same recorded absolute end time and must never become evergreen.

## Economic Rationale And Limits

- **Penetration pricing:** lower friction can expand paid distribution in a
  market where app creation and imitation are cheaper.
- **Second-degree price discrimination:** monthly, yearly, and lifetime let
  customers reveal uncertainty and expected use duration.
- **Anchoring and reference dependence:** monthly and yearly make the lifetime
  tradeoff legible. The anchor must remain truthful and purchasable.
- **Commitment and ownership effects:** a one-time purchase can increase the
  customer's intention to keep using the product, but retention must be measured
  from core actions rather than assumed from payment status.
- **Liquidity and option value:** monthly remains important for customers who
  prefer low commitment even when its long-run price is higher.
- **Adverse selection:** lifetime disproportionately attracts long-tenure and
  high-usage customers. Reopen the policy if recurring cost emerges.

## KPI And Experiment Contract

Use `pricing-experiment.template.json`. Segment by storefront, acquisition
source, offer, plan, and product version.

Primary outcomes:

1. `activated_lifetime_buyers_per_1000_qualified_paywall_views`: customers who
   buy lifetime and complete the defined core action within 7 days, divided by
   qualified paywall views, multiplied by 1,000.
2. `d90_core_value_retention_lifetime`: lifetime buyers with the defined core
   value action during days 61-90, divided by eligible lifetime buyers.
3. `d90_net_proceeds_per_activated_user`: proceeds after provider fee, tax,
   refunds, and measurable variable cost, divided by activated users.

Drivers include paywall-to-purchase conversion, lifetime share of purchases,
time to first core action, and D30 repeat use. Guardrails include refunds,
chargebacks, negative review themes, support contacts, crashes, and any new
recurring cost. A lifetime entitlement is not itself retention.

Run one attributable pricing or presentation hypothesis per window. Prefer a
stable holdout, offer-code cohort, or staggered matched territory rollout.
Choose sample size and minimum detectable effect from actual baseline volume;
do not encode a universal sample threshold.

## Subscription State Map

Common states are: no entitlement, trialing, active, past due, paused,
cancelled-until-period-end, expired, incomplete checkout, lifetime, and
manually granted. Map provider-specific states to these stable product states.

Lifetime wins feature access but does not automatically cancel an existing
Apple or Web subscription. Model billing state and entitlement state
separately, and show the next renewal/cancellation action when both exist.

## Provider Boundary

A payment adapter creates checkout or purchase requests, verifies provider
evidence, maps product or price identifiers, reconciles state, and exposes
localized display prices. Provider code must not independently decide feature
access. One stable entitlement maps Apple, Stripe, and any later provider
objects without pretending their policies are identical.

## Customer Billing Surface

Show the current entitlement, exact amount and currency, one-time versus
recurring cadence, renewal or expiry, offer eligibility and absolute deadline,
included local features, restore/manage/cancel paths, refund/support links, and
the active-subscription-plus-lifetime warning. Never hard-code a converted
display price when StoreKit or Checkout supplies the authoritative localized
price.

## Review Checklist

- Product archetype and future cost boundary are recorded.
- Every plan is a real product with accurate cadence and entitlement.
- The lifetime launch offer lasts at most three calendar months and displays an
  absolute end date.
- Regional prices and proceeds were read back from the provider.
- Billing and entitlement states are separate and locally queryable.
- Provider callbacks are authenticated, idempotent, and reconcilable where used.
- Tests cover purchase, restore, cancellation, refund/revoke, offer expiry, and
  lifetime purchase during an active subscription.
- Experiment success includes activation and retained product use, not only
  purchase conversion.
