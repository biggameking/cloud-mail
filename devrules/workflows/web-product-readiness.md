---
description: Coordinate a proportionate Web product lifecycle and candidate release across product, engineering, security, data, discoverability, commerce, operations, and deployment boundaries.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Web Product Lifecycle And Readiness Workflow

Use this workflow when a Web app, SaaS, website, admin platform, or Web-backed
product needs whole-lifecycle planning, a release-candidate check, or a
coordinated launch verdict. It reuses the shared product lifecycle, code-change,
product acceptance, full-repository audit, security/privacy, and release
workflows. It does not copy the Apple submission, TestFlight, physical-device,
or storefront ceremony into Web delivery.

Do not activate this coordinator for an isolated bug fix, copy edit, or small UI
adjustment. Those tasks use `code-change.md` and the repository's fastest native
feedback lane. Specialist workflows continue to own their domains; this
coordinator decides applicability, consumes their current evidence, and exposes
only missing, stale, or failed work.

Web has no universal App-Review equivalent. Hosting, domain, payment, identity,
privacy/legal, search-engine, marketplace, or regional policies remain separate
provider or owner boundaries and enter the candidate only when the product
actually depends on them.

## Independent Contract

**Inputs**

- lifecycle stage: `discovery | iteration | milestone | candidate | live`;
- primary users, critical journeys, PRD/execution-plan authority, and release
  intent;
- deployment shape and capability profile: public pages, locales, backend/API,
  identity, database, admin/control plane, payments, storage, durable work,
  external services, analytics, and sensitive data;
- current source baseline, changed boundaries, native commands, environments,
  and existing receipts;
- external-write, legal, commercial, credential, and Production authority.

**Outputs**

- during discovery: project-owned scope, applicability, stage gates, and owners;
- during iteration or a milestone: the smallest affected-boundary verification
  plan and current evidence;
- for a candidate: one completed
  `templates/web/web-product-readiness-brief.md`, exact candidate binding,
  current specialist evidence, and a verdict;
- for a live release: deployed-state readback and follow-up ownership;
- a stage-qualified verdict: `ready | conditionally-ready | not-ready`.

**Failure states**

- a small change is escalated into a repository-wide or launch-wide rerun;
- a capability is assumed required because it is common in other products;
- a used backend, database, admin, payment, or public-discovery boundary is
  omitted from the profile;
- client-side hiding substitutes for authorization or entitlement enforcement;
- local checks, an upload response, or a deployment command is reported as live
  acceptance without target readback;
- an old receipt is reused after its source, scope, environment, provider state,
  or evidence dependency changed;
- missing local work is merely documented instead of completed when the
  candidate is expected to be ready.

**Done**

The current stage's intended outcome works, the depth matches actual risk, every
used capability has fresh evidence or an owned blocker, unused capabilities are
excluded without specialist ceremony, and any deployed artifact is traceable to
the approved source with recovery still available.

## 1. Select Depth Before Work

Start with the shared verification planner when executable files are changing:

```sh
node devrules/scripts/verification-plan.mjs --repo <repo> --json
```

For a lifecycle or candidate task, add `--web-profile` to inventory bounded
signals from tracked paths for backend, identity, data, admin, commerce,
discoverability, and durable-work applicability. This is an automated starting
profile, not proof that an absent capability is `N/A` or that a detected
capability is correctly implemented.

Treat its result as an advisory starting point and select the smallest lane that
can disprove the likely failure:

| Depth | Typical work | Minimum useful evidence | Do not require by default |
| --- | --- | --- | --- |
| `low` | docs, copy, non-runtime metadata | diff plus owner-specific document/generator check | build, browser matrix, full audit |
| `focused` | isolated UI, behavior, component, route, or bounded service change | HMR/watch/preview or focused invocation, regression/static check, affected-route review | full suite, all-route E2E, launch brief |
| `broad` | auth, API contract, database/schema, admin privilege, payment/webhook, dependency or cross-module change | focused checks plus affected integration/build/security/recovery contracts | unrelated specialist reruns |
| `candidate` | first public/commercial launch or an approved release candidate | exact-source build, critical journeys, applicable gates below, rollback plan | Apple-only distribution ceremony |
| `live` | authorized Production deployment and post-release confirmation | deployed identity, health, affected journeys, observability, rollback/readback | treating command success as acceptance |

HMR, Fast Refresh, component preview, watch mode, a local request, or a
disposable database gives fast feedback. It is completion evidence only for the
behavior it actually reaches. Escalate when observed risk, change breadth, or a
failed lower-cost lane justifies it; never escalate solely because a more
expensive test exists.

## 2. Reuse The Shared Lifecycle

Before implementation, keep the project PRD and execution plan as product
authority. Name the primary user/job, critical journeys, smallest useful scope,
target markets, support promise, acquisition and monetization hypotheses, data
sensitivity, and explicit exclusions. Keep observed user behavior, interviews,
support/analytics, search or competitor signals, source claims, and unsupported
assumptions distinct; directional traffic or conversion estimates are not
facts. Turn uncertain choices into measurable experiments with an owner and
stop condition instead of hard-coding them as universal rules.

| Web stage | Shared owner | Web-specific addition |
| --- | --- | --- |
| Product definition and phased plan | `product-development-lifecycle.md` plus project PRD/execution plan | decide deployment shape and capability applicability before architecture hardens |
| Architecture and delivery | `web-application-development.md` in `Delivery` mode | implement only selected frontend, backend, data, admin, commerce, or operations boundaries |
| Daily iteration | `code-change.md` and `verification-plan.mjs` | prefer native HMR/watch/focused browser or service feedback |
| Milestone acceptance | project-native tests and `product-acceptance.md` when requested | validate changed journeys and integrations, not the future launch matrix |
| Candidate code audit | `full-repository-audit.md` | required for the first public/commercial launch; later releases rerun it when policy, material architecture/code change, stale coverage, or explicit request requires it |
| Candidate readiness | this workflow plus applicable specialists | aggregate current evidence against one source/artifact/environment binding |
| Deployment and live readback | `release.md`; add `production-change.md` for persistent-state or contract risk | perform external writes only with the authority required by those owners |

Architecture, trust boundaries, data ownership, recovery, and observability are
designed during delivery. Candidate audit still reviews them comprehensively
when selected, but its practical role is to find missed defects and stale
assumptions rather than rescue a knowingly unsound architecture after the
product is complete.

## 3. Build One Capability Profile

Record applicability in the readiness brief before loading specialists. The
coordinator can mark a capability `N/A` from observable product shape and a
project-owned reason; it does not load a specialist merely to prove absence.

| Capability | Activate when | Owning workflow or contract |
| --- | --- | --- |
| Product journeys and claims | candidate or explicit product acceptance | `product-acceptance.md` |
| Web engineering | frontend, backend, data, admin, gateway, or durable-work code exists | `web-application-development.md` |
| Public SEO/AEO/GEO | pages are intended for public search, answer engines, AI citation, or organic acquisition | `seo-optimization.md` |
| Localization | more than one locale/market is shipped or locale behavior changes | `i18n-multilingual-adaptation.md` |
| Backend/API and identity | server code, authenticated sessions, public/private APIs, or multi-user boundaries exist | Web engineering plus `security-privacy-review.md` for candidate or sensitive review |
| Database/persistent data | user/business state, schema, migration, object storage, retention, or deletion exists | Web engineering, backup/recovery, and `production-change.md` when released state changes |
| Admin/control plane | privileged support, moderation, configuration, export, recovery, or organization administration exists | operations-control-plane contract in Web engineering |
| Payment/entitlements | checkout, billing, subscription, credits, invoices, refunds, or paid access exists | `web-payment-integration.md` |
| External services/AI/durable jobs | privileged provider calls, queues, scheduled work, workflows, or material variable cost exists | Web engineering and provider-specific governance |
| Analytics/privacy | telemetry, identifiers, personal/sensitive content, consent, or retention exists | analytics contract and `security-privacy-review.md` |
| Release/operations | users or operators depend on a deployed environment | `release.md`, backup/restore, monitoring, and rollback contracts |

A static internal tool may legitimately exclude search, localization, payment,
backend, database, and public trust surfaces. A public SaaS with accounts,
tenant data, an operator console, and subscriptions activates each of those
boundaries. The profile, not the product label, decides.

## 4. Conditional Web Engineering Gates

### Backend, API, Identity, And Database

When applicable, require evidence for:

- server-side authentication and object/action authorization, with
  deny-by-default and cross-user/cross-tenant denial tests;
- session/cookie, CSRF, CORS/origin, input/schema, output-encoding/XSS, upload,
  request-size, rate/cost, SSRF/egress, and safe-error boundaries as applicable;
- parameterized data access, least-privilege runtime identities, one schema
  authority, constraints/indexes, tenant isolation, and drift detection;
- forward/replay migration checks, mixed-version compatibility, recovery point,
  restore proof, retention/deletion, and rollback or forward-recovery ownership;
- secret references rather than secret values in source, logs, evidence, or
  browser bundles.

Framework controls such as row-level security, middleware, an ORM, or a managed
database are useful enforcement layers, not proof by themselves. Test the
effective boundary with at least two identities when isolation matters.

### Admin And Operations Control Plane

When privileged operations exist, require server-enforced resource/action/scope
policy, least privilege, critical-action confirmation or re-authentication when
risk warrants, actor/target/reason/request audit correlation, safe export and
redaction, observable partial/bulk failures, and tested rollback or recovery.
The browser must not hold a service-role credential or mutate the database or
provider directly with hidden authority.

### Search, GEO, Localization, And Payments

Only public-discovery surfaces load `seo-optimization.md`. It returns crawl,
render, canonical, sitemap, structured-data, engine/market, content-quality,
internal-link, GEO/AEO citation-surface, measurement, and rollback evidence.
Do not manufacture scaled low-value pages or manipulative promotion.

Only selected locales load localization checks. Only monetized products load
`web-payment-integration.md`; payment evidence covers transparent terms,
provider eligibility, webhook authenticity/idempotency/order, billing-to-
entitlement state, refunds/cancellation, reconciliation, account health,
incident containment, and accepted continuity risk.

## 5. Candidate Readiness Gates

Apply only rows selected by the capability profile:

| Gate | Passing evidence |
| --- | --- |
| Candidate binding | candidate ID, exact source commit, artifact/build identity, target environment, scope, and timestamp agree |
| Product | PRD/release scope, claims, critical journeys, accessibility, and known limitations are reconciled |
| Code | selected full audit or current project-native static, test, dependency, build, and counter-audit evidence passes |
| Backend/security | threat boundaries, server authorization, safe input/output, secrets, abuse/rate controls, and negative tests pass |
| Data/recovery | schema/migration compatibility, isolation, backup/restore, retention/deletion, and recovery ownership pass |
| Admin | privileged action policy, auditability, safe export, failure handling, and recovery pass |
| Search/market | applicable SEO/AEO/GEO, locale, trust, legal, and support surfaces pass |
| Payment | applicable checkout, billing lifecycle, webhook, entitlement, refund/cancel, reconciliation, and containment pass |
| Operations | observability, cost/error signals, incident owner, support path, and rollback are ready |
| Launch | exact candidate passes critical browser/service journeys in the audience-relevant matrix |

Web candidate testing is risk-based: use the supported browser/device matrix and
critical journeys, not every route on every browser. Visual, accessibility,
performance, network-failure, and concurrency checks are selected by affected
behavior. A real browser is required only when browser behavior is the evidence
being claimed.

## 6. Evidence Reuse And Automatic Invalidation

Use compact project-owned receipts when available. Each receipt names its owner,
candidate/source/environment binding, commands or readbacks, result, freshness,
and dependency fingerprint. The coordinator never copies the specialist audit
or reruns it just to fill a combined report.

| Changed dependency | Revalidate | Preserve when still current |
| --- | --- | --- |
| Isolated UI or copy | affected component/route, accessibility/visual behavior; search metadata only if public meaning changed | backend, data, payment, unrelated journeys |
| API/auth/tenant policy | focused unit/integration, negative authorization, dependent journeys, security evidence | unrelated content and payment-provider state |
| Schema/data/storage | migration replay/compatibility, isolation, restore/recovery, dependent APIs | unrelated UI/search evidence |
| Admin capability | affected allow/deny, audit, confirmation, export/recovery paths | customer paths not sharing the changed domain |
| Payment/webhook/entitlement | lifecycle, replay/order/idempotency, reconciliation, affected customer/admin journeys | unrelated data/search evidence |
| Public content/routing/locale | render, canonical/index/structured data, links, locale QA, affected conversion journey | backend/data evidence unless contracts changed |
| Build/deploy/config | production build, target identity, environment smoke, readback, rollback availability | source-bound specialist receipts whose inputs are unchanged |

At candidate preflight, turn only `missing`, `stale`, or `failed` rows into work.
Re-run the owning original gate after repair, then aggregate again. Passing
evidence remains closed until one of its declared dependencies changes.

## 7. Deployment And Live Readback

Preparing plans, assets, metadata, or a candidate never authorizes Production,
DNS, database, payment-provider, secret, pricing, legal, or account changes.
Before an authorized deployment, use `release.md`; add `production-change.md`
for migration, persistent state, public contract, mixed-version, billing, or
recovery risk.

After deployment, read back the deployed commit/artifact, URL and health,
affected critical journeys, migrations, jobs/webhooks, error/latency/cost
signals, and rollback availability. Provider dashboards and command exit codes
are inputs, not substitutes for end-to-end state reconciliation.

## Verdict

- `ready`: every applicable gate for the requested stage is current and passed;
- `conditionally-ready`: only explicitly owned, non-blocking conditions remain,
  each with a due point and affected surface;
- `not-ready`: any critical journey, authorization/isolation, migration/recovery,
  payment integrity, required trust/legal ownership, exact-candidate binding, or
  rollback gate is missing, stale, failed, or unowned.

The verdict is stage-specific. `iteration ready` is not candidate readiness,
and candidate readiness is not authority or proof of a live deployment.

Last updated: 2026-07-31
