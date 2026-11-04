---
title: Cross-Platform Entitlement Contract
description: Provider-neutral product contract for catalogs, purchase channels, transaction validation, application entitlement projection, offline access, and server enforcement.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Cross-Platform Entitlement Contract

Complete this contract before selecting or configuring a store/provider adapter.
StoreKit, Google Play Billing, Web checkout, Stripe, RevenueCat, and another
provider may sell access; none automatically owns application data or product
capability semantics.

## Authority Layers

| Layer | Canonical owner | Inputs | Output/contract | Failure/reconciliation |
| --- | --- | --- | --- | --- |
| Product catalog | | | product, package, price-display metadata | |
| Store transaction | platform store/provider | | signed/provider transaction state | |
| Receipt/event validation | trusted provider/backend | | normalized verified purchase event | |
| Application entitlement projection | exactly one trusted application authority | | stable capability + validity/source/version | |
| Client cache | device-local | projection | bounded offline view | refresh/revoke behavior |
| Server enforcement | trusted command/resource boundary | projection | allow/deny/limit | fail-safe behavior |

The client UI reads the application projection. A local flag, client clock,
unvalidated receipt, product identifier, cached paywall, or optimistic checkout
result cannot grant a privileged capability.

## Entitlement Matrix

| Product capability | Store products/channels | Identity mapping | Validation source | Projection rule | Offline grace | Restore/reconcile | Refund/revoke/expiry | Data retention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |

## Cross-Platform Rules

- Share access across platforms only when product policy, identity mapping,
  provider terms, and one projection intentionally support it.
- Keep catalog IDs provider-specific behind a stable product capability.
- Define anonymous purchase, sign-in/link, account switch, family/shared access,
  restore, duplicate identity, and lost-device behavior.
- Deduplicate and order provider events; handle delay, retry, gap, cancellation,
  grace period, billing issue, refund, chargeback, revocation, and reconciliation.
- Offline grace is bounded, visible, and derived from the last trusted projection;
  it does not invent a new subscription period from the local clock.
- Gate premium creation, mutation, export, remote execution, or server-metered
  resources at their command/resource boundaries. Preserve safe reading,
  deletion, export required by policy, and user-created data by default.
- Expiry or refund changes capability; it does not re-key, erase, or silently
  corrupt application content.

## Verification

| Scenario | Client/platforms | Provider environment | Expected projection | Server result | Recovery/readback |
| --- | --- | --- | --- | --- | --- |
| purchase | | | | | |
| restore/link | | | | | |
| duplicate/out-of-order event | | | | | |
| offline/grace expiry | | | | | |
| cancel/expire | | | | | |
| refund/revoke | | | | | |
| account/device switch | | | | | |
| provider outage/reconciliation | | | | | |

Provider writes, test purchases, refunds, catalog mutation, and public release
remain explicit external actions. Local fixtures and sandbox evidence do not
prove Production provider state.
