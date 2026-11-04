---
title: Commerce Domain Templates
description: Index for local-app pricing, App Store commerce localization, subscriptions, entitlement gates, credits, payment webhooks, Stripe, Apple, and RevenueCat implementation references.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - SaaS applications
  - AI credit products
  - subscription products
  - usage-based billing products
  - desktop or mobile apps with cloud account billing
  - pure-local paid applications
use_when:
  - A project needs paid plans, credit packs, usage quotas, invoices, or webhook-driven state.
  - Product features must be gated by entitlement rather than UI-only checks.
do_not_use_when:
  - The product has no monetization surface.
  - The task only changes marketing copy for an existing pricing page.
outputs:
  - pricing model
  - subscription lifecycle map
  - entitlement matrix
  - usage accounting plan
  - webhook handling checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/release.md
  - devrules/workflows/debug-root-cause.md
  - devrules/workflows/web-payment-integration.md
  - devrules/workflows/revenuecat-integration.md
last_reviewed: 2026-08-06
---

# Commerce Domain Templates

Commerce is a system of truth, not a modal. The durable model is:

1. Product packaging: plans, add-ons, packs, trials.
2. Provider integration: checkout, customer portal, webhook verification.
3. Local state: subscription, entitlement, credits, usage ledger.
4. Enforcement: server-side gating at feature and resource boundaries.
5. Support operations: refunds, manual grants, reconciliation, audit.

## Recommended Reading Order

| Task | Read |
| --- | --- |
| Select and operate a Web processor or merchant of record | `../../workflows/web-payment-integration.md` |
| Design pricing plans and subscription lifecycle | `pricing-subscription.md` |
| Apply the pure-local lifetime-first pricing preset | `local-app-pricing-policy.md` and `pricing-policy.template.json` |
| Configure Apple products, price schedules, and readback | `apple-pricing-operations.md` |
| Prepare and validate App Store subscription-group, subscription, and IAP localizations | `apple-commerce-localization.template.json`; run `devrules commerce localization audit --stage draft`, then rerun at `--stage submission` after approval and provider readback |
| Configure Stripe Products, Prices, promotions, and readback | `stripe-catalog-operations.md` |
| Define a pricing experiment and KPI decision | `pricing-experiment.template.json` |
| Gate product features by plan, role, or resource limits | `entitlement-gating.md` |
| Define provider-neutral cross-platform catalog, validation, entitlement projection, offline, restore, revocation, and server enforcement | `cross-platform-entitlement-contract.md` |
| Charge, grant, reserve, consume, and reconcile credits | `credits-usage.md` |
| Process checkout and provider webhooks safely | `payment-webhook.md` |
| Decide RevenueCat project/platform/Web topology, identity, and app architecture | `revenuecat-topology.md` |
| Configure RevenueCat MCP/REST and Apple credentials safely | `revenuecat-credentials.md` |
| Configure store products and run purchase QA lanes | `revenuecat-store-qa.md` |

## Domain Principles

- Provider state is external evidence; local entitlement state is the product's fast read model.
- Webhooks should be idempotent, ordered defensively, and auditable.
- Credits should use a ledger, not only a mutable balance.
- Gating should happen where the expensive or privileged operation starts.
- Admin adjustments must record who changed what, why, and which support ticket or context justified it.
- Provider-approved continuity must not become duplicate-account or identity evasion.
- A one-time lifetime purchase and an auto-renewable subscription are distinct
  billing products even when they grant the same stable entitlement.
- App-version localizations do not localize subscription groups, subscriptions,
  or IAP products. Keep commerce locale coverage explicit, keep storefront
  prices and offers out of static product copy, and bind native review, owner
  approval, provider authorization, and terminal readback independently.
- Pure-local lifetime-first pricing is conditional on negligible recurring
  delivery cost and must be reclassified when that premise changes.
