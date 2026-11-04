---
description: Risk-tiered product architecture and source-coherence review for user capabilities, journeys, ownership, and conflicting product documents.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Product architecture review

Activate this workflow when the requested change affects a user-facing
capability, journey, entry point, navigation structure, product-domain or
surface ownership, visible state, or product data ownership. Also activate it
when core product sources materially conflict, contain an unreasonable or
unsupported assumption, or assign incompatible dependencies to affected work.
The project or user owns material product choices. The Agent owns evidence-led
coherence repair that stays inside the approved product outcome; devrules
supplies the review structure and authority boundary.

A PRD, execution plan, roadmap, visual or design specification, research
package, analytics finding, redesign request, technical constraint, or current
product behavior can be an input. Each may be authoritative for a bounded
contract, but none is automatically a universal authority, executable screen
list, module list, backlog, or navigation model.

## Applicability and N/A

Record one applicability result before reviewing:

| Applicability | Use when | Result |
| --- | --- | --- |
| `required` | The change affects one of the product boundaries above. | Select a risk tier and review only the applicable depth. |
| `not_required` | The change is backend-only, infrastructure-only, mechanical, or local implementation inside an already approved product model. | Record the evidence and route to the ordinary architecture or code workflow. Product verdict is `N/A`. |

`N/A` is legitimate for sections that do not apply to the selected tier or
change. Record a short reason instead of fabricating requirements, IA options,
surfaces, decisions, or dependencies. Do not use `N/A` to conceal an unresolved
material product decision.

## Select the risk tier

Choose the lowest tier that still covers the real decision risk. A larger
document, more stakeholders, or missing identifiers does not by itself raise
the tier.

| Tier | Use when | Minimum review |
| --- | --- | --- |
| `light` | A small, reversible change stays inside an approved capability, journey, navigation model, and ownership boundary. Examples include a narrow state, copy-backed behavior, local entry-point refinement, or a contained surface enhancement. | Outcome and scope; affected owner/surface; success and recovery behavior; dependencies actually touched; acceptance evidence. |
| `standard` | A capability, journey, surface, or entry point changes materially, but the existing product domains, core navigation, and data ownership remain stable and the change is reversible. | Targeted capability/journey/surface mapping; material source conflicts; cross-cutting effects; relevant states and dependencies; acceptance evidence. |
| `full` | A new product; a core-navigation change; a product data/account ownership change; or another high-risk, difficult-to-reverse product commitment involving safety, privacy, legal/commercial constraints, migration, or durable user expectations. | Full product model, affected traceability, high-risk decisions and dependencies, migration/rollback or recovery, and acceptance evidence. |

Do not select `full` for routine feature work merely to obtain more paperwork.
If one full-tier trigger is present, review the affected high-risk boundary at
full depth; unrelated areas may remain standard, light, or `N/A`.

## Decision ownership and evidence

For every material open choice, name the project or user decision owner. The
reviewer may recommend an option and explain trade-offs, but must not silently
turn an inference into an approved requirement.

When this review is exchanged asynchronously, use
`structured-review-exchange.md` for stable annotations, revision digests, and
handoff. `routine-quality` feedback stays Agent-reviewable. Classify an item as
`product-direction` or `material-user-outcome` only when credible choices
would actually change the user result; those classes require the named user or
project owner and cannot be accepted by an Agent actor.

Do not classify every source defect as a material product choice. When current
evidence proves that a source is stale, derived from a superseded decision,
internally impossible, or inconsistent with the approved initiative anchor,
the Agent should repair that coherence defect directly when the resolution is
bounded and does not change a protected product decision.

Use the smallest useful evidence set:

- approved product inputs and their authority or confidence;
- current production behavior, routes, surfaces, and ownership facts;
- user research, support evidence, or analytics when available and relevant;
- platform, accessibility, safety, privacy, commercial, legal, localization,
  performance, migration, and release constraints actually touched;
- representative content and acceptance observations for the target channel.

## Core-source coherence gate

PRDs, product or IA baselines, execution plans, visual specifications, design
systems, technical architecture, acceptance sources, and current product
behavior own different contracts. File order, document age, implementation
convenience, or the loudest wording does not create a universal precedence
rule.

Before planning or implementing behavior that depends on more than one of
these sources:

1. Read only the affected clauses and state the incompatible claims,
   dependencies, assumptions, or missing decisions in product terms.
2. Judge the whole product from the initiative anchor, intended users, user
   value, active non-goals, capability and journey coherence, current evidence,
   feasibility, long-lived constraints, and acceptance consequences. Do not
   optimize one document locally while making the product globally
   inconsistent.
3. Classify the resolution:
   - **Evidence-resolvable defect:** one source is stale, unsupported, derived,
     incomplete, or inconsistent, and one coherent answer follows from current
     approved evidence without changing the initiative anchor or a protected
     decision. Select that answer, record the rationale, and update or
     explicitly supersede every affected long-lived source before dependent
     implementation continues. This does not require user approval.
   - **Bounded reversible assumption:** evidence is incomplete, but one option
     has bounded impact, an owner, a review trigger, and a real rollback path.
     It may proceed only under `ready_with_reversible_assumptions`.
   - **Material product choice:** credible options would change the initiative
     anchor, intended users, material capability or scope, navigation or data
     ownership, monetization, legal/privacy position, irreversible state, or
     another protected commitment. Recommend a coherent option and ask the
     named owner once; do not guess.
4. Propagate a resolved decision through the owners of the affected contracts:
   Project Truth or the decision record, requirements/product or IA source,
   design authority, technical architecture, execution plan, and acceptance
   evidence as applicable. Update only affected clauses; do not copy whole
   documents or volatile state into high-level Agent entry files.
5. Recheck the affected dependency chain. Unresolved material conflict blocks
   only the planning or implementation that consumes it; read-only diagnosis
   and independent reversible work may continue.

A conflict is not resolved merely because one document was chosen. It is
resolved when the product-level rationale is traceable, incompatible downstream
instructions are corrected or superseded, and the dependent plan consumes one
coherent contract.

## Review steps

### 1. Establish outcome and boundary

For every tier, state the user result, target context, in-scope behavior,
non-goals, version boundary, and authoritative decision owner. Identify what is
intentionally unchanged.

### 2. Reconcile the source critically

Record only material contradictions, duplicate entry points, missing states,
unclear ownership, version conflicts, unsupported assumptions, or requirements
without a user outcome. For each issue, capture evidence, impact,
recommendation, owner, status, and whether the unresolved consequence blocks
this change. Apply the core-source coherence gate instead of merely listing the
conflict and continuing from whichever document is easiest to follow.

Missing `REQ-*`, `CAP-*`, `FLOW-*`, `SURFACE-*`, or `DEC-*` identifiers is never
by itself a reason to block implementation. Use stable identifiers when they
make a standard or full review easier to trace, or when the project already
uses them. Light reviews may use plain-language references.

### 3. Model only the affected product structure

Separate capability purpose from presentation:

- capability roles: `core`, `supporting`, `cross_cutting`, `background`, or
  `configuration`;
- surface roles: `primary_destination`, `secondary_destination`,
  `contextual_action`, `setting`, or `no_direct_surface`.

For light work, confirm the existing owner and journey remain valid. For
standard work, map changed capabilities, journeys, surfaces, and recovery. For
full work, establish the affected product domains, authoritative owners, core
and recovery journeys, and cross-cutting scope. Services, data entities, or
technical mechanisms do not become primary destinations without product
evidence.

### 4. Compare IA options only when there is a real IA choice

Compare at least two plausible information-architecture options only when the
change presents a genuine, broad IA choice—for example a new product, competing
core-navigation structures, or a broad reorganization with multiple viable
owners. Evaluate user-goal alignment, boundary clarity, capability coverage,
platform adaptation, migration cost, and future growth.

If current constraints leave one credible structure, record the constraint and
evidence; mark the second-option comparison `N/A`. Do not invent a weak second
option to satisfy the template. Light and standard changes with stable IA do
not require an IA comparison.

### 5. Cover states and dependencies proportionately

Review the states that can change the outcome: loading, empty, partial, error,
restricted, offline, paywalled, accessibility, long content, and platform input.
Mark unrelated states `N/A`.

For high-risk boundaries, explicitly identify:

- data, account, identity, permission, and ownership dependencies;
- safety, privacy, security, legal, commercial, or regulatory constraints;
- existing routes, links, automation, stored data, or user expectations that
  require migration or compatibility handling;
- rollback, recovery, deletion, and revisit triggers;
- external decision owners and evidence still required.

When iOS/iPadOS work actually changes persistence, account, collaboration,
recovery, iCloud/CloudKit, or data ownership, route the affected decision to
`ios-account-data-architecture.md`. Do not infer an account-backed model from a
login screen or provider SDK.

### 6. Establish acceptance evidence

All tiers must state how the changed behavior will be evaluated. Walk the
affected success and recovery journey with representative content on the target
platform or channel. Link only the requirements and decisions that are in
scope; full-project traceability is unnecessary for a light change.

For full reviews, preserve this relationship for every affected high-risk
requirement:

```text
source -> capability -> journey -> surface or no-surface decision -> acceptance evidence
```

## Product-readiness verdict

When applicability is `required`, issue exactly one verdict:

- `ready`: material decisions for the selected tier are resolved and acceptance
  evidence is defined; affected long-lived sources no longer issue incompatible
  instructions to the dependent work.
- `ready_with_reversible_assumptions`: only low-risk, bounded assumptions remain;
  each has an owner, review date or trigger, bounded impact, and rollback path.
- `blocked`: an unresolved material scope, ownership, journey, IA, navigation,
  safety, data, migration, or source conflict would make implementation unsafe
  or commit the product to an unapproved high-impact direction.

A missing document section, identifier, optional IA comparison, or preferred
format cannot by itself produce `blocked`. Blocking must cite the unresolved
decision, consequence, owner, and evidence needed. A blocked verdict stops only
the affected structural decision or implementation; independent reversible
work may continue when its boundary is explicit.

## Outputs and source boundaries

Use `templates/product-architecture-brief.md` or an equivalent project-native
artifact. The format is replaceable; the risk decision and evidence are not.

- Product requirements own approved outcomes, scope, constraints, and
  acceptance intent.
- The product/IA baseline owns capability and surface ownership, journeys,
  navigation, and cross-cutting scope.
- The design system owns visual, component, interaction, motion, and
  accessibility presentation standards.
- Technical architecture owns code boundaries, state, contracts, data flow,
  adapters, migrations, and tests.
- The execution plan owns sequencing, dependencies, and delivery evidence, but
  it cannot silently redefine the approved product, design, or architecture
  contract that it consumes.
- The review brief records the risk tier, evidence, decisions, and verdict; it
  does not replace those long-lived sources.

Route subsequent UI or technical work to the project’s applicable design or
architecture workflow after the affected gate passes. Do not require a managed
design subsystem when the project has not adopted one.

## Done criteria

- Applicability, risk tier, activation reason, and project/user decision owner
  are explicit.
- Review depth matches the real risk; irrelevant sections have a justified
  `N/A`.
- Material conflicts, ownership, states, dependencies, and recovery are clear.
- Evidence-resolvable source defects are repaired and propagated before
  dependent implementation; owner escalation is reserved for material product
  choices.
- Two IA options exist only for a genuine broad IA choice.
- High-risk changes preserve migration, rollback/recovery, and acceptance
  evidence.
- The verdict follows unresolved consequences, not document completeness or ID
  formatting.
