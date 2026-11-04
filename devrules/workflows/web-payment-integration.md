---
description: Plan, implement, test, and operate provider-neutral payments, billing, subscriptions, taxes, fraud controls, entitlements, and continuity for Web products.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# Web Payment Integration Workflow

Use this workflow for Stripe, PayPal, Paddle, Lemon Squeezy, Creem, another Web
processor, or a merchant-of-record integration. RevenueCat and app-store
purchases retain their own workflow.

Provider capabilities, pricing, tax scope, and terms change faster than this
document. Treat named provider facts as time-sensitive claims and revalidate
them against current provider documentation before a new integration decision.

## Independent Contract

**Inputs**

- verified provider account/business identity and target environment;
- product category, countries, currencies, billing model, and customer type;
- pricing/entitlement model and authoritative product state;
- tax, refund, cancellation, renewal, privacy, support, and risk decisions.

**Outputs**

- provider and topology decision;
- checkout, billing lifecycle, webhook, entitlement, and reconciliation design;
- customer trust, account-health, fraud/dispute, support, and continuity
  decision record;
- test and Production-readiness evidence.

**Failure states**

- business, product, geography, payout, or tax eligibility is unknown;
- provider account identity or environment is ambiguous;
- UI grants paid access without verified server-side evidence;
- webhook authenticity, replay, ordering, or reconciliation is unhandled;
- continuity depends on violating provider terms or evading enforcement.

**Done**

A customer can pay, authenticate any required payment action, receive the right
entitlement exactly once, understand renewal/cancellation/refund terms, and get
support; operators can reconcile every payment state and recover from provider
or webhook incidents.

## Phase 1: Provider And Account Preflight

Read:

- `rules/agent-access-mode-authorization.md`;
- `rules/developer-service-registry-governance.md`;
- `workflows/developer-service-configuration-governance.md`;
- `templates/commerce/README.md` and the applicable commerce templates.

Resolve the exact:

`provider -> accountRef -> business/entity -> environment -> product/price ->
currency -> payout owner -> credentialRef -> webhook destination`

Record provider eligibility and account-health prerequisites:

- supported business/entity country, customer markets, product category, and
  any restricted-business approval;
- public product description, terms, privacy, refund/cancellation, support
  contact, statement descriptor, and actual delivery behavior;
- account verification status, payout destination, reserve/negative-balance
  exposure, review/appeal contact, and operational owner;
- expected launch volume and plausible growth shape as a monitoring baseline,
  never as a promise that the provider will not review the account.

Compare:

| Model | Prefer when | Verify |
| --- | --- | --- |
| Direct processor | the project owns tax/compliance and wants payment control | supported business/country/category, tax, PCI scope, payouts, disputes |
| Merchant of record | the provider contractually owns defined tax/compliance duties | covered countries/taxes, fees, refunds, data, subscription portability |
| Multiple approved providers | proven market or continuity risk justifies optional complexity | independent eligibility, routing, reconciliation, support, migration |

A single approved provider plus an incident containment plan is a valid
decision. A second provider or additional provider-approved account is optional
and must not become a universal launch gate.

Creating accounts, accepting terms, changing live products/prices/webhooks,
issuing refunds, or moving money is an external/financial mutation and keeps
its user/Production gate.

## Phase 2: Billing Contract

Define before code:

- one-time, subscription, credits, usage, or hybrid packaging;
- amount, currency, tax display, discounts, trial, renewal, proration,
  cancellation, refund, expiry, grace, and failed-payment behavior;
- customer, workspace, subscription, invoice/payment, entitlement, usage, and
  ledger identities;
- provider-specific state mapped to stable product state;
- which server boundary enforces paid or resource-intensive operations.

Pricing floors, annual-plan defaults, credit bonuses, package sliders, and
multi-currency presentation are experiments. Record hypothesis, segment,
margin/risk constraint, measurement, and rollback rather than treating a
conference anecdote as a default.

When the paid product is a pure-local application with negligible recurring
delivery cost, use `templates/commerce/local-app-pricing-policy.md`, copy
`templates/commerce/pricing-policy.template.json`, and pass `devrules commerce
pricing audit` before configuring a provider. For Stripe, continue through
`templates/commerce/stripe-catalog-operations.md`. Do not apply that lifetime-
first preset to cloud, AI, hosted sync, licensed-content, or human-service value.
The preset numbers are references only. Every product requires current
competitor/function research, a concrete volume-first recommendation with
rationale, and explicit user approval of the exact numeric prices.

## Phase 3: Checkout And Customer Trust

- Create checkout or payment sessions on the server.
- Derive price/product IDs from approved server configuration, never client
  input.
- Use provider-hosted payment collection where it reduces sensitive-data and
  PCI scope.
- Support required authentication and clearly distinguish pending, succeeded,
  failed, cancelled, and abandoned states.
- Show total price, currency, tax/fees, billing frequency, renewal, trial,
  cancellation, refund policy, contact path, and statement descriptor.
- Make subscription management and cancellation reasonably discoverable.
- Use current provider/card-network requirements for trial and renewal
  notifications, and make cancellation effective and discoverable; do not
  hard-code one speaker's reminder window as universal.
- Collect checkout-abandonment feedback only with consent and without blocking
  exit.

## Phase 4: Webhook And Entitlement State

Apply `templates/commerce/payment-webhook.md`:

- verify the provider signature against the raw body;
- return the required success response promptly and queue slow work;
- deduplicate event IDs and prevent duplicate credits or grants;
- assume duplicates, retries, missing events, and out-of-order delivery;
- fetch current provider state for important transitions;
- map provider events to stable local commands;
- record processing outcome without broadly storing secrets or full payloads;
- reconcile provider and local state on demand and periodically;
- test replay, failure, delay, refund, dispute, cancellation, renewal, and
  provider-side edits.

The return URL is a user experience signal, not proof of payment. Entitlements
come from verified provider evidence and the local product state machine.

## Phase 5: Fraud, Disputes, Refunds, And Cost

- Make product descriptions, receipts, contact details, delivery, and refund
  behavior clear so customers recognize charges and can reach support.
- Separate preventable dispute causes such as unrecognized billing, forgotten
  renewal, difficult cancellation, product-not-as-described, failed delivery,
  account takeover, card testing, and stolen-payment credentials.
- Use provider risk signals, authentication, velocity, geography, card type,
  device/account history, and abuse cost only through documented,
  project-specific review/block/refund rules.
- Never import a source's numeric risk-score threshold without validating its
  provider meaning and project loss tradeoff.
- Track authorization failures, fraud, dispute reason/rate, refunds, support
  causes, model/compute cost, tax, fees, and net margin.
- Keep evidence and response deadlines for disputes; do not promise that every
  dispute can or should be contested.

Maintain a compact account-health record:

| Signal | Baseline/current evidence | Decision/action | Evidence retained | Owner/review cadence |
| --- | --- | --- | --- | --- |
| Fraud/dispute reasons, rate, and trend |  |  |  |  |
| Authorization failures, card testing, and risk alerts |  |  |  |  |
| Payment volume/velocity or customer-mix change |  |  |  |  |
| Refunds, cancellations, complaints, and support causes |  |  |  |  |
| Reserve, negative balance, payout delay, or account review |  |  |  |  |

Provider or card-network thresholds change and may differ by business. Use
current provider evidence and trend/spike alerts; do not make one article's
risk score, dispute percentage, or growth curve a devrules constant.

For disputes and account review, retain a bounded evidence package linking
customer agreement, product description, invoice/receipt, payment and
authentication evidence, delivery or usage evidence, refund/cancellation
state, and chronological support communication. Minimize personal and payment
data and follow provider response deadlines.

## Phase 6: Continuity And Enforcement

Every monetized project designs incident containment for:

- provider review, reserve, suspension, delayed payouts, API/webhook outage,
  price migration, and provider exit;
- disabling or pausing new checkout without corrupting existing entitlement,
  refund, dispute, invoice, or subscription state;
- truthful customer communication and a support/appeal playbook;
- export/reconciliation of customer, subscription, invoice, entitlement, and
  ledger identifiers within provider contracts;
- a tested containment or degraded mode that never grants unverified access.

Choose and record one continuity posture:

| Posture | Requirement |
| --- | --- |
| `single-provider-contained` | pause/disable path, reconciliation, support, appeal, data export, and recovery are tested |
| `secondary-provider-ready` | independently approved alternate plus pricing, tax, checkout, webhook, entitlement, reconciliation, and customer-transition tests |
| `migration-planned` | selected replacement conditions, data mapping, owner, and rehearsal point are explicit but the alternate is not kept live |

`secondary-provider-ready` and additional provider-approved accounts are
risk-driven options, not hard readiness requirements. If selected, test the
switch; otherwise test the single-provider containment path and document the
accepted residual interruption risk.

Do not create duplicate or concealed accounts, misrepresent related products,
rush withdrawals, rotate identities, or switch providers to evade compliance,
review, reserves, suspension, or platform policy. A second provider is
continuity only when independently approved and operationally reconciled.

## Verification

Use provider sandbox/test mode and repository-native tests to prove:

- successful, failed, cancelled, pending, and authentication-required checkout;
- trial, renewal, upgrade, downgrade, proration, cancellation, refund, dispute,
  and failed-payment state;
- duplicate, delayed, invalid-signature, out-of-order, and replayed webhook;
- exactly-once credit/entitlement effect;
- multi-currency/tax formatting and minor-unit handling where applicable;
- customer portal, receipt, cancellation, and support paths;
- representative account-health signals, risk decisions, evidence retention,
  and alert ownership;
- admin diagnostics and provider-to-local reconciliation;
- provider-review or processing-pause containment without losing billing or
  entitlement state;
- alternate-provider switch and reconciliation only when
  `secondary-provider-ready` was selected;
- secrets stay out of logs, fixtures, screenshots, and Git.

Production activation additionally requires exact account/environment readback,
current official provider documentation, a smoke payment authorized by the
user, reconciliation evidence, monitoring, incident owner, and rollback or
disable path.

## Current Primary References

Provider behavior changes. Re-check the selected provider's official
documentation during implementation. Stripe examples:

- <https://docs.stripe.com/products-prices/how-products-and-prices-work>
- <https://docs.stripe.com/products-prices/manage-prices>
- <https://docs.stripe.com/payments/currencies/localize-prices>
- <https://docs.stripe.com/billing/subscriptions/coupons>
- <https://docs.stripe.com/webhooks>
- <https://docs.stripe.com/billing/subscriptions/webhooks>
- <https://docs.stripe.com/disputes/prevention/best-practices>
- <https://docs.stripe.com/disputes/monitoring-programs>
- <https://docs.stripe.com/radar/risk-settings>
- <https://docs.stripe.com/payments/balances>
- <https://docs.stripe.com/currencies>

Last updated: 2026-07-27
