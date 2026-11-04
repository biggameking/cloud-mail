---
title: Apple Pure-Local Pricing Operations
description: App Store Connect setup and readback checklist for the pure-local lifetime-first pricing policy.
ownership: shared
governs: external_service
activation: conditional
enforcement: example
decision_owner: user
side_effects: external
applies_to:
  - App Store subscriptions and non-consumable lifetime purchases
use_when:
  - An approved pure-local pricing policy is being translated into Apple products or offers.
outputs:
  - Apple product map
  - price and territory readback
  - offer schedule
  - purchase QA evidence
related_workflows:
  - devrules/workflows/apple-app-store-launch.md
  - devrules/workflows/apple-developer-api-automation.md
last_reviewed: 2026-08-05
---

# Apple Pure-Local Pricing Operations

Official Apple behavior and price points are time-sensitive. Revalidate the
linked documentation immediately before configuration.

## Product Topology

1. Put monthly and yearly auto-renewable products in one subscription group and
   the same service level unless the product has a real upgrade hierarchy.
2. Create lifetime as a non-consumable in-app purchase, not an auto-renewable
   subscription.
3. Map all three products to one stable local entitlement.
4. Record exact product identifier, reference name, type/duration, localization,
   tax category, Family Sharing decision, availability, and review metadata.
5. Load customer-facing localized prices dynamically from StoreKit.

## Price And Offer Setup

1. Require a current competitor/function assessment, concrete price proposal,
   volume-first rationale, and explicit user approval. The shared preset is only
   a starting reference.
2. Select the approved base territory and nearest current Apple price points.
3. Start with Apple's storefront equalization; apply only approved territory
   overrides.
4. Schedule the non-consumable lifetime promotional price for the policy's
   exact start and end dates; after the end date, the normal price must resume.
5. Use introductory, promotional, win-back, or offer-code mechanisms only for
   their eligible lifecycle segment. Do not substitute them blindly for a
   broad non-consumable launch price schedule.
6. Render the same absolute deadline in the paywall and localize the date.

## Mutation And Readback

Before any save, bind account, team, app, bundle ID, environment, product, base
territory, price point, territories, and schedule. Generate a dry-run diff.
Price and territory changes are financial external mutations and require the
workflow's explicit authority. Apply serially, then read back:

- customer price and currency per selected storefront;
- developer proceeds when Apple exposes them;
- product type, availability, localization, and store status;
- offer start/end timestamp and post-offer normal price;
- warnings and missing territory pricing.

Store the non-secret result in `pricing-readback-receipt.template.json` shape.

## QA

Run StoreKit local feedback, Apple sandbox, then TestFlight with real products.
Cover monthly, yearly, lifetime, restore, offer eligibility and expiry,
cancellation, refund/revoke, reinstall, price transition, and lifetime purchase
during an active subscription. Confirm the UI explains that the existing
subscription may still renew until the customer cancels it.

## Current Official References

- <https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/in-app-purchase-types>
- <https://developer.apple.com/help/app-store-connect/manage-subscriptions/offer-auto-renewable-subscriptions/>
- <https://developer.apple.com/help/app-store-connect/manage-app-pricing/set-a-price>
- <https://developer.apple.com/help/app-store-connect/manage-subscriptions/manage-pricing-for-auto-renewable-subscriptions>
- <https://developer.apple.com/help/app-store-connect/manage-in-app-purchases/schedule-price-changes-for-in-app-purchases>
- <https://developer.apple.com/help/app-store-connect/reference/pricing-and-availability/in-app-purchase-and-subscriptions-pricing-and-availability>
