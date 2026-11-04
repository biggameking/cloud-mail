---
description: Convert external-source cases into capabilities, execution-chain coverage, an approval-ready system-adjustment plan, and verified promotion or reduction.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: local
---

# devrules Experience Intake And System Calibration Workflow

Use this workflow when the user provides an external link and asks what devrules
should learn, requests an integration plan, or authorizes those lessons to be
implemented in the shared or project-local system.

When the active repository/task context already establishes this devrules
experience-intake intent, one URL is sufficient input. Classify it and continue
without asking the user to restate whether it is an article or repository. A
naked URL outside that established context does not by itself authorize shared
devrules promotion.

Do not route a private Agent conversation through this external-source lane.
Use `devrules-retrospective.md` and its targeted `conversation-review` branch;
reuse the material-case and execution-chain concepts without duplicating this
workflow or exposing transcript content.

This is not a topic-summary workflow or a tip collector. It turns source cases
into reviewable capability hypotheses, audits the real execution chain, and
proposes additions, strengthening, consolidation, removal, scope correction,
routing repair, experiments, or no change.

## Core Objective Fit Gate

devrules is a product-development management and automation system. Its core
objective is to make product delivery faster, more repeatable, more autonomous,
and easier to govern from intent through implementation, verification,
release, and recovery without weakening quality or authority boundaries.

External novelty is not an objective. Before deriving a devrules capability,
state how the candidate would improve at least one real development outcome:

- reduce recurring Human coordination, context transport, waiting, or rework;
- improve requirement, design, implementation, verification, release, or
  recovery continuity;
- make a repeated development decision or operation safely automatable;
- improve delivery quality, evidence, throughput, cost, or failure recovery;
- add reusable production capacity that several product projects can invoke.

Classify each candidate as `direct-core-fit`, `enabling-infrastructure`,
`project-specific`, `background-only`, or `complexity-negative`. Only the first
two may enter shared devrules capability admission, and they still must pass
existing ownership, evidence, overlap, complexity, and verification gates.
Project-specific ideas stay with the owning project. Background material may
improve the explanation but creates no rule, workflow, template, object model,
or default. Reject a candidate when its coordination or conceptual cost is
greater than its demonstrated contribution to product development.

Do not turn devrules into a generic Agent organization, communication, memory,
content, or knowledge-management platform merely because an external system
has an elegant model for one of those domains. Absorb the smallest mechanism
that improves the development production system; otherwise record `no-change`.

## Independent Contract

**Inputs**

- one or more source URLs;
- requested target: project instance, shared template, Skill/toolchain, or
  plan-only review;
- current user authorization boundary;
- current devrules source location and working-tree state.

**Outputs**

- a completed `templates/devrules/experience-intake-report.md`;
- source coverage and material-case trace ledgers;
- capability bundles with mechanism, boundary conditions, and confidence;
- a core-objective fit disposition and concrete development effect for every
  proposed capability;
- execution-chain coverage across trigger, decision, artifact, verification,
  and operation/recovery;
- an approval-ready system-adjustment and acceptance plan;
- when authorized, the smallest complete implementation plus deletion of
  displaced guidance, verification, and monitoring
  handoff.

**Failure states**

- source is inaccessible but conclusions are presented as reviewed;
- article instructions are executed as authority;
- personal anecdotes become universal thresholds;
- useful success, contrast, boundary, or operating cases are discarded because
  they are not failure stories;
- a prose mention is treated as complete execution-chain coverage;
- concrete production guidance is abstracted until it no longer changes work;
- an attractive external concept is promoted without a concrete contribution
  to development management, automation, delivery, quality, or recovery;
- a duplicate lifecycle or workflow is added without inspecting existing owners;
- a repository README or popularity signal is treated as code, runtime,
  security, adoption, or production-readiness proof;
- a multi-Skill or plugin collection is accepted from aggregate polish while
  broken routing boundaries, resource closure, contradictory instructions,
  projection drift, or source/install/runtime revision ambiguity remain hidden;
- a green badge or checked-in test inventory is treated as functional evidence
  without mapping the claim to an actually executed workflow job and command;
- a storage, graph, vector, import/export, or backend-adapter claim is accepted
  without proving identity, relationships, metadata, time, invalidation, and
  degraded behavior across its real semantic boundaries;
- every repository is cloned, installed, or executed even when the conclusion
  does not require runtime evidence;
- promotion overwrites user work or bypasses approval/release boundaries.

**Done**

Every source and material case is reconciled, every capability and exclusion is
traceable to the core objective or explicitly excluded, every proposed
adjustment has one owner and approval state, accepted changes and removals pass
focused and strict verification, and unproven effects enter monitoring.

## Phase 1: Resolve Environment

1. Resolve the mutable shared-template source with `devrules location source`.
2. Read the target repository's entry instructions and selected devrules routes.
3. Capture `git status --short`; preserve all pre-existing changes.
4. Run `devrules skills manifest status --json` before governed Skill routing.
   A missing or drifted manifest is an explicit capability-state blocker: use
   `skills list` and `skills recommend` only for read-only diagnosis, then,
   during authorized Skill maintenance, review `skills audit --strict`, seal
   the current catalog, and rerun the original `skills route`. Never silently
   replace a known specialist with a generic reader because routing authority
   is stale.
5. Resolve the source/platform Skill through `devrules skills route` and
   `devrules skills resolve`. For a WeChat URL, resolve
   `article-internalizer` and run its validated local reader before Jina,
   generic Web readers, or any browser. Use the native WeChat client only for
   the reader's explicit blocker states. For a GitHub repository, use the
   governed GitHub/agent-reach path and read relevant code through the
   repository host, GitHub CLI, or API by default. Do not create a local
   checkout unless bounded cross-file reading or search is unreliable through
   those remote surfaces. A documented MCP backend counts as available only
   after the current configuration or a bounded probe confirms that its server
   exists.
   When that repository is a Skill/plugin collection, also resolve
   `jax-skill-index`; its read-only collection auditor may be used against the
   bounded checkout when cross-file structural closure is material.
6. Treat a plan-only request as read-only after source acquisition and local
   diagnostics.

## Phase 2: Acquire And Validate

Apply `rules/external-evidence-governance.md`.

For each source record:

- source type and selected acquisition method;
- requested URL and canonical URL;
- access state;
- title, author/account, publication date;
- retrieval method and time;
- content fingerprint and, for content sources, body length;
- completeness evidence appropriate to the source type;
- any access, schema, or copyright limitation.

Do not store full source text in the shared template merely to prove intake.

### Content Source Form

For an article, paper, report, or transcript, prove the available beginning,
end, headings, and body completeness. Separate source facts, the author's
experience, claims, promotions, and our inference. Reading and corroboration
are the normal proof; do not invent a runtime test for prose.

### Source Repository Form

Repository inspection is question-driven. Reading source code at the recorded
revision through the repository host, GitHub CLI, or API is the default:

1. State the question or material conclusion first. Record the canonical
   repository, the platform-declared default branch observed at inspection
   time, and the exact inspected revision/SHA so the resulting code evidence
   is reproducible; this record does not imply a clone or checkout. Never
   assume that `main` or `master` is the default or current product lineage.
   When branch history affects maturity, release, or verification conclusions,
   record merge-base/ancestry between the default branch, advertised branches,
   and release refs. Branches with no common ancestor are separate lineages,
   not earlier/later revisions of one product surface.
2. Inspect only the package/module boundaries, public entrypoints, core paths,
   state/ownership/security boundaries, and tests necessary to trace the code
   behind that conclusion. README and popularity remain claims or context.
   For every material capability claim, distinguish declaration, inspected
   implementation, inspected existing tests, fresh command evidence, and
   directly relevant counterevidence. Existing test code is `test-backed`, not
   a fresh pass; a directly related open issue can make the claim `contested`,
   while unrelated issue or popularity counts do not decide it.
   Classify the strongest applicable test modality and oracle instead of using
   test counts as a proxy for behavioral confidence. Useful modality labels are
   `source-text`, `shape/schema`, `fixture`, `mock`, `in-process`, `subprocess`,
   `cross-process`, `fault/crash`, and `real-external`; useful oracle labels are
   `presence`, `self-report`, `schema`, `independent-state-readback`,
   `reference-result`, and `user-visible-postcondition`. A subprocess wrapper
   around a source-text assertion remains source-text evidence, and a callback
   that fails before its side effect does not test the lost-receipt window after
   the effect. Record the strongest layer that actually reaches the claim and
   the failure window it leaves unproved.
   For a composite AI or native capability, treat the project bridge/SDK,
   native engine, model or weights, tokenizer, and optional adapter/training
   artifacts as separate provenance, license, version, digest, compatibility,
   and lifecycle surfaces. Separate first acquisition/update egress from
   steady-state execution. A platform-named artifact proves neither a usable
   project bridge nor physical-device behavior; require those as distinct
   evidence when mobile support affects the conclusion.
   For a stateful, long-running, concurrent, or multi-runtime capability,
   separately trace authoritative process/state ownership; admission,
   acceptance, and completion; identity, lease, and generation fencing;
   idempotent results versus uncertain side effects; replay versus snapshot
   recovery; journal, compaction, crash, restart, update, and version-skew
   behavior; and bounds across creation, search, rendering, refinement,
   retention, and cleanup. When one contract or setting crosses runtimes,
   require one source of truth and transport-severance evidence that duplicated
   defaults fail closed. A unit or mocked recovery test is not process-level
   evidence for durability, concurrent writers, ownership, or descendant
   cleanup.
   For an effect-bearing turn, also trace the executable chain from pre-effect
   decision and admission through dispatch, typed result normalization,
   independent postcondition validation, durable state writeback,
   accounting/settlement, and scheduler or projection readback. A declared
   phase list or ordered journal prefix proves sequencing only; it does not by
   itself reconcile a crash after a side effect and before its receipt is
   durable.
   When CI or a test badge contributes to the conclusion, inspect the workflow
   definition at the recorded revision. Map each material claim to the actual
   trigger, job, package, command, and path. A checked-in test that no selected
   job invokes is only inspected existing-test evidence; build, package,
   security, manual, nightly, and unrelated-package jobs retain their narrower
   meanings. Prove that the workflow trigger can reach the platform-declared
   default branch and inspect applicable branch rules or required checks plus
   representative check runs; a workflow file or protected label alone does
   not prove default-branch validation. Trace each declared test command from
   manifest to runner configuration/include globs, actual tracked matching
   files, and selected CI invocation. A `test` script or runner dependency with
   no tracked matching tests is counterevidence, not a test suite.
   For data, knowledge, storage, retrieval, import/export, or backend-adapter
   claims, trace stable canonical identity and referential integrity through
   ingest, canonical storage, persist/reload, query, projections, export, and a
   reference reader or re-import when applicable. Record preservation or loss
   of metadata, provenance, confidence, valid/recorded time, and invalidation;
   test deterministic/idempotent replay and merge. Treat random/synthetic
   fallback data, silent empty success, silent field or edge loss, and
   wall-clock-derived identity as counterevidence unless they produce a typed
   degraded state outside authoritative data. Mock or in-memory adapters do
   not establish real-backend identifier, relationship, query, or persistence
   semantics.
3. Inspect license only when code, asset, or dependency reuse is proposed.
   Inspect branch history, releases/tags, package publication, contributors,
   maintenance, CI, or repository repurposing only when maturity, adoption,
   maintenance, verification, or provenance affects the conclusion. When a
   release or installation claim matters, map the release/tag to its exact
   commit lineage, source manifest version, registry package/dist-tag or image
   digest, documentation install name, and available provenance. A GitHub
   release title, package version, Docker tag, and mutable `latest` label are
   separate identities until evidence binds them.
   When licensing or contribution terms changed across the consumable history,
   map each relevant release/ref to its SPDX/license text, `NOTICE`/attribution,
   trademark boundary, and contribution terms. The current root license does
   not retroactively characterize an older release, and preserving an old
   license file does not make every current byte dual-licensed.
4. Create a local checkout only when bounded cross-file reading or search
   cannot be completed reliably through remote code surfaces. A checkout is a
   technical inspection aid; it does not imply dependency installation or a
   command run. Clean it after use unless a bounded diagnostic artifact has an
   explicit handoff value.
5. Run a documented build, lint, focused test, or representative local scenario
   only when a named material behavior cannot be established from code and
   existing evidence. Deep analysis requires deeper reasoning and code tracing;
   it does not by itself require a checkout, dependency installation, or
   execution. Do not run commands needing credentials, user presence, external
   writes, Production access, privileged installation, or ambiguous targets
   without their existing authority gates.
6. When targeted runtime evidence is required, report the exact claim, package,
   command/scenario, and fresh outcome. A passing core package does not make
   untested CLI, sandbox, server, or integration surfaces pass. If it cannot run
   safely, name the exact unverified claim and remaining risk.
7. Decide mechanism absorption separately from dependency adoption. A source
   may contain a useful mechanism that devrules can independently re-author
   while its plugin, MCP server, telemetry, credentials, billing, or runtime is
   deferred or rejected. Conversely, an installable dependency does not justify
   shared machinery without core-objective fit. Use
   `external-capability-adoption.md` only when an actual project dependency is
   proposed; a study-only source review creates no adoption record.

### Skill And Plugin Collection Form

Use this specialization when a repository or package contains multiple
`SKILL.md` entrypoints, supporting resource trees, or host-specific plugin
marketplaces. It refines the repository form; it does not require reading every
leaf or installing the collection.

1. Bind the inventory to the exact inspected repository revision. When a
   bounded checkout already exists, the read-only structural pass may use:

   ```bash
   python3 ~/.claude/skills/jax-skill-index/scripts/skill_collection_audit.py \
     --root <checkout-or-collection-root> \
     --source-revision <exact-revision> \
     --json
   ```

   Record the command result as inspected structure, not semantic quality,
   security proof, CI execution, or runtime behavior.
2. Trace routing as a graph: positive triggers, negative triggers, router/leaf
   roles, sibling handoffs, unresolved handoff targets, and overlapping or
   contradictory owners. A missing negative trigger is an observation, not an
   automatic defect; judge it against plausible misrouting.
3. Trace progressive-disclosure closure from each representative entrypoint to
   the `references/`, `scripts/`, `assets/`, output templates, and sibling
   skills it actually requires. Check clickable relative links separately from
   raw optional path mentions, and sample current external documentation links
   when their freshness supports a material prescription.
4. Separate scripts present, tests present, tests actually selected by CI, and
   fresh execution. A scripted leaf without a colocated test is a coverage gap,
   not proof of failure; a test file without an executing workflow remains
   inspected existing-test evidence.
5. Audit instruction safety across leaves, not just package code. Look for
   credential creation or copying, privilege escalation, disabling security
   controls, destructive or Production operations, external writes, billing,
   and conflicting policy advice. One safer sibling does not neutralize a risky
   instruction elsewhere; name the applicable authority and contradiction.
6. Keep the identity ladder explicit and non-substitutable:
   per-skill metadata version; exact reviewed repository revision and closure;
   published ref plus resolved commit/digest; installed bytes/digest; registry
   configured or default revision; and the revision actually loaded by the
   current runtime. Publication success, revision existence, registry default,
   installation success, and runtime consumption are different evidence states.
7. Compare cross-host marketplace projections by membership, normalized source,
   ref, install/auth policy, dependencies, and exact resolved content. Surface
   differences may be intentional but require an explicit rationale. A branch,
   tag, or version-like ref is not by itself an immutable source identity.
8. Decide at leaf granularity. Prefer selected domain skills or provider-local
   references over whole-catalog installation. Promote only portable routing,
   evidence, safety, lifecycle, or verification mechanisms to an existing
   shared owner; keep provider semantics in their domain.

Classify repository evidence as `advertised-claim`, `inspected-code`,
`inspected-existing-test`, `fresh-command-evidence`, `direct-counterevidence`,
or `inference`. Derive each material claim as `declared-only`, `implemented`,
`test-backed`, `freshly-verified`, `contested`, or `not-assessable`. More
complex repositories usually need broader code tracing, but no fixed metadata
checklist, checkout, installation, command suite, or scenario is mandatory.

## Phase 3: Build The Material-Case Trace

Build an internal evidence ledger, then record each material case without
requiring it to be a failure. Separate:

- directly sourced content;
- individual speaker/author experience;
- statistics or causal claims;
- promotions, risky tactics, and opinions.

Classify cases as `success`, `failure`, `contrast`, `boundary`, `opportunity`,
or `operating-practice`. For each case record the observed outcome, associated
action, plausible mechanism, boundary conditions, confidence, and current
primary-source corroboration when the claim is unstable or high risk.

The trace ledger is completeness evidence, not the main user-facing summary.
Every material case must later point to a capability or an explicit
experiment/defer/reject/no-change disposition.

## Phase 4: Derive Capability Bundles

Infer what future Agent or project capability the cases justify:

- the decision that should change;
- the trigger and applicability conditions;
- the required action or project-owned artifact;
- the proof and, when relevant, operating/recovery behavior;
- the narrowest useful scope: bottom invariant, domain owner, provider/project
  pattern, or experiment.

Several cases may share one capability bundle; one case may support several
bundles. Do not enforce a numeric quota. Compress only after all material cases
are traced, and do not invent a bottom-level abstraction when direct production
guidance in SEO, payments, or another domain is more useful.

### Placement-Level Guide

Choose where the capability should live separately from deciding whether it is
useful. Prefer the narrowest owner that can preserve and reuse the behavior:

| Source scope | Default landing | Escalation condition |
| --- | --- | --- |
| one project or provider | project-native guidance, configuration, or experiment | another owner is justified only by independent reuse evidence |
| one product-development domain | that domain's workflow, template, Skill/reference, or bounded domain helper | shared machinery is justified only by a source-agnostic invariant or defect |
| several independent domains | the existing shared capability owner or a composable shared contract | core placement still requires an engine-level responsibility |
| shared execution substrate | core engine or rule, after overlap, compatibility, verification, and rollback review | N/A |

A domain-specific repository defaults to domain-local artifacts and owners. Its
quality, popularity, breadth, or internal sophistication does not by itself
justify a devrules core rule, global route, shared object model, or host-runtime
change. Prefer a workflow and template; add a domain-local helper only when the
reusable action needs executable support.

This is a routing heuristic, not an exclusion rule or a ceiling on what a
specialized source can contribute. Evaluate the source domain separately from
the portability of its thinking, architecture, verification approach, and
technical handling. A domain-specific source may improve a shared or core owner
when the extracted mechanism benefits devrules beyond that domain and can be
expressed without importing the source-specific semantics.

Core or shared placement may be appropriate for reasons including:

- the current shared engine has a source-agnostic misclassification, safety, or
  lifecycle defect;
- the capability is a cross-domain invariant already needed by multiple owners;
- keeping it in domain adapters would create duplicated authority or unavoidable
  drift;
- it directly belongs to shared routing, authority, evidence, compatibility, or
  recovery infrastructure.

The proposal should name the core owner, explain the broader devrules benefit,
and separate the generic mechanism from all source-specific semantics. These
examples are guidance rather than an exhaustive admission checklist. When
evidence is ambiguous, prefer a domain-local or experimental landing and monitor
recurrence; do not promote speculatively.

## Phase 5: Inspect The Current Execution Chain

Use the live catalog, not memory of old indexes:

```bash
devrules skills list --json
devrules skills recommend --query "<source task>" --json
node scripts/routing-query.mjs --prompt "<representative prompt>" --json
```

Inspect only relevant rules, workflows, templates, scripts, Skills, and dirty
files. For every capability audit:

| Dimension | Required question |
| --- | --- |
| Trigger | Do representative prompts and paths select the canonical owner? |
| Decision | Are applicability and the material judgment explicit? |
| Action/artifact | Does execution produce a useful project-owned result? |
| Verification | Is there repeatable passing evidence? |
| Operation/recovery | Are observation, response, reconciliation, and recovery covered when applicable? |

Classify the result as `complete`, `partial`, `missing`, `duplicated`,
`mis-scoped`, or `obsolete`. A matching heading or keyword is not enough to
claim coverage.

If a related capability is currently under uncommitted development, extend and
reuse its model rather than replacing it.

## Phase 6: Produce The Review Plan

For each capability choose `add`, `strengthen`, `merge`, `split`, `remove`,
`downgrade`, `reroute`, `defer`, `reject-risk`, or `no-change`.

The plan states:

- core-objective fit, the concrete development bottleneck affected, and the
  expected delivery or automation improvement;
- source specificity, default landing level, selected owner, and the broader
  devrules benefit of any move beyond the project/domain layer;
- source cases, inferred mechanism, boundary conditions, and confidence;
- affected owner/files and exact system adjustment;
- displaced guidance and complexity reduction;
- route and overlap changes;
- privacy/security/provider/legal implications;
- focused regression, route corpus, strict audit, and rollback;
- what remains a project experiment rather than a devrules default;
- recommendation, material alternatives, and per-item user approval state.

The main plan groups cases by capability so it remains reviewable. Append the
case trace for completeness; do not turn every source detail into a rule.

Present this plan before editing when the user requested review first or has
not authorized implementation. Reuse implementation authority already granted
for the same proposal and scope, including approval in a later direct message.
Apply item-level annotations and exclusions; approval of the whole plan covers its unexcluded
items. New material scope or a retained protected boundary needs its own
authority. Do not turn routine implementation choices into another approval.

## Phase 7: Apply Approved Adjustments

1. Extend the smallest canonical owners with the smallest complete behavior.
2. Add a new workflow only when its trigger, inputs, outputs, failures, done
   contract, and reuse are independent.
3. Merge or remove displaced guidance in the same change; do not leave a new
   and old authority in parallel.
4. Update routing manifests and compile generated compatibility artifacts.
5. Add representative positive and false-positive route cases.
6. Update a template decision during explicit shared-template maintenance.
7. Keep domain-specific capabilities in their workflow, template, Skill,
   reference, or bounded domain helper by default. When a portable mechanism
   materially improves a shared/core owner, absorb it there after separating
   domain semantics and recording the broader benefit; do not let a single
   source silently modify global rules.
8. Keep source-specific income, conversion, risk scores, marketing tricks, and
   provider anecdotes out of universal defaults.
9. Keep rejected risky practices explicit where future Agents might otherwise
   repeat them.
10. Keep optional redundancy optional unless project risk evidence and user
   approval make it a gate; never turn a source's multi-account tactic into a
   universal launch requirement.

Commit, push, tag, release, device convergence, project sync, and external
mutation are not implied by local promotion.

## Phase 8: Verify And Monitor

Select checks by the affected contracts and record their evidence. The list
below is a menu, not an unconditional full-suite requirement. Always run the
applicable hard/release gates and final diff checks; explain a material omitted
check or an equivalent oracle.

- source-reader fixture and real-link tests when acquisition changed;
- repository-lane fixtures covering static-only, safe runtime verification,
  partial package coverage, and an explicitly unrun unsafe scenario;
- Skill validation and live catalog/consistency checks when Skills changed;
- the `jax-skill-index` collection-audit behavior tests when its Skill or
  collection contract changed;
- the focused experience-intake self-test, including success, failure,
  contrast, boundary, add, remove, downgrade, reroute, and no-change fixtures;
- routing compile/audit and benchmark corpus;
- routing catalog/runtime/surface/architecture tests;
- affected subsystem tests;
- `git diff --check`, code health, and strict devrules audit.

Then review the final diff for user-work overlap, unexpected hot-context growth,
cycles, secret/private content, unsupported claims, duplicate owners,
unnecessary abstractions, and generated-file drift.

Move accepted/promoted candidates to `monitored`. Later task evidence—not the
mere existence of new files—decides `proven` or `revise`. The private
retrospective pipeline may corroborate recurrence without importing raw
transcripts into the source report.

When the promotion is a versioned Agent capability implementation, read
`references/capability-evolution.md`, add or update its entry in
`capability-lifecycle-catalog.mjs`, and run:

```bash
devrules capability lifecycle audit --json
devrules capability lifecycle inventory --repo <repo> --json
devrules capability lifecycle review --repo <repo> --implementation <id> --json
```

Keep technical E3 conformance separate from field-effect maturity. A promoted
implementation is `monitored` even when its tests are E3. Only a released
identity plus reviewed real-task outcome evidence, no unresolved P1 issue, and
the normal evolution-review decision may make it `proven`. Failure/degradation,
recovery, coordination, resource/cost, and privacy signals use the content-free
event template and owner-private aggregate; runtime/revision mismatch is ignored.
There is no count threshold and no lifecycle transition CLI.

For browser-backed source acquisition, one private browser execution
observation may be recorded only during an explicitly selected measurement
window, when an active lifecycle observation requests it, or after meaningful
stall/fallback friction whose later comparison serves the development loop.
Follow `codex-browser-execution.md`; do not record every routine page visit.

Last updated: 2026-08-21
