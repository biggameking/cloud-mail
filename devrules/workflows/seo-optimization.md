---
description: Plan, implement, measure, and audit multi-engine SEO, AEO, and GEO for public Web products without scaled-content or reputation abuse.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# SEO/AEO/GEO Optimization Workflow

Use this workflow when a public website, Web app, SaaS product, documentation
surface, or content program needs search discovery, direct answers, or
trustworthy AI citations. It owns discoverability; it does not own product
positioning, payment, localization, or launch as a whole.

Engine behavior, ranking guidance, and answer-surface mechanics change faster
than this document. Treat named engine features and thresholds here as
time-sensitive claims: revalidate them against current provider documentation
before relying on them in a new engagement.

## Independent Contract

**Inputs**

- target market, language, audience, and primary job;
- query/search-intent evidence and target public routes;
- current rendering, canonical, indexing, content, and measurement state;
- product facts, authorship/evidence, and content operations capacity;
- available first-party search/analytics properties, crawl/render access, and
  provider/tool capabilities, authorization, cost, and mutation boundaries.

**Outputs**

- engine-market-page-family execution matrix;
- query-to-page/topic/business-fit map, internal-link change set, and
  time-sensitive new-term queue;
- technical crawl/index/render plan;
- content/evidence brief and schema decision;
- Google, Bing/IndexNow, and relevant regional-engine baselines and
  measurement plan;
- durable SEO execution brief with evidence, capability, audit-run, issue,
  approval, and recovery ledgers;
- stable GEO prompt/citation observation portfolio, with model/surface/time
  bindings and explicit comparability limits;
- verification report and rollback for page creation, migration, or removal.

**Failure states**

- important content is not present in indexable rendered HTML;
- canonical/locale/redirect/indexing signals conflict;
- pages exist primarily to manipulate ranking rather than help users;
- generated, translated, or hosted content lacks original value or topical fit;
- success is claimed from submission or a fixed indexing-time anecdote alone.

**Done**

Each target intent has a useful canonical page, engines can discover and render
it, claims are supportable, changes are measured by engine and market, and
page lifecycle/rollback is safe.

Use `devrules/templates/seo/seo-execution-brief.md` when the work spans several
engines, page families, tools, audit runs, or observation windows. A small
focused correction may keep equivalent evidence in the project's native issue
or change record.

When automation, several asynchronous runs, paid/provider actions, or
longitudinal GEO observations need machine-readable reconciliation, initialize
`devrules/templates/seo/seo-execution-record.template.json` and validate it
locally:

```bash
node devrules/scripts/seo-execution-audit.mjs --record <record.json> --json
```

The record complements the human brief; it does not replace product rationale,
content judgment, or raw provider artifacts. The audit is read-only and never
crawls, submits, spends credits, or calls a provider.

## Evidence And Tool Contract

Prefer evidence in this order unless the project records a reason to differ:

1. official engine/property data and inspection results;
2. product-owned analytics, conversions, support, and content facts;
3. repository crawl, rendered-HTML, browser, and production readback evidence;
4. third-party keyword, backlink, rank, and traffic estimates;
5. sampled generative-answer, brand-mention, and citation probes.

Lower tiers can identify opportunities but do not silently overrule stronger
first-party evidence. Every durable observation records source/provider,
surface/engine, market/language/device, checked-at time and observation window,
canonical page or page family, coverage/truncation, and relevant model/tool
version. Separate fact, inference, estimate, and unavailable evidence.

Before selecting a tool or provider, map the needed capability rather than
starting from a vendor endpoint:

| Capability | Candidate tool/provider | Effect and annotations (`readOnly`, `destructive`, `openWorld`, `paid`) | Auth/cost | Structured + human output, artifact, and deep link | Fallback/limitation |
| --- | --- | --- | --- | --- | --- |
| Crawl/render audit |  |  |  |  |  |
| Engine property/inspection |  |  |  |  |  |
| Query/rank/backlink research |  |  |  |  |  |
| Product analytics/conversion |  |  |  |  |  |
| Generative answer/citation observation |  |  |  |  |  |

Run free, read-only connectivity and schema checks before paid collection.
For a paid read, obtain a no-spend estimate where the provider supports it,
bind approval to an explicit cost ceiling, re-estimate immediately before the
call, and stop for renewed authority when the fresh estimate exceeds that
ceiling. Reconcile actual spend even when the run is partial or fails; a failed
result is not evidence that no credits were charged. Saved keyword lists,
projects, tracked prompts, submissions, page changes, and other provider or
product mutations require the authority appropriate to their actual effect; a
tool's availability does not grant it. Preserve provider-native structured
output, plus a concise human interpretation and a stable link or artifact
reference when available. Provider-specific adapters remain optional project
decisions.
Treat tool annotations as claims to verify against real behavior: a read tool
cannot hide provider writes, an externally mutating tool cannot claim
`readOnly`, destructive behavior must be explicit, and paid/open-world tools
retain their cost, network, privacy, and authority boundaries.

### Research Scope And Evidence Reuse

Define a research target before collection as one of: an exact URL, a bounded
path subtree, one host, or a host plus its subdomains. Normalize and validate
the target without embedded credentials, preserve meaningful path case, and
make query/canonical handling explicit. A subtree uses path-segment boundaries:
`/blog` does not include `/blogging`. Provider results must be post-filtered to
the approved normalized scope because a provider request parameter is not proof
that every returned row stayed inside it.

Bind reusable evidence to the normalized scope, provider/source, operation,
market, language, device, date/window, and relevant tool/model version. Before
paid or repeated research, inspect prior evidence and reuse it only when those
bindings still match the current decision and its freshness need. There is no
universal 30-day reuse rule: volatile rankings may expire quickly, while stable
repository or product facts may remain applicable longer. Record why evidence
was reused or refreshed.

## Definitions

| Type | Goal |
| --- | --- |
| SEO | Improve discovery, crawling, indexing, ranking, snippets, and qualified visits. |
| AEO | Make a page's useful answers explicit, structured, and extractable. |
| GEO | Make claims and explanations specific, trustworthy, attributable, and citeable by generative systems. |

GEO is not a replacement for SEO. Strong technical access, topical relevance,
clear answers, evidence, and authority usually support both.

## Phase 1: Intent And Opportunity

For each market:

- define user job, funnel stage, query family, language/locale, and page owner;
- select Google, Bing, and any relevant regional engine as separate production
  surfaces; for an overseas public Web product, mark Google or Bing `N/A` only
  with market or product evidence;
- collect search suggestions, query tools, Search Console/Bing Webmaster data,
  support questions, competitor pages, related sites, and real user language;
- distinguish navigational, informational, comparison, transactional, support,
  and integration intent;
- map one canonical page to a coherent intent instead of targeting a page-count
  quota;
- record demand evidence, confidence, business value, content cost, and stop
  condition.

Third-party traffic estimates and conference case studies are directional.
Do not infer exact orders from checkout referrals or adopt one site's
conversion/indexing times as universal thresholds.

### Query Clustering, Competitor Classes, And Local Search

Cluster queries primarily by intent and overlap among ranking pages. Lexical
similarity may propose a candidate cluster but cannot prove that one page should
own it. Use first-party query-to-page evidence to detect several canonical pages
competing for the same intent; distinguish true cannibalization from legitimate
different-intent pages that happen to share words.

Classify discovered competitors before using them as product evidence: direct
product/business competitors, publishers or media, directories/aggregators,
communities, documentation/reference sites, and local listings can rank for the
same query for different reasons. Keep SEO competitors distinct from business
competitors, and keep organic results distinct from maps/local-pack surfaces.

For local search, bind observations to a stable listing/entity identity,
location or service area, coordinates when relevant, market/language, device,
and observed surface. Audit public category, claimed/verification state, hours,
reviews, profile completeness, landing-page consistency, and local organic
visibility without treating any provider-specific grid size or place identifier
as universal. Grid collection cost scales with sampled points, so estimate and
authorize the actual grid. Never recommend fake reviews, review gating,
keyword-stuffed business names, or fabricated locations.

## Phase 2: Technical Foundation

Audit:

- stable HTTPS URL, status code, canonical, redirects, trailing/query policy;
- robots directives, `robots.txt`, XML sitemap, crawl traps, pagination, and
  deleted/migrated URL handling;
- unique title, useful description, headings, link text, image alternate text,
  Open Graph/social metadata, and visible content;
- server/static rendering or an engine-tested JavaScript rendering path;
- structured data that exactly matches visible content and current engine
  eligibility;
- internal links from relevant indexed pages, breadcrumbs, orphan pages, and
  navigation depth;
- `hreflang`, locale URL strategy, language/country targets, and fallback for
  multilingual sites;
- mobile usability, accessibility, security, and real-user Core Web Vitals.

For Largest Contentful Paint, the current Web Vitals reference classifies
`<= 2.5s` at the 75th percentile, segmented by mobile and desktop, as good.
Treat this as a current external threshold to re-check—not a permanent
devrules constant. Diagnose TTFB, resource delay/duration, and render delay
instead of optimizing a score blindly.

### Repeatable Technical Audit Protocol

Bind every non-trivial audit to a run ID, source/candidate identity, target
origin, scope rules, page budget, rendering lane, tool/version, and timestamps.
Add a stable reconciliation key and retry policy so a resumed task can inspect
provider/artifact state before acting.
Use explicit lifecycle states such as `queued`, `running`, `completed`,
`partial`, `failed`, `blocked`, and `N/A`. Preserve valid phase and page results
when a later phase fails; never report a partial run as complete.

Keep transport/access outcomes distinct from SEO findings. A timeout, robots
block, authentication boundary, unsupported rendering path, safe-URL rejection,
or provider failure is `blocked`, `failed`, or `unverified`, not evidence that
the page has the SEO defect being tested. Crawlers must enforce the selected
origin and protocol policy, private-network/credential boundary, redirects,
robots policy, rate/page limits, cancellation, and safe recovery behavior.

Normalize actionable findings without erasing provider detail:

| Field | Contract |
| --- | --- |
| Identity | Stable issue key/type plus audit run and check source. |
| Evidence | Observed value, expected/project source, affected canonical URLs, and sample/coverage. |
| Assessment | Contextual severity, confidence, user/search impact, and false-positive caveat. |
| Action | Concrete remediation, owner, dependency, and mutation/rollback boundary. |
| Verification | Recheck method, result, timestamp, and residual limitation. |

Character counts, word counts, response times, link depth, and similar values
are diagnostics. A project may adopt a current provider requirement or an
evidence-backed budget, but devrules does not turn a tool's default thresholds
into universal pass/fail gates.

## Phase 3: Multi-Engine Discovery

Create and maintain this project-owned execution matrix:

| Engine | Market/language | Site ownership | Sitemap/discovery | Inspection/diagnostics | Baseline and outcome metrics | Owner/status |
| --- | --- | --- | --- | --- | --- | --- |
| Google |  |  |  |  |  |  |
| Bing |  |  |  |  |  |  |
| Relevant regional engine |  |  |  |  |  |  |

Google and Bing are separate production surfaces, not interchangeable examples.
Measure and diagnose them separately:

- Google Search Console and URL inspection where available;
- Bing Webmaster Tools ownership, URL inspection, Site Scan,
  recommendations, sitemap coverage, and IndexNow where applicable;
- relevant regional engines and privacy search surfaces based on actual market.

IndexNow is a change notification, not indexing or ranking proof. Submit only
owned canonical URLs after add/update/delete events, protect the ownership key,
respect response/rate limits, and distinguish `submitted`, `discovered`,
`crawled`, `indexed`, `impressions`, and qualified visits in engine evidence.

Do not abandon one engine because another is slow, and do not report submission
success as organic traffic. New-site channel choice is a measured project
experiment.

## Phase 4: People-First Content And Topic Fit

Maintain a compact content map:

`business capability -> user job -> query/topic cluster -> canonical page or
page family -> supporting pages -> internal-link path`

Every page should:

- answer the stated intent early and completely;
- add original product knowledge, examples, testing, data, comparison,
  methodology, or analysis;
- identify author/organization, dates, sources, limitations, and update policy
  when relevant;
- use headings, steps, definitions, tables, FAQs, and media only when they help
  the user;
- remain accurate and useful to a visitor who arrives directly;
- stay topically aligned with the site's primary purpose and expertise.

Use internal links as an owned discovery and topic-relationship system:

- find orphan, weakly connected, newly published, and important unindexed
  pages;
- link from relevant useful pages with descriptive, non-repetitive anchors;
- keep navigation, breadcrumbs, related content, and contextual links coherent;
- record the source and target page, user rationale, intended query/topic, and
  post-change crawl/index/engagement result;
- diagnose content, canonical, crawl, and quality problems rather than adding
  irrelevant links merely to force indexing.

Maintain a time-sensitive new-term lane for new models, formats, product
integrations, standards, and user language:

- record discovery source/time, product relevance, intent, evidence, owner, and
  useful page decision;
- publish only when the product can add accurate original value;
- observe each selected engine separately;
- refresh, merge, redirect, or retire the page when terminology or product
  relevance changes.

Speed is an opportunity variable, not permission to publish thin definitions
or unrelated trending content.

AI may research, structure, draft, classify, or translate. The project still
owns accuracy, originality, usefulness, disclosure where appropriate, review,
and maintenance. Generating many pages without added user value is scaled
content abuse regardless of whether AI, templates, humans, or scraping created
them.

Hosted third-party content, unrelated trending topics, parasite pages, fake
tools, copied/rephrased articles, repetitive anchors, paid-link manipulation,
fake communities, and sockpuppet promotion are not accepted growth tactics.

### External Discovery Placements And Directory Submissions

Treat a public product profile or directory listing as a discovery and
qualified-referral action, never as a backlink-volume or ranking-credit
shortcut. Before form work, record a per-target placement quality gate covering
audience relevance, genuine discovery value, editorial or platform governance,
paid or ranking-link offers, directory-network quality, terms compatibility,
and reciprocal-link requirements. The gate passes only when relevance and
discovery value pass, governance and network quality are acceptable, any paid
placement is qualified, the selected manual or automated execution mode follows
the site's terms, and no reciprocal modification is required. Unknown or
failed dimensions do not authorize form work.

For an approved or attempted `submission`, bind the external action to the
exact scoped authorization receipt, idempotency key, attempt ID, and action
time. The execution record validates the receipt reference and preserves the
result evidence; the owning authorization gate still proves that the receipt
covered the target and action at that time. Do not create a second authorization
matrix inside SEO records.

Keep action execution separate from placement outcome. A submitted form may be
pending verification, published, failed, or `outcome_unknown`. Never replay an
unknown final action: reconcile the provider or account backend, mailbox, and
public page first, preserve evidence for each applicable check, and schedule a
future review when the result remains inconclusive. A published placement
records its public URL, actual anchor and href, `rel` tokens, relationship,
check time, and evidence. Paid or incentivized links require observed
`nofollow` or `sponsored`; reciprocal relationships are not acceptable
placements.

## Phase 5: Programmatic And Multilingual Pages

Programmatic creation requires:

- one evidenced intent and unique value contract per page family;
- a canonical data source and validation for empty, duplicate, thin, or unsafe
  combinations;
- representative pilot pages and index/engagement review before scaling;
- content QA, rate/budget limits, monitoring, and an owner;
- explicit update, merge, redirect, `404/410`, sitemap, internal-link, and
  rollback behavior.

Never bulk-delete indexed pages without preserving URL and crawler behavior.
Weak source content multiplied across locales remains weak; translate only
after the source page passes quality and relevance review. Use the i18n
workflow for locale implementation and QA.

## Phase 6: AEO And GEO

Improve answerability and citation readiness by:

- placing a concise direct answer near the relevant heading;
- defining entities, terms, assumptions, inputs, outputs, and limitations;
- showing reproducible steps, examples, comparisons, and primary evidence;
- linking claims to authoritative sources and differentiating fact from
  inference;
- publishing stable organization, author, product, documentation, and support
  identities;
- keeping facts consistent across page content, metadata, schema, feeds, and
  product behavior;
- measuring actual referrals, citations, branded/non-branded queries, and
  assisted conversions where observable.

Do not create invisible “LLM-only” claims or schema that users cannot see.
Do not require `llms.txt`, special “AI schema”, artificial content chunking, or
other generative-search markup unless a selected service publishes a current,
applicable contract and the visible user experience remains truthful.

Maintain a stable prompt portfolio for directional GEO observation. Bind each
prompt to user job, intent, market, language, answer surface, model/version,
location/device when relevant, and checked-at time. Record brand/entity mention,
cited URL/domain, citation placement, supported/unsupported answer facts,
fan-out or reformulated queries when observable, refusal/failure, and raw
evidence reference. Results from changing models, prompts, surfaces, or dates
are separate samples, not a continuous rank series. Never create a page for
every observed fan-out query; consolidate around useful canonical intents.

Where an engine exposes first-party generative-search reporting, use it as the
primary outcome source for that engine. Sampled prompt tools remain diagnostic
because personalization, model changes, geography, retrieval variation, and
limited coverage constrain reproducibility.

## Phase 7: First-Party Opportunity Join

Join pre-click engine evidence with post-click product behavior before
prioritizing changes. Typical inputs include query/page impressions, clicks,
position or visibility, landing sessions, engagement, activation, conversion,
and retained value. Record property/view, date range, timezone, market/device,
canonical normalization, attribution model, row limits, anonymization, and
missing coverage before joining.

The project owns prioritization formulas and weights. Do not encode one tool's
rank ranges, traffic potential, difficulty score, or conversion weighting as a
universal opportunity formula. Preserve unmatched rows and explain whether the
gap comes from canonical mismatch, privacy thresholds, sampling, truncation,
tracking loss, or genuinely absent activity.

## Phase 8: Validation And Measurement

Before completion:

- complete the engine-market-page-family matrix and record justified `N/A`
  decisions;
- inspect status, canonical, robots, sitemap, locale alternates, metadata,
  structured data, internal links, and rendered HTML;
- run native tests/build plus a browser smoke test for representative routes;
- validate field and lab performance without conflating them;
- inspect Google and Bing ownership/index coverage where authorized;
- record baseline and post-change impressions, clicks, qualified visits,
  activation/conversion, citations/referrals, index coverage, and errors by
  engine, market, page family, and device;
- verify that representative important pages have relevant inbound internal
  links and that no approved page family is unintentionally orphaned;
- sample the topic/business-fit map and the new-term queue for unrelated,
  obsolete, duplicate, or unsupported pages;
- sample generated and translated families for duplicate/thin/incorrect pages;
- verify removed/migrated URLs and sitemap/internal-link cleanup;
- define an observation window and do not call a change proven immediately.
- when a machine-readable execution record was selected, run
  `seo-execution-audit.mjs` and preserve its exact record identity with the
  verification evidence.

For asynchronous or paid runs, record the resumable run ID and the last valid
phase. Reconcile stale `queued`/`running` state against provider and artifact
evidence before retrying. Resume an idempotent local phase where supported;
do not automatically replay paid calls, submissions, or mutations. A watchdog
may mark stale work `partial`, `failed`, or `blocked`, but cannot manufacture
missing results or silently broaden crawl scope.

Prefer a provider- or server-native wait/long-poll operation that returns on a
state or progress change, terminal result, or bounded wait expiry. Keep
unchanged polling outside model history and surface only state changes and the
latest resumable identity. A wait expiry leaves the run queued or running; it
is not itself a provider failure. When no wait primitive exists, use bounded
orchestrator polling with backoff and the same reconciliation key rather than
model-driven spin polling. Do not encode one provider's interval or timeout as
a universal constant.

“Indexed within ten minutes” may be a diagnostic observation, but it is not a
quality gate. One or two days without indexing may justify diagnosis; it does
not automatically justify rewrite or deletion.

## Content Brief

```markdown
# Page or family

## Market, audience, and job

## Evidence and primary intent

## Canonical query-to-page decision

## Topic/business fit and page cluster

## Original value and source facts

## Structure and direct answer

## Metadata, schema, planned internal-link changes, and locale alternates

## New-term timing, update, merge, and retirement decision

## Engine-market-page-family matrix and Google/Bing/IndexNow measurement

## Capability map, evidence ledger, audit runs, issues, and approvals

## First-party opportunity join and unmatched-row limitations

## GEO prompt portfolio, citation observations, and comparability boundary

## Quality, update, removal, and rollback owner
```

## Current Primary References

Re-check current official guidance during implementation:

- <https://developers.google.com/search/docs/fundamentals/creating-helpful-content>
- <https://developers.google.com/search/docs/fundamentals/using-gen-ai-content>
- <https://developers.google.com/search/docs/appearance/ai-features>
- <https://developers.google.com/search/docs/monitor-debug/google-analytics-search-console>
- <https://developers.google.com/search/docs/essentials/spam-policies>
- <https://web.dev/articles/lcp>
- <https://blogs.bing.com/webmaster/June-2025/Start-Using-Bing-Webmaster-Tools-to-Improve-Your-Site-Visibility>
- <https://www.indexnow.org/documentation>

Last updated: 2026-08-20
