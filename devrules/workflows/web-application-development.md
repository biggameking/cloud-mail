---
description: Build Web applications through selected project-native boundaries and optionally standardize or rehearse a reusable reference implementation.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Web Application Development Workflow

Use this workflow when starting a Web application, turning an existing Web app
into a reusable reference implementation, standardizing an admin/AI/data
platform, or extracting repeatable engineering practice for faster future
delivery. It owns the engineering coordinator; product readiness, visual
design, SEO, payments, provider operations, and Production release keep their
specialist owners.

## Mode Selection

Select exactly one mode from task intent:

| Mode | Use when | Default depth |
| --- | --- | --- |
| `Delivery` | Building or changing one real Web application, SaaS, admin platform, or AI/data system. This is the default. | Use only the affected boundaries below and the repository's existing artifacts and native checks. |
| `Reference` | The user explicitly asks to standardize, template, scaffold, modularize for reuse, extract a reference implementation, or prove a reusable starter. | Use the Phase 0-6 profile, reference briefs, reusable contracts, clean-target rehearsal, and learning classification. |

Starting a Web product does not by itself select `Reference`. Delivery does not
require a devrules brief, module manifest, clean-target rehearsal, learning
ledger, or conversion of the product into a template. Reference artifacts are
optional examples in Delivery mode.

When a request spans more than one macro development phase,
`product-development-lifecycle.md` owns the task boundary and continuation
handoff. Phase 0-6 is the specialist phase profile only in `Reference` mode;
Delivery follows the project-native lifecycle or the smallest applicable
generic phase profile.

## Independent Contract

**Inputs**

- product stage and stable user journeys;
- current or intended stack and deployment shape;
- module, identity/access, external-service, data, background-work, admin, and
  release requirements;
- current repository baseline, verification commands, and external-write
  boundaries.

**Delivery outputs**

- the requested product behavior through explicit project-native ownership;
- only the affected shell, access, gateway, data, durable-work, admin, or
  release contracts;
- focused project-native tests and checks proving those boundaries.

**Additional Reference outputs**

- one completed `templates/web/web-application-reference-brief.md`;
- one completed `templates/web/operations-control-plane-brief.md` when the
  application has privileged operations, support, moderation, configuration,
  diagnostics, recovery, or organization administration;
- a stable application shell and machine-readable module/capability contracts;
- independently testable feature packs with explicit dependency direction;
- local, environment, and post-release evidence contracts;
- an empty-directory or clean-target rehearsal for the reusable starter layer;
- a learning ledger that keeps project facts separate from reference code,
  repeatable tools, and shared rules.

**Failure states**

- a framework choice is presented as a universal devrules requirement;
- UI, business logic, data access, credentials, and provider calls collapse
  into one boundary;
- route hiding or client state substitutes for server-side authorization;
- browser code owns privileged credentials or provider authority;
- migration, storage, queue, or workflow state lacks idempotency and recovery;
- local tests are reported as target-environment or deployment proof;
- template extraction copies product names, secrets, URLs, or one-off business
  policy into shared defaults.

**Done**

Delivery is done when the requested behavior and affected boundaries pass the
project's native evidence without creating unused reference artifacts.
Reference is additionally done when the reusable boundary can be explained and
reproduced, each selected pack has relevant contracts and failure/recovery
evidence, a clean-target rehearsal passes, and reusable lessons have one
deliberate destination.

The phases below are the complete Reference profile. In Delivery mode, consult
only sections that resolve a current implementation decision; do not adopt the
phase numbering, artifacts, or acceptance rows as ceremony.

## Phase 0: Baseline And Selection

1. Record the baseline commit, existing dirty work, native commands, runtime
   boundaries, persistence authority, deployment targets, and known debt.
2. Inventory user-facing routes, admin surfaces, data domains, external
   services, background work, and operational capabilities.
3. Mark each candidate capability:
   - `required-now`;
   - `reference-pack`;
   - `project-only`;
   - `deferred`.
4. State phase acceptance before implementation. For multi-commit work, use the
   repository task-delta mechanism when available.
5. Protect stable behavior with focused contracts before structural extraction.

Do not redesign the product merely to make a cleaner template. The reference
implementation proves reusable boundaries through a real product, while
devrules retains only framework-independent completion and risk contracts.

## Phase 1: Application Shell And Module Manifest

Keep the application root thin and explicit:

- provider/bootstrap order;
- router and protected-route composition;
- top-level error and loading boundaries;
- notification/telemetry entry;
- module registration and lazy-loading policy.

Treat the operations console as the product control plane, not an attached CRUD
application. Each module owns one domain kernel containing state, policy, state
transitions, services, events, and data boundaries. It may contribute:

- a product projection with user-safe queries, commands, and journeys;
- an operator projection with permissioned diagnostics, configuration, review,
  recovery, and governance actions;
- infrastructure adapters behind domain-owned ports.

Both projections depend on the domain kernel. They do not call one another,
duplicate business policy, or directly own privileged database/provider
behavior. Product APIs are constrained projections of the same domain
capabilities, not a second business-logic authority.

In Reference mode, create one canonical module manifest for domain-kernel
owner, product/operator projections, route, navigation, access mode, feature
flags, lazy entry, and dependencies. In Delivery mode, use the repository's
existing module authority and do not create a manifest solely for this
workflow. When privileged operations need a resource/action/scope registry,
reuse or add the smallest project-native authority instead of maintaining
parallel lists.

Each module declares its owner, public contract, dependencies, data boundary,
access mode, tests, and removal/migration path. Product-specific module names
remain in the reference repository, not in shared rules.

## Phase 2: Operations Control Plane, Identity, And Access

In Reference mode, complete
`templates/web/operations-control-plane-brief.md`. In Delivery mode, consult
only the capabilities touched by the product and use an existing
project-native artifact when one exists; do not fill the template merely to
record `N/A`. The complete Reference selection is:

1. `control-plane-scope`;
2. `identity-access-entitlement`;
3. `resource-operations-workbench`;
4. `service-queue-operations`;
5. `analytics-observability`;
6. `risk-safety-compliance`;
7. `configuration-change-release`;
8. `data-lifecycle-resilience`.

Select optional packs only when the product requires them:
`ai-model-prompt`, `content-community`, `commerce-revenue`,
`workflow-integrations`, `growth-marketing`, or `marketplace-supply`. Agent
learning, corpora, and knowledge-base operations belong only to the optional AI
pack and are never a universal admin requirement.

Separate:

1. authentication and session recovery;
2. role/permission policy;
3. plan/entitlement/resource limits;
4. admin resource registration;
5. elevated mutations and audit evidence.

Loading, anonymous, authenticated, denied, expired, and failure states must be
observable. Route guards improve navigation but never replace database,
server-function, or provider-side enforcement. Deny-by-default is required for
unknown privileged actions.

Admin consoles should use resource/action/scope registries, shared
query/list/detail/bulk-result states, explicit allow/deny tests, mutation
confirmation where risk warrants, and actor/target/reason/request correlation
for elevated operations. Queue items define assignment, SLA, escalation,
notes, user notification, and closure. Configuration changes define draft,
preview, approval, rollout, effective version, rollback, and cache
invalidation.

## Phase 3: External Service And AI Gateway

Browser clients send intent and user-safe inputs to a server-owned gateway.
The gateway owns:

- authenticated caller and authorization checks;
- server-selected provider/model/operation configuration;
- secret references and provider credentials;
- schema validation and bounded payloads;
- rate, quota, timeout, cancellation, and cost policy;
- structured success/error envelopes and request IDs;
- low-sensitivity operational events.

For AI systems, add provider adapters and capability/config registries only
after the gateway boundary is sound. Do not expose raw provider credentials,
unbounded pass-through parameters, full prompts, private content, or complete
model outputs in logs.

Prompt/configuration lifecycle is a separate optional pack: immutable released
versions, draft review, activation/rollback, variable contracts, deterministic
resolution, cache invalidation, and actor/reason audit. Editing current text in
place is not a release history.

## Phase 4: Data, Edge, Storage, And Durable Work

Choose one authority for schema and generated client types. Validate migration
order, drift, ownership, indexes, constraints, and row/tenant isolation. A
generated type file is evidence only when its source and regeneration command
are explicit.

For a Web backend, select controls from the actual threat and deployment shape:

- enforce authentication and object/action authorization on the server; add
  cross-user or cross-tenant denial tests when isolation exists;
- for cookie sessions, address cookie flags, fixation/rotation, expiry, CSRF,
  and logout/revocation; configure CORS/origin policy explicitly rather than
  reflecting arbitrary callers;
- validate inputs and uploads at the native boundary, use parameterized data
  access, encode untrusted output, constrain redirects and outbound fetches,
  and apply request, rate, concurrency, and variable-cost limits where abuse is
  plausible;
- keep runtime/database identities least-privileged and secret references out
  of browser bundles, logs, analytics, generated reports, and error envelopes;
- prove migration replay and compatibility on a disposable or designated test
  database before a released-state change, with a recovery point and tested
  restore or forward-recovery path.

Managed authentication, an ORM, middleware, row-level security, a Web
application firewall, or provider defaults are layers, not end-to-end proof.
Verify the effective behavior that protects the real data and operation.

Edge/API boundaries use explicit authentication, authorization, origin policy,
request/body limits, schema validation, idempotency, structured envelopes, and
request correlation. Object storage additionally needs ownership, content/type
limits, checksums, key strategy, cleanup, orphan recovery, and signed-access
boundaries.

Durable jobs and workflows require:

- atomic create/claim transitions;
- idempotency keys;
- leases/heartbeats and bounded attempts;
- explicit retry classification;
- progress and next action;
- cooperative pause/resume checkpoints;
- stale-worker recovery;
- redacted operational events.

Do not use broad retries or best-effort cleanup to hide an unknown state
transition.

Privileged browser/admin surfaces never receive service-role credentials or a
hidden direct database/provider mutation path. Elevated actions use the same
server-owned domain policy as product commands, plus actor/target/reason/request
audit correlation, safe export/redaction, explicit partial-failure results, and
confirmation or re-authentication when consequence warrants it.

## Phase 5: Quality And Release Evidence

In Delivery mode, begin with
`node devrules/scripts/verification-plan.mjs --repo <repo> --json` or the
project equivalent. Use HMR/Fast Refresh, component preview, watch mode, a
focused request, or a disposable data service for the fastest truthful
feedback. Those lanes prove only the behavior they reach; escalate to affected
integration, build, browser, migration, security, or release checks when the
change boundary requires them. Do not run every route, browser, database path,
or release gate for a bounded change.

Declare machine-readable gates where the repository supports them:

- **fast local**: dependency integrity/security, static checks, contract
  registries;
- **full local**: fast gate, full tests, and production build;
- **environment**: exact target identity, migration replay, multi-user/tenant
  authorization, runtime behavior, secret references, critical-path smoke, and
  rollback/restore rehearsal;
- **post-release readback**: deployed commit/version, URL/health, affected
  journeys, observability, and rollback availability.

Evidence generation is read-only and stdout-only by default, records variable
names rather than values, rejects unknown evidence fields, and fails closed in
strict mode until clean commit, local gates, environment gates, rollback, and
deployment readback are explicitly passed.

Local verification never authorizes database apply, function deploy, account
mutation, payment, Production smoke, or another external write.

## Phase 6: Rehearsal And Learning

This phase is Reference-only. Delivery mode skips it.

Rehearse the reusable starter against a new empty or explicitly clean target:

1. dry-run and review the file plan;
2. require explicit apply;
3. generate the smallest shell/module/access/quality contracts;
4. run the generated target's own preflight;
5. clean temporary rehearsal state;
6. keep business modules and credentials out of the starter.

After every phase classify lessons:

- Route material browser, build, network, data, integration, and deployment
  failures through `debug-root-cause.md`. Search the project Debug library
  before changing code, record browser/runtime/environment applicability, and
  distill resolved or recurring cases into test, observability, architecture,
  automation, or shared-template candidates.

| Destination | Use when |
| --- | --- |
| `project` | product, account, provider, migration, or business fact |
| `reference-implementation` | stack-specific code/config reusable by the same project family |
| `skill` | parameterized tool execution or repeated artifact generation |
| `devrules` | framework-independent risk boundary or completion standard proven across contexts |

Promotion records the source scenario, counterexample, safety boundary,
verification, and rollback/exit condition. A useful-looking implementation is
not automatically a shared rule.

## Acceptance Matrix

Apply only rows belonging to the selected mode and affected boundary. Delivery
never needs to prove unused Reference packs.

| Boundary | Passing evidence |
| --- | --- |
| Baseline | exact starting commit, scope, native commands, and preserved work |
| Shell/modules | one authority, thin root, dependency direction, route/registry contracts |
| Control plane | shared domain kernels, product/operator projections, eight universal capability decisions, and selected optional packs |
| Access/admin | resource/action/scope registry plus allow/deny enforcement at every privileged boundary |
| Gateway/AI | server-owned credentials/policy, bounded input, safe errors, request correlation |
| Prompt lifecycle | immutable versions, activation/rollback, variable and audit contracts, or documented N/A |
| Data/operations | schema authority, isolation, idempotency, recovery, and low-sensitivity events |
| Quality | focused regression, relevant static/contract checks, full native gate, touched-file health |
| Environment/release | target identity, real environment checks, rollback, exact deployment readback |
| Rehearsal (`Reference` only) | clean-target generation passes its own gate without product secrets/facts |
| Learning (`Reference` only) | every lesson has one destination and unproven claims remain local/monitored |

Last updated: 2026-07-29
