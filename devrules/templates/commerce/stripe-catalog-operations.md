---
title: Stripe Pure-Local Catalog Operations
description: Stripe product, price, promotion, tax, checkout, and readback checklist for a pure-local lifetime-first catalog.
ownership: shared
governs: external_service
activation: conditional
enforcement: example
decision_owner: user
side_effects: external
applies_to:
  - Web and desktop checkout for pure-local paid applications
use_when:
  - An approved pure-local pricing policy is being translated into Stripe test or live mode.
outputs:
  - Stripe product and price map
  - currency and promotion configuration
  - webhook and entitlement QA evidence
  - provider readback
related_workflows:
  - devrules/workflows/web-payment-integration.md
last_reviewed: 2026-08-05
---

# Stripe Pure-Local Catalog Operations

## Catalog Topology

1. Require a current competitor/function assessment, concrete price proposal,
   volume-first rationale, and explicit user approval. The shared preset is only
   a starting reference.
2. Create one Product for the stable paid entitlement or tier.
3. Attach monthly and yearly recurring Prices plus one lifetime one-time Price.
4. Keep Apple and Stripe identifiers in provider adapters; map them to the same
   product-owned entitlement only when cross-channel access is approved.
5. Set manual currency amounts for core markets when exact psychological prices
   matter. Use Adaptive Pricing for the long tail only after verifying customer
   conversion markup and presentation.

Stripe Price amount and recurrence are normally immutable. To change them,
create a new Price, switch the product/default checkout mapping, read it back,
and archive the old Price. Migrating existing subscriptions is a separate
customer-impacting decision.

## Three-Month Offer

Use a Coupon plus Promotion Code for a targeted/capped campaign, or a dedicated
temporary one-time Price when checkout must show the exact promotional lifetime
amount. Restrict eligibility, start/end time, redemption count, and customer
segment. The application owns the authoritative absolute deadline and must not
offer an expired promotion even if a stale client retains a code.

## Checkout And Operations

- Derive Product and Price IDs from approved server configuration.
- Show amount, currency, one-time/recurring cadence, tax, renewal, cancellation,
  refund/support path, normal lifetime price, offer price, and absolute deadline.
- Configure product tax code, price tax behavior, and customer location evidence.
- Use hosted Checkout and Customer Portal where appropriate.
- Authenticate webhooks, process idempotently, and reconcile provider state.
- Test successful, failed, abandoned, refunded, disputed, duplicate, delayed,
  and out-of-order events in test mode.

## Mutation And Readback

Bind account, mode, Product, Prices, currencies, tax behavior, promotion, webhook
destination, and stable entitlement before a write. Live products/prices,
coupons, promotion codes, and webhook changes are financial external mutations.
After authorized serialized writes, read back identifiers, active state,
amounts, currencies, recurrence, tax behavior, eligibility, limits, expiry, and
webhook delivery state into the pricing receipt.

## Current Official References

- <https://docs.stripe.com/products-prices/how-products-and-prices-work>
- <https://docs.stripe.com/products-prices/manage-prices>
- <https://docs.stripe.com/payments/currencies/localize-prices>
- <https://docs.stripe.com/billing/subscriptions/coupons>
- <https://docs.stripe.com/tax/checkout>
- <https://docs.stripe.com/customer-management>
