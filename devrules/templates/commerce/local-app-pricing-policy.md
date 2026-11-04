---
title: Pure-Local App Lifetime-First Pricing Policy
description: Reusable decision and operating policy for low-marginal-cost local apps using monthly and yearly anchors to promote a one-time lifetime purchase.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - pure-local Apple applications
  - pure-local desktop applications sold on the Web
use_when:
  - The complete paid value runs on-device and recurring delivery cost is negligible.
do_not_use_when:
  - Paid value depends on cloud compute, hosted sync, licensed content, human service, or another material recurring cost.
outputs:
  - product-cost classification
  - lifetime-first catalog decision
  - regional pricing decision
  - launch-offer disclosure contract
  - KPI and review cadence
related_workflows:
  - devrules/workflows/apple-app-store-launch.md
  - devrules/workflows/web-payment-integration.md
last_reviewed: 2026-08-05
---

# Pure-Local App Lifetime-First Pricing Policy

## Goal

Maximize the number of activated paying users and their sustained product use
when serving an additional customer has negligible cost. Treat lifetime as the
preferred product, yearly as a genuine price anchor, and monthly as a low-risk
entry option.

## Required Decisions

Copy `pricing-policy.template.json` into the project and resolve:

- evidence that the paid value is pure-local;
- current direct competitors, substitutes, their prices, and relevant feature
  differences;
- the product's actual core functions, differentiation, substitute density,
  audience price sensitivity, and negligible recurring-cost evidence;
- a concrete price recommendation, its movement from the reference preset, why
  it should not be lower, why it should not be higher, and why it maximizes paid
  reach;
- exact Apple and Web product identifiers;
- China reference profile: `reach-98`, `value-128`, or a researched custom price;
- absolute three-month launch-offer start and end dates;
- paywall disclosure text and active-subscription handling;
- core activation and D90 value events;
- provider readback owner and review cadence.
- explicit user approval of the concrete numeric proposal.

The approval record must snapshot the exact USD and CNY monthly, yearly,
lifetime, and launch-lifetime amounts. Any later numeric change invalidates the
approval and requires a new proposal and user review.

Choose `reach-98` for broad consumer utilities with easy substitutes. Choose
`value-128` when the local workflow has stronger repeat value, differentiation,
or professional utility. Do not choose from exchange rate alone.

## Regional Policy

Use USD 2.99 monthly, USD 29.99 yearly, and USD 49.99 lifetime only as the
high-frequency starting reference. Use CNY 8.8 monthly, CNY 68 yearly, and CNY
98 or CNY 128 lifetime only as mainland-China reference profiles. These numbers
are not mandatory, minimums, maximums, or “industry standard.”

Every product must produce a new recommendation after reviewing its actual
function set, polish, substitutes, competitor prices, audience sensitivity, and
acquisition context. Move the proposal down when competition and price
sensitivity make additional paid reach more valuable. Move it up only when
product-specific evidence supports the change and the recommendation explains
why the conversion loss risk remains acceptable. The user owns the final
numeric decision; no provider configuration may begin while approval is pending.

After approval, snap the chosen proposal to actually available provider price
points and retain readback evidence.

For other storefronts, start with provider equalization/localization. Manually
override only a short list of important markets when a cohort has enough
qualified traffic and the change can be attributed. Review volatile-currency
markets more frequently; never maintain an unowned static country table.

Use these provisional review bands relative to the provider-equalized local
price, not to raw foreign exchange:

| Band | Review range | Example markets for initial review |
| --- | ---: | --- |
| A | 90-110% | United States, Canada, Western/Northern Europe, United Kingdom, Switzerland, Australia, New Zealand, Japan, Singapore |
| B | 70-90% | Korea, Hong Kong, Taiwan, Central/Eastern Europe, Gulf markets |
| C | 50-70% | Brazil, Mexico, South Africa, Malaysia, Thailand, Turkey |
| D | 30-50% | India, Indonesia, Philippines, Vietnam; mainland China uses its explicit CNY profile instead |

The country examples are review queues, not perpetual price truth. Preserve the
monthly/yearly/lifetime relationship inside a market, and decide manual changes
from qualified conversion, activated buyers, D90 use, refunds, proceeds, and
current local conditions.

## Paywall Presentation

Make lifetime the most visually prominent and initially selected card. Label it
with truthful language such as “一次付费，永久解锁本地功能” and place the
absolute “上市优惠截止 YYYY-MM-DD” next to the promotional amount. Keep yearly
adjacent as the genuine comparison anchor and monthly available as the lowest-
commitment path. A purchase still requires an explicit customer action.

Show the yearly total amount and renewal cadence even when also showing a
monthly equivalent. Do not use a crossed-out price that was never charged, a
viewer-relative countdown, a hidden default renewal, fake scarcity, or a yearly
option made deliberately unusable. The goal is a clear value comparison, not a
dark pattern.

## Launch Offer

The offer is a single global campaign lasting no more than three calendar
months. The lifetime offer may equal the yearly price. The paywall must show:

- `上市优惠截止 YYYY-MM-DD` or an equally explicit localized date;
- one-time lifetime charge and permanent local-feature unlock;
- yearly total charge and automatic renewal cadence;
- normal lifetime price and promotional lifetime price;
- restore-purchase and subscription-management paths;
- a warning that buying lifetime does not itself cancel an existing
  subscription.

After the deadline, the app must display the normal lifetime price from the
provider. Never silently renew, extend, or personalize the deadline.

## Review Cadence

- Weekly during the offer: data quality, conversion, activation, refund and
  support guardrails; no price change from a partial noisy cohort.
- At offer midpoint: diagnose funnel and copy, but preserve one attributable
  hypothesis per experiment window.
- At expiry: verify provider price transition and remove expired campaign copy.
- D30 and D90: compare activated lifetime buyers and retained core use against
  the holdout or matched baseline.
- Quarterly: reclassify recurring costs and competition; retire lifetime for
  future customers if the pure-local premise no longer holds, without revoking
  existing purchases.

## Acceptance

Run:

```bash
devrules commerce pricing audit --policy <project-relative-policy.json> --json
```

The audit must pass before provider configuration. Provider mutation, financial
approval, sandbox purchase QA, production submission, and live verification
remain separate gates.
