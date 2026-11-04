---
description: Phase profiles for the product-development lifecycle — product family and surface shape, profile resolution, specialist examples, Apple beta entry, and the generic 5+1 phases.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Product Lifecycle Phase Profiles

Read this companion of `product-development-lifecycle.md` only when resolving,
freezing, or executing a phase profile. The lifecycle workflow keeps initiative
continuity, goal calibration, handoff, acceptance and recovery.

## Resolve Product Family And Surface Shape

Classify the initiative before selecting a phase profile. Do not treat every
implementation-backed experience as one generic “product”:

| Family or shape | Primary authority | Required distinction |
| --- | --- | --- |
| Game | `$plan-game-production` owns canonical planning, state, work-package, gate, and artifact-maturity authority; `$run-game-production` durably projects and operates accepted packages without accepting them; `$develop-game` executes one accepted bounded package; `$integrate-game-production-tools` governs reusable external production capabilities. Use the repository's game authorities, `game-development.md`, and `game-production-runtime.md`. | Player-visible outcomes, player loop, playable evidence, content/assets, balance, saves, stage gates, and playtests lead. Enabling/risk/maintenance work names an integration checkpoint and cannot masquerade as product progress. Desktop, mobile, Web, console, and XR are target platforms, not substitutes for the game-production model. |
| Desktop product | Project milestones plus desktop/platform architecture, packaging, input, windowing, local-data, and update workflows. | Mouse/keyboard, window lifecycle, filesystem/local services, installers, and desktop conventions are first-class. |
| Native mobile product | Project milestones plus the applicable iOS and/or Android workflow. | Touch, constrained viewport, lifecycle, permissions, offline behavior, device verification, signing, and store delivery are first-class and platform-specific. |
| Web product | Project milestones plus Web architecture, responsive/browser evidence, deployment, and Web security/performance workflows. | URL/navigation, browser/runtime compatibility, responsive IA, network failure, accessibility, and deployability are first-class. |
| WeChat Mini Program | Project milestones plus `wechat-mini-program-development.md`. | Package boundaries, DevTools/real-device feedback, platform APIs, privacy, and Mini Program release constraints are first-class. |
| Multi-platform product | `multi-platform-product-development.md` plus each destination's specialist workflow. | Share product capability and domain contracts deliberately; do not flatten platform-native interaction, packaging, or evidence into one lowest-common-denominator UI. |

If evidence does not establish the family or destination, inspect the existing
code, manifests, build files, and authoritative docs. Ask only when the missing
choice would materially change product scope or architecture.

## Resolve The Phase Profile

Use the first available authority:

1. **Project-native profile:** Approved PRD, execution plan, milestone map,
   stage-gate document, release train, or another repository source of truth.
2. **Specialist devrules profile:** A domain workflow with an explicit phase
   model, such as Web Phase 0-6 or project-defined game stage gates.
3. **Generic 5+1 fallback:** The portable phases below when neither higher
   authority defines usable development stages.

Do not rename or flatten a clear project-native profile merely to match the
generic vocabulary. A project-native document is the first source to inspect,
not permission to obey it after its assumptions have become unreasonable or
incompatible with another active source. Record the chosen source, stage IDs,
grouping, and evidence for every boundary. When a PRD, execution plan, visual
or design authority, architecture source, acceptance source, or current product
behavior materially disagrees, apply the core-source coherence gate in
`product-architecture-review.md` before dependent planning or implementation.
Resolve evidence-backed defects inside the initiative anchor autonomously;
escalate only a material product choice or protected decision. Safe read-only
audit and unaffected reversible work may continue while a material choice
waits.

### Specialist Profile Examples

| Product family | Preferred phase profile |
| --- | --- |
| Web application, SaaS, admin, or AI/data Web system | In ordinary `Delivery` mode, prefer the project-native profile or the smallest applicable generic phases. Only explicit reusable-template, starter, scaffold, standardization, or reference-extraction work uses `web-application-development.md` Phase 0-6; a moderate Reference initiative may group outcome checkpoints as Web-A = 0-1, Web-B = 2, Web-C = 3-4, Web-D = 5, and Web-E = 6. |
| Game | Use the project's completed `templates/game/core/stage-gates.md` and the applicable preproduction, prototype/playtest, production, asset/data/save, QA/performance/export, and retrospective workflows. Map generic product concerns into those stages once; do not create a parallel P0-P5 state ledger. Labels such as prototype, vertical slice, alpha, or beta have no boundary without local entry and exit evidence. |
| Apple, mobile, or desktop application | Prefer project milestones and applicable architecture, design, platform, packaging, store, and release workflows. A standalone repository-wide code audit uses `full-repository-audit.md`, normally inside P4 or as an audit-only initiative. A store-launch workflow is a release specialist and does not retroactively define all product-development phases. |
| Website or landing page | Prefer the approved product/design brief and project execution plan; otherwise use the generic profile with foundation, primary conversion journey, integrations, and release evidence sized to the product. |
| Backend, API, package, or developer tool | Prefer repository milestones; otherwise use the generic profile while marking genuinely inapplicable product-surface evidence as `N/A` with a reason. |

These groupings are advisory sizing defaults. Never combine phases only to
reduce bookkeeping, and never split a coherent small phase only to create more
checkpoints or handoffs.

### Apple Beta Entry Boundary

Before Beta Entry, map the current project milestone/acceptance criterion to
`docs/apple-verification-stages.md`; do not create another phase ledger.
PRD/foundation work uses source, build and focused logic evidence. Operable core
journeys normally use Simulator. A core Demo that works may enter a bounded
device window before the entire long-term product scope is complete; named
hardware feasibility/device defects or a user-requested demonstration may need
an earlier focused exception. Connected hardware alone never establishes need.

Physical-device testing and TestFlight distribution are separate dimensions.
Late milestones do not make every local edit a device/full-suite/upload task.
Unavailable phones defer only affected checks; retain their missing evidence
while independent work continues. Neither Simulator success nor development
XCTest proves the actual TestFlight candidate.

For an Apple application, finishing the development profile does not mean the
App Store launch workflow has started. The first Internal TestFlight Build is a
`Beta Entry Candidate`, not a formal release candidate. Keep the following
owners and transitions distinct:

| Transition | Active owner | Required output | Must not start |
| --- | --- | --- | --- |
| Product development -> Beta entry | This lifecycle plus the project-native phase profile | Accepted Beta Entry Gate | TestFlight packaging, upload, store materials, or Apple Launch |
| Beta entry -> TestFlight iteration | `apple-testflight-release-control.md` | Exact Build registry, distribution readback, device QA, and defect loop | Full launch, App Review submission, or public release |
| Beta complete -> audit and freeze | `full-repository-audit.md`, then candidate-stage `apple-app-review-risk-audit.md` | Independent current receipts bound to the audit-clean source | App Store Connect writes or launch execution |
| Audit-clean exact Build -> formal candidate | `apple-testflight-release-control.md` | User-selected exact release candidate after current TestFlight/device proof | Submission or release |
| Formal candidate -> launch | `apple-app-store-launch.md` | Materials, provider assembly, submission, release, and live readback under their retained gates | Re-running current specialist audits |

The Beta Entry Gate passes only when all of the following are evidenced for the
approved beta scope:

- the planned core capability/module matrix is complete; a launchable shell,
  prototype, demo, placeholder, or mostly mocked journey is insufficient;
- every primary user journey completes end to end with its required local data,
  offline, error, recovery, and upgrade behavior;
- applicable Free/paid boundaries, StoreKit/commerce behavior, sync/cloud
  behavior, permissions, privacy, and account/data isolation are implemented in
  the local or Development/Sandbox lane selected for the beta;
- project-native focused tests, integrated checks, local build, and archive
  preflight pass, with zero open P0/P1 defects or equivalent release-blocking
  data-loss, privacy, security, billing, or cross-account risks;
- version/build/source identity and the intended Internal TestFlight lane are
  explicit; and
- the user has explicitly authorized the first exact TestFlight upload. That
  upload approval remains build-specific and does not authorize later Builds.

Store posters, listing metadata, App Store Connect assembly, Production
deployment, full-repository audit, App Review submission, and public release
are not Beta Entry evidence. Ordinary architecture, testing, security,
privacy, accessibility, and policy-baseline work still begins with the behavior
it protects; this boundary postpones the final comprehensive audit and release
work, not basic engineering discipline.

During TestFlight iteration, use Build 1..N under one marketing version as
needed. When the user declares the beta functionally and visually stable,
close the beta loop and hand the current source to the local audit/freeze
stage. Audit corrections that change product inputs require a new exact
TestFlight Build and affected device QA. They do not reopen unchanged evidence.
Only after those receipts and the audit-clean Build are current may the user
promote a formal release candidate and enter Apple Launch.

App Review research, ASO, legal inventories, and stable material preparation
may run while final code audit or bounded corrections continue only when the
user explicitly requests the parallel-preparation lane. The default Apple
lifecycle waits for audit/freeze and a formal candidate before store creative
or listing production begins. In either lane, close the
full-repository audit receipt before promoting the exact TestFlight candidate,
accepting its physical-device proof, or entering submission/public-release
work. Those specialist activities are not more numbered phases of the code
audit. At a material scope or authority transition, prefer a compact
receipt-backed handoff or explicit goal replacement.

For a new Apple repository, `devrules apple project init --repo <repo> --apply`
creates a non-destructive documentation skeleton for PRD, execution plan,
acceptance, audit, TestFlight, ASO, and release candidates. Add
`--with-design-materials` only when the project has design authority to store.
Existing project-owned files are never overwritten.

## Generic 5+1 Development Profile

Use this fallback as actual development phases, not as a claim that all
products follow a waterfall. Product discovery and delivery may overlap;
repository authority, product ownership, and the initiative roadmap remain
continuous across same-task work, context compaction, and handoffs.

### P0 - Audit And Execution Plan

**Purpose:** Establish what exists, what the product must achieve, and which
evidence-backed development sequence is safe.

**Recommended practice**

- Read the authoritative product, design, architecture, code, test, data,
  deployment, and operational sources; compare documents with current behavior.
- Reconcile unreasonable assumptions, stale clauses, incompatible dependencies,
  and cross-document conflicts at the highest affected product layer before
  turning them into the execution plan.
- Record the baseline commit and worktree state, native commands, product
  journeys, capability inventory, dependencies, debt, and external authorities.
- Resolve product and architecture decisions only to the depth required by
  their risk; make assumptions explicit, reversible, owned, and reviewable.
- Apply the boundary-led execution planning in
  `rules/architecture-governance.md`: group the current phase by outcome,
  responsibility, dependency direction, and acceptance evidence rather than by
  PRD sections, screens, technical layers, or anticipated files.
- Shape a bounded initiative roadmap with phase outcomes, non-goals, appetite,
  dependencies, highest risks, work packages, and measurable exit evidence.
- When the user asks for a PRD-to-plan package (execution plan, design
  materials, traceability, handoff) from an Approved PRD, the explicit-only
  `prd-to-development` Skill produces it; this phase still owns the exit
  evidence below.
- Use a time-boxed prototype or technical probe only when it is the smallest
  credible way to retire a blocking uncertainty; do not let probe code silently
  become production architecture.

**Exit evidence**

- Source-of-truth and baseline map.
- Approved outcome, scope, non-goals, constraints, and decision owners.
- Resolved phase profile and cross-phase roadmap.
- No unresolved core-source conflict controls the first implementation phase;
  any bounded reversible assumption is explicit and recoverable.
- Risk/dependency map and explicit external-authority boundaries.
- A ready Phase Goal Card for the first implementation phase.

### Reconcile Inherited Plans Before Freezing A Phase

Project adaptation includes checking whether the existing plan can advance the
actual product. Do not preserve an unreasonable prerequisite merely because it
appears in a PRD, old roadmap, generated work package, or copied template.
Inside an authorized adaptation/development task, update the existing plan and
affected project truth through their owner; a read-only assessment reports the
same concrete corrections without applying them.

For each proposed stopping condition, establish its source, current outcome,
actual dependency, applicable stage, strongest available verification method,
and disposition. Keep this in the existing plan or gate matrix, not a second
ledger. Apply `goal-first-autonomous-continuation.md`:

- Keep explicit current user outcomes and applicable safety/platform boundaries.
  Do not reinterpret a user-requested human study as an automated test.
- Correct inherited Agent/template requirements that demand human testing,
  formal approval, unavailable external material, polished assets, or release
  evidence before the product needed for that evidence exists. Retain the
  underlying question at the stage where it becomes testable; record the old
  requirement, correction and reason without marking missing evidence passed.
- Separate functional runtime verification, optional subjective feedback and
  final distribution evidence. Use the installed simulator/emulator, desktop
  app, browser, engine or API tools for the current observable behavior. A
  real-device-only capability limits its own claim, not all implementation.
- Recover missing information from authorized project sources and bounded
  read-only probes. Use a reversible in-scope assumption or an explicitly
  bounded fixture when the development contract permits; retain unverified
  integration claims. Ask only when the missing fact actually controls a
  material choice or protected action and cannot be resolved this way.
- If a product has no runnable loop, make the next increment a narrow real
  journey: entry, action, meaningful feedback/result, and recovery or repeat.
  For a game, include playable input, rules, feedback, one representative
  scenario, an outcome and restart. A technical scaffold or receipts alone
  cannot satisfy that product increment.
- Admit a separate technical probe only for a concrete uncertainty preventing
  that loop. Name the decision it resolves and the same-phase integration
  checkpoint; once resolved, return to the playable/user journey. Avoid a chain
  of prerequisite prototypes with no integrated result.
- Interleave foundation and core-loop work where dependencies allow. Generic
  P1/P2 labels do not require separate approvals, full subsystem completion,
  or a new task before the first vertical slice can run.

When a correction stays within the approved product direction and preserves
required outcomes, apply it and continue without another planning sign-off.
Prepare concrete alternatives for genuinely incompatible product directions,
feature scopes or material interaction choices, then ask the smallest question
while independent work proceeds. Human feedback may refine a working result;
its absence cannot silently become the prerequisite for building that result.

### P1 - Product Foundation And Experience Framework

**Purpose:** Create the stable product, experience, and technical foundation
needed for vertical feature delivery.

**Recommended practice**

- Establish the applicable product/IA baseline, design authority, application
  shell, module boundaries, data/contracts, configuration, and native quality
  commands.
- When the approved foundation includes a new or materially redesigned logo or
  app icon, route that bounded brand work through
  `logo-app-icon-generation.md`. Select its native IP-mascot profile only when
  product truth calls for a personified mascot; treat any external helper as a
  candidate adapter, not as the brand, approval, or provenance authority.
- Keep roots thin, dependencies directed, and one authority for each durable
  contract; separate UI, domain logic, data access, and external adapters.
- Build the smallest representative path that proves the foundation integrates;
  avoid broad feature implementation or speculative framework layers.
- Add focused tests for foundation contracts and denial/recovery behavior
  proportionate to risk.

**Exit evidence**

- Product, design, architecture, and data authorities are explicit or
  legitimately `N/A`.
- Any in-scope new brand master has an accepted concept, one generated-master
  lineage, target-context QA, and project-owned usage authority; otherwise the
  logo work remains an explicit non-blocking follow-up rather than false
  foundation evidence.
- The real application/package starts or builds through its native path.
- One representative path proves the selected boundaries integrate.
- Foundation checks pass and the core-loop phase can start without inventing
  structural decisions.

### P2 - Core Functionality And Minimum Viable Loop

At the first operable representative journey, and before expansion, apply
`product-experience-review.md`. A fresh independent observer uses the real
product entry before seeing implementation explanations; criterion validity
and actual compliance are reviewed separately. Carry observed failures into
the next work decision, retain independent work, and reobserve repaired flows.
Repeated technical preparation without a user-outcome gain triggers a direction
review even when its hypotheses or candidate labels keep changing.

**Purpose:** Deliver the smallest end-to-end product increment that realizes
the primary user or operator outcome.

**Recommended practice**

- Work in thin vertical slices that include the real UI/API, domain behavior,
  persistence, permissions, and recovery needed by the primary journey.
- Prioritize outcome and feedback over component or layer completion.
- Exercise representative content and success, empty, loading, denied, error,
  interruption, and recovery states that can change the outcome.
- Keep secondary modules, optional integrations, and polish outside the phase
  unless they are required to prove the core loop.

**Exit evidence**

- The primary journey works end to end in the declared representative
  environment.
- Core acceptance checks and affected security/data/recovery contracts pass.
- Remaining mocks, limitations, and deferred behavior are explicit and do not
  invalidate the claimed loop.
- Evidence supports proceeding to expansion rather than merely showing that
  code was written.

### P3 - Business Expansion And External Integrations

**Purpose:** Add secondary business modules, operational capabilities, content
  breadth, and external services around the accepted core loop.

**Recommended practice**

- Deliver independently testable work packages in dependency order and keep
  business policy behind one domain authority.
- Integrate providers through explicit ports/gateways with bounded inputs,
  authorization, secret references, idempotency, observability, and failure
  classification.
- Include administration, support, migration, compatibility, background work,
  analytics, localization, payment, or platform capabilities only when selected
  by the product.
- Verify denial, partial failure, retry/reconciliation, rollback, and data
  lifecycle behavior for each affected boundary.

**Exit evidence**

- Selected modules and integrations satisfy their own acceptance contracts.
- Permission, data, provider, migration, failure, and recovery evidence is
  current.
- The complete in-scope product journeys are integrated without parallel
  business-rule authorities.
- Deferred packs and known operational gaps are explicit.

### P4 - System Hardening And Release Readiness

**Purpose:** Turn the integrated product into an exact, reviewable release
candidate.

**Recommended practice**

- Run focused and full native checks, production builds, integration and
  compatibility tests, and representative end-to-end journeys.
- Close release-relevant correctness, accessibility, performance, security,
  privacy, localization, content, support, backup/restore, and observability
  evidence.
- Freeze or identify the candidate, reconcile migrations and mixed-version
  behavior, and rehearse rollback or forward recovery.
- Triage defects by user and operational consequence; record accepted known
  limitations instead of hiding or endlessly polishing them.
- For an Apple candidate, close product acceptance, full-repository audit, App
  Review risk, and ASO as independent evidence boundaries; then bind the exact
  TestFlight Build and physical-device receipt. Let
  `apple-app-store-launch.md` aggregate those receipts instead of repeating
  their work.

**Exit evidence**

- One exact release candidate maps to a commit/version and approved scope.
- Applicable local, build, environment, migration, recovery, and release gates
  pass with fresh evidence.
- Known limitations have owners and an explicit release decision.
- Deployment inputs, monitoring, rollback, and post-release readback are ready.

### P5 - Release, Operate, And Learn

**Purpose:** Deliver the approved candidate safely, verify real-world behavior,
and feed evidence into the next product decision.

This phase is optional when deployment or operation is outside the initiative.
Its environment mutation has different authority and evidence from local
release readiness. When P5 follows an accepted P4 inside a cross-phase
initiative, it starts through the normal fresh-task lifecycle handoff; a
standalone bounded P5 request may remain one task under its own explicit
authority.

**Recommended practice**

- Reconfirm target, account, candidate identity, authority, migration, rollout,
  stop, and rollback boundaries before external writes.
- Prefer staged or canary release where the product supports it; observe
  user-facing outcomes and system health, not deployment completion alone.
- Read back the deployed commit/version and critical journeys from the target
  environment.
- Reconcile incidents, support feedback, analytics, cleanup, and retrospective
  actions into the authoritative roadmap.

**Exit evidence**

- Target environment reports the exact intended candidate.
- Critical success and recovery journeys, health signals, and rollback
  availability are verified.
- Incidents, discrepancies, cleanup, and follow-up owners are recorded.
- The initiative outcome is accepted, revised, continued, or stopped using
  observed evidence.
