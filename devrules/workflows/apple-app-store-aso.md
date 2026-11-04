---
description: Evidence-led App Store Optimization workflow for Apple product positioning, localized metadata, conversion assets, experiments, and post-launch search measurement.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: none
last_reviewed: 2026-07-28
---

# Apple App Store Optimization Workflow

Use this workflow for every Apple product when product design, naming, App
Store materials, pre-submission review, localization, or post-launch discovery
work can affect App Store search or conversion. When the work is part of a
launch, `apple-app-store-launch.md` remains the sole coordinator. This workflow
owns ASO analysis and local material quality; it does not write to App Store
Connect, submit a build, or promise a ranking outcome.

When the requested material includes screenshot-poster composition or an App
Preview, `apple-app-store-product-page-creative.md` owns the production system,
asset fitness, first-three visual story, and visual acceptance. This ASO owner
supplies audience intent, benefit order, locale language, and experiment
hypotheses without duplicating creative-direction rules.

ASO is not a one-time keyword fill exercise. Optimize the full qualified
discovery loop:

```text
relevant query or browse surface
  -> accurate impression
  -> product-page conversion
  -> successful first use
  -> sustained product quality, ratings, and retention
```

The goal is qualified discovery and durable product value, not maximum
impressions, keyword density, or a short-lived rank.

## Contract Card

- **Trigger**: Apple product design or naming, App Store name/subtitle/keywords,
  category, description, screenshots/previews, localization, custom product
  pages, product-page tests, or search-performance review.
- **Inputs**: Implemented product truth, target audiences/jobs, current
  locales/territories, approved claims, current official Apple policy snapshot,
  product analytics, and any available customer-language evidence.
- **Outputs**: A project-owned ASO strategy, locale intent/field map, approved
  release fields in `launch-plan.json`, evidence-bound conversion assets,
  experiment backlog, and post-launch diagnosis.
- **Hard gates**: Relevance before popularity; shipped evidence before claims;
  native locale review; current field limits; policy/IP review; no duplicate
  field authority; no unsupported organic-traffic attribution.
- **Done when**: ASO-0 through ASO-6 below pass for the current release or
  unresolved items have an explicit owner, decision, and ship impact.
- **Escalate/stop when**: Naming or trademark ownership is unclear, a proposed
  term is irrelevant or misleading, a material claim lacks release evidence,
  localization has no competent reviewer, or data cannot distinguish the
  competing visibility/conversion/quality hypotheses.

At candidate freeze, materialize the local ASO verdict with
`devrules assurance init|audit --track aso`. The receipt binds approved ASO
work to the exact source, version, and build. Apple Launch consumes this
receipt automatically; the launch plan remains the only authority for the
actual release metadata, and no receipt authorizes an App Store Connect write.

The schema-v2 assurance gate applies `rules/outcome-evidence-governance.md`.
Positioning, shipped claims, metadata/provider state, locale review, creative
accuracy, and policy/IP are separate claims with separate admissible methods.
A strategy document, score, keyword report, URL fingerprint, or `APPROVED`
status cannot stand in for shipped-product readback, native locale review,
release-accurate assets, or current policy and rights evidence.

## Authority And Evidence Boundary

Use current first-party Apple documentation as policy authority. Record its URL,
check date, validity window, and the exact rule used in the release policy
snapshot. Apple can change field limits, eligible assets, experiment behavior,
regional storefront behavior, and APIs.

This workflow remains separate from `apple-app-store-launch.md` because ASO has
a recurring standalone trigger before, during, and after a release; its own
intent, localization, experiment, diagnosis, failure, and done contract; and a
project-owned strategy artifact reused across release candidates. The launch
workflow retains product/release authority and external submission sequencing,
references this leaf once, and does not duplicate its rule body. If that
independent lifecycle disappears, merge this guidance back into the launch
owner instead of preserving a file boundary for its own sake.

Keep three artifacts distinct:

1. `docs/app-store/aso/strategy.md` is project-owned research, rationale,
   locale intent maps, hypotheses, and the experiment ledger.
2. `docs/app-store/releases/<candidate-id>/launch-plan.json` is the canonical
   source for approved release-scoped App Store fields.
3. `generated/positioning-and-aso.md` is a deterministic audit view. Never
   edit it by hand or treat it as a second source of truth.

Use these evidence sources in order:

1. Implemented product behavior, approved roadmap boundary, support material,
   privacy/compliance facts, and exact-release claim evidence.
2. First-party customer language from support, research, ratings/reviews, and
   privacy-safe product analytics.
3. App Store suggestions, category vocabulary, related queries, and current
   first-party storefront observations.
4. Apple Ads keyword suggestions, Search Match findings, and popularity
   indicators when available.
5. Competitor/category observation for user vocabulary and differentiation,
   never for copying protected names or claims.

Apple Ads data is a research signal, not proof that paid and organic ranking
algorithms are identical. Document uncertainty instead of inventing search
volume, competition, keyword-combination, or ranking-weight claims Apple has
not published.

## ASO Surface Model

Treat each surface according to its actual job:

| Surface | Primary ASO job | Operating rule |
| --- | --- | --- |
| App name | Identity, memorability, and high-value relevance | Keep distinctive, easy to spell, truthful, and within the current limit. Do not turn the brand into a keyword list. |
| Subtitle | Concise differentiated value/use case | Add information the name does not carry; avoid generic superlatives and unverifiable claims. |
| Keyword field | Fill relevant search-intent gaps by locale | Use only relevant terms not already covered by stronger fields; obey current byte/character rules and metadata policy. |
| Primary category | Search/browse classification and comparison set | Choose the most accurate primary job, not the category believed to be easiest to rank in. |
| Description | Conversion, comprehension, and external web-result context | Lead with the concrete product outcome; do not claim that stuffing it improves App Store ranking. |
| Promotional text | Timely conversion message | Use for current news or benefits; Apple states it does not affect App Store search ranking. |
| Icon | Recognition and conversion | Match the shipped product and brand; test material alternatives through approved Apple surfaces. |
| First screenshots / preview | Search-result and product-page proof | Lead with the core value and real product state; optimize the first visible assets before adding breadth. |
| Ratings and reviews | Trust, conversion, and customer-behavior quality signal | Ask after a successful moment, respond constructively, and never manipulate. |
| In-app purchases / events | Additional discovery surfaces where eligible | Promote only accurate, current, approved content. |
| Custom product pages | Match a qualified segment or query intent to a tailored page | Give each page one defensible intent and a unique evidence-backed story. |

Apple currently describes search relevance using the app title, keywords, and
primary category, together with customer behavior such as downloads and the
number and quality of ratings and reviews. Apple also exposes name, subtitle,
keywords, and developer/company-name search behavior in App Store Connect
documentation. Because Apple does not publish a complete weighting formula,
never encode an undocumented weight order as a rule.

## Phase A: Design-Time Discovery Architecture

Start before final naming, navigation, onboarding, or screenshot composition.
ASO cannot rescue a product whose target user, first useful outcome, or
differentiation is unclear.

Create one intent map per target locale:

| Required column | Meaning |
| --- | --- |
| Audience / job | Who is searching and what outcome they need |
| Query intent | Problem, use case, capability, alternative, or brand intent |
| Candidate language | Terms real users naturally use in that locale |
| Product evidence | Shipped feature, screen, workflow, or support evidence |
| Landing proof | Product-page asset and first-run/production destination |
| Relevance | `exact`, `adjacent`, or `reject` |
| Risk | Trademark, misleading promise, regulated claim, sensitive audience, or policy risk |
| Field/page destination | Name, subtitle, keywords, category, default page, custom page, or backlog |

Apply these rules:

- Reject a candidate before considering popularity if the shipped product does
  not satisfy the intent.
- Use the user's language, not internal architecture names.
- Keep one stable canonical product sentence connecting store metadata,
  screenshots, onboarding, website/schema, support, and review notes.
- Treat naming as a product and legal decision. Preserve a strong existing
  brand; propose renaming only when clarity, differentiation, ownership, or
  expansion is materially weak.
- Ensure the highest-priority intent reaches a real first useful state with no
  deceptive screenshot, dead-end onboarding, or hidden prerequisite.

ASO-0 passes when audience, job, product promise, primary intent, differentiation,
and release evidence are explicit for every launch locale.

## Phase B: Locale Keyword Portfolio

Build a portfolio, not a single unranked brainstorm:

1. Collect candidates from product truth, customer language, storefront
   observations, and optional Apple Ads research.
2. Normalize obvious duplicates while preserving meaningful phrases and
   locale-specific grammar.
3. Reject irrelevant, misleading, offensive, trademark-risk, competitor-name,
   or unsupported regulated terms.
4. Classify remaining candidates by intent and funnel stage.
5. Rank them ordinally using relevance as a hard gate, then user intent,
   shipped evidence, native-language naturalness, differentiation, likely
   demand signal, conversion support, and policy/IP risk.
6. Map each accepted concept to the strongest appropriate field or custom
   product page without unnecessary repetition.
7. Keep overflow and uncertain terms in an experiment backlog, not hidden in
   unnatural copy.

Do not pad the keyword field with plurals of a covered singular, category
names, the generic word `app`, unauthorized trademarks, competing app or
company names, irrelevant phrases, or repeated terms already supplied by app
or company identity. Use comma-delimited terms without padding spaces; retain
spaces only inside a genuine multi-word phrase. Follow current App Store
Connect validation, including minimum term length and UTF-8 byte limits.

For languages without whitespace tokenization, do not apply English stemming,
plural, phrase, or token assumptions. Require a native reviewer to judge
natural query language, segmentation, ambiguity, and field economy.

ASO-1 passes when every retained term has evidence, intent, locale, risk,
destination, and a reason it is not wasteful duplication.

## Phase C: Field Architecture And Copy

Snapshot current limits before every release. The launch kit currently models
Apple's referenced limits as:

| Field | Current release snapshot default | Quality gate |
| --- | ---: | --- |
| Name | 30 characters | Distinct identity plus clear relevance; no stuffing |
| Subtitle | 30 characters | One differentiated value/use case; no unverifiable superlative |
| Description | 4,000 characters | First sentence carries the core outcome; concise proof and feature structure |
| Promotional text | 170 characters | Timely conversion copy; excluded from ranking claims |
| Keywords | 100 UTF-8 bytes | Relevant locale gaps; no padding or policy-risk terms |

The App Store Connect field reference is the release authority when a general
marketing page and the form/reference express a limit differently. For
example, validate the keyword field against the current UTF-8 byte rule rather
than assuming visible character count is sufficient.

Write fields in this order:

1. Freeze the canonical product sentence and primary category.
2. Choose the app name as durable identity, not a disposable campaign line.
3. Use the subtitle for the clearest additional benefit or use case.
4. Allocate remaining relevant concepts to the locale keyword field.
5. Write the description for comprehension and conversion: strongest outcome
   first, then concrete workflows, differentiators, conditions, privacy/cloud
   facts, and supported scope.
6. Use promotional text for current messages that may change without a new
   version, never as ranking evidence.
7. Reconcile screenshot headlines and preview narration against the same
   approved claims and priority order.

For every locale, record character/byte usage, description opening, category,
covered intents, omitted candidates, native-review owner/status, and final
policy/IP review. A field that technically fits but reads unnaturally fails.

ASO-2 passes when all fields are truthful, role-appropriate, within the current
limits, non-duplicative by intent, and approved by a native reviewer.

## Phase D: Conversion Asset System

Search visibility without conversion is not a successful ASO outcome.

- Treat icon, first visible screenshots, and the first seconds of a preview as
  the primary conversion set.
- Lead with the highest-value real workflow; do not begin with login, settings,
  a decorative splash, or a generic feature inventory.
- Bind every headline and edited composition to exact-release runtime evidence.
- Use up to the current Apple limits only when each additional asset adds a
  distinct proof. More assets are not automatically better.
- Keep default page, custom product page, onboarding, and first useful product
  state continuous in promise, vocabulary, and visual hierarchy.
- Localize the value proposition and imagery where culture, workflow,
  screenshot text, data examples, or regulation changes—not merely the labels.

Use Product Page Optimization for controlled tests of eligible creative or
copy elements. Give each test one hypothesis, preserve the control and start
date, avoid overlapping changes that destroy attribution, respect Apple's
current duration/state rules, and do not call a low-sample or inconclusive
result a winner.

Use Custom Product Pages when a meaningful segment or query intent deserves
different evidence. Keep each page coherent, localize it, use distinct relevant
keyword sets only where Apple currently permits, and compare downstream
quality—not only first downloads.

ASO-3 passes when each priority intent has a truthful conversion path and each
experiment has one attributable hypothesis, success metric, guardrail, and
decision rule.

## Phase E: Localization And Storefront Strategy

Treat every storefront/locale combination as its own discovery and conversion
decision:

- Confirm target territory, supported App Store locale, fallback behavior, and
  which localized fields require manual entry.
- Research native customer language; do not literal-translate an English
  keyword bank.
- Keep terminology consistent with the localized product UI and support path.
- Re-check character and UTF-8 byte budgets after localization.
- Validate cultural meaning, legal sensitivity, screenshot examples, claims,
  support/privacy URLs, and product availability.
- Record `nativeReview` as an evidence status, not an optimistic checkbox.

Apple documents that localized keywords are searchable in countries/regions
supporting that language and that some localized fields are not copied
automatically when a locale is added. Never assume one locale's metadata
silently covers another.

ASO-4 passes when every release locale has native language, product, policy,
and storefront review with no hidden fallback assumption.

## Phase F: Pre-Submission ASO Gate

Run this audit before metadata approval and again after any name, subtitle,
keyword, category, claim, localization, screenshot, preview, or supported-scope
change:

- **Truth**: every claim and query intent maps to shipped exact-release
  behavior.
- **Identity**: name, subtitle, icon, company identity, and app category are
  accurate, distinctive, and consistent.
- **Limits**: all locale fields use the current character/UTF-8 byte rules.
- **Keyword policy**: no irrelevant terms, padding, competitor names,
  unauthorized trademarks, prohibited claims, or wasteful duplication.
- **Copy roles**: description is written for conversion and external web
  context; promotional text is not counted as ranking input.
- **Visual proof**: screenshots/previews show actual app use and their first
  visible sequence communicates the primary value.
- **Localization**: each locale has native review and correct support/privacy
  destinations.
- **Review safety**: App Review metadata accuracy, age appropriateness,
  category, rights, ratings behavior, and claim controls pass
  `apple-app-review-risk-audit.md`.
- **Authority**: final field values are approved in the release launch plan;
  generated files contain no manual edits.

Any blocker pauses metadata submission, not unrelated local preparation.
ASO-5 passes only when the release-scoped field set and assets are ready for
the existing launch submission gate; it never authorizes the external save or
submission itself.

## Phase G: Measurement, Diagnosis, And Iteration

Before changing metadata, record a baseline by locale/territory, device, page,
version/build, date range, and acquisition source:

- unique impressions;
- unique product-page views;
- first-time and total downloads;
- conversion rate;
- retained activation or first successful outcome where privacy-safe;
- ratings/review trend and material complaint themes;
- product quality, engagement, revenue/subscription, or retention guardrails
  appropriate to the product.

Diagnose before editing:

| Evidence pattern | Primary hypothesis | Next bounded action |
| --- | --- | --- |
| Low qualified impressions, stable conversion | Visibility/relevance gap | Revisit intent coverage, category, locale, and keyword evidence |
| Healthy impressions, weak page conversion | Promise/proof mismatch | Test icon, first screenshots/preview, subtitle, or page coherence |
| Healthy conversion, weak activation/retention | Product/onboarding/traffic-quality issue | Fix the delivered experience or tighten targeting before seeking more traffic |
| One locale underperforms | Localization/storefront mismatch | Native research and locale-specific copy/asset review |
| Broad change with no attribution | Measurement design failure | Restore a stable baseline and test one defensible hypothesis |

App Store Connect's `App Store Search` acquisition source can include Apple Ads
search-result activity. Do not label it `organic` without reconciling paid
campaign state or another defensible separation. State the limitation when
exact organic attribution is unavailable.

Prefer one attributable hypothesis per change window. Record old/new values,
locale, candidate/release, reason, expected mechanism, start/end dates,
confounders, outcome, and keep/revert/iterate decision. Never manipulate
ratings, reviews, downloads, or discovery.

ASO-6 passes when the team can distinguish visibility, conversion, product
quality, and attribution problems and has a bounded next experiment.

## Official Apple References

Revalidate these current first-party sources instead of relying on this
workflow's review date:

- `https://developer.apple.com/app-store/discoverability/`
- `https://developer.apple.com/app-store/product-page/`
- `https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information`
- `https://developer.apple.com/help/app-store-connect/reference/app-information/app-information`
- `https://developer.apple.com/help/app-store-connect/manage-app-information/localize-app-information`
- `https://developer.apple.com/app-store/review/guidelines/`
- `https://developer.apple.com/help/app-store-connect/create-custom-product-pages/configure-multiple-product-page-versions`
- `https://developer.apple.com/help/app-store-connect/create-product-page-optimization-tests/run-a-test/`
- `https://developer.apple.com/help/app-store-connect-analytics/acquisition/product-page-optimization`
- `https://developer.apple.com/help/app-store-connect-analytics/acquisition/acquisition`
- `https://developer.apple.com/app-store/ratings-and-reviews/`
- `https://ads.apple.com/app-store/best-practices/keywords`

## When Not To Use This Workflow

- Generic website SEO/GEO/AEO without an Apple storefront: use the web search
  discoverability/SEO workflow.
- Product implementation with no naming, discovery, listing, localization, or
  launch implication: use normal product and code workflows.
- Independent App Review rejection-risk audit: use
  `apple-app-review-risk-audit.md`; load this workflow too only when the
  finding concerns ASO fields or conversion assets.
