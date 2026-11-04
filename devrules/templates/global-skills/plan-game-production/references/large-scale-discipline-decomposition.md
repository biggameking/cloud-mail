---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Large-scale discipline decomposition

This reference defines a project-independent capability taxonomy for a large or highly coupled production system. It is a governance aid, not a staffing plan and not a claim that every lane applies to every project.

## Contents

1. [When to activate the layer](#1-when-to-activate-the-layer)
2. [What the taxonomy contains](#2-what-the-taxonomy-contains)
3. [Eight families and thirty-nine lanes](#3-eight-families-and-thirty-nine-lanes)
4. [Capability hats are not HR positions](#4-capability-hats-are-not-hr-positions)
5. [Authority and materialization](#5-authority-and-materialization)
6. [Applicability and review](#6-applicability-and-review)
7. [Numerical governance as a horizontal center](#7-numerical-governance-as-a-horizontal-center)
8. [On-demand specifications and registers](#8-on-demand-specifications-and-registers)
9. [Acceptance and evidence](#9-acceptance-and-evidence)
10. [Change and maintenance](#10-change-and-maintenance)

## 1. When to activate the layer

Activate the large-scale layer when ordinary family-level ownership no longer gives implementers and reviewers a stable decision boundary.

Typical triggers include:

- more than one independent rule owner must change the same family without serializing all work through one document;
- a system has its own inputs, outputs, risks, acceptance, and review cadence;
- numerical values cross combat, progression, economy, content pacing, operations, or experience outcomes;
- different release or experiment cadences require isolated rollback and evidence;
- a shared data contract needs a named schema owner and generated consumers;
- a project requires several technical, content, UX, or operational specializations to coordinate without duplicating authority;
- a gate needs lane-level evidence instead of a single family-level status;
- a project is large enough that unresolved ownership itself is a material production risk.

Do not activate the layer merely to make a document set look complete. If a broad family authority already owns the rules, the lane can remain a registered view under that authority.

The layer is optional. It supplements the industrial package and keeps conditional domains visible without silently making them applicable.

## 2. What the taxonomy contains

The catalog contains eight capability families and thirty-nine lanes. Each lane has:

- a stable `DisciplineID` and `FamilyID`;
- a human-readable capability title;
- a default applicability suggestion (`Required` or `Review`);
- one parent authority path;
- one proposed specification path;
- an accountable owner hat and reviewer hats;
- data-domain labels;
- a numerical relationship (`Direct`, `Indirect`, or `None`);
- a purpose and an authority boundary.

The JSON catalog is the portable source for lane identity and descriptive defaults. The project-local decomposition register is the editable source for project applicability, status, depth, references, and evidence.

The catalog intentionally does not include project names, engines, genre assumptions, budgets, staffing counts, accepted values, market facts, or test results.

## 3. Eight families and thirty-nine lanes

| Family ID | Family | Lane count | Typical authority concern |
| --- | --- | ---: | --- |
| `systems` | Systems | 3 | Product outcomes, core rules, and conditional social/network scope |
| `combat` | Combat | 5 | Resolution, actors, equipment, AI/encounters, and competitive rules |
| `balance` | Balance | 5 | Combat, economy, progression, stochastic analysis, and commercial values |
| `levels-content` | Levels and content | 5 | Space, missions, encounters, onboarding, and reusable production grammar |
| `uiux` | UI and UX | 5 | Flows, readability, meta surfaces, input/accessibility, and usability evidence |
| `narrative-localization` | Narrative and localization | 5 | Narrative structure, delivery, language adaptation, runtime state, and access |
| `operations-commercial` | Operations and commercial | 5 | Live cadence, commercial product, growth, community, and operating metrics |
| `technical-data` | Technical and data | 6 | Technical design, schemas, authoring, remote control, saves, and platform |
| **Total** |  | **39** |  |

The catalog's lane titles are capability names. They are deliberately broad enough to map onto different production organizations and small enough to expose an independent rule or evidence boundary.

This overlay deepens game-planning, product, technical-data, and operating capabilities. Art, animation, VFX, audio, QA/playtest, release, legal, and delivery are not omitted: the complete/industrial package already gives them broad authorities, registers, specialist routing, and evidence gates. Keep those authorities unless their own independent owner, rule boundary, cadence, schema, or gate justifies applying the same on-demand decomposition rule. The fixed 39-lane catalog must not be misread as the whole studio organization.

Conditional domains have a `Review` default. In particular, multiplayer, social, UGC, PvP, monetization, commercial, live operations, remote configuration, and localization must be reviewed against project evidence before they can become required work.

## 4. Capability hats are not HR positions

A lane is a professional capability hat: a named responsibility for making and reviewing decisions. It is not a headcount recommendation, organizational chart, job title, seniority level, or budget assumption.

One person may hold several hats in a small project. A larger organization may split one hat across multiple contributors. Either arrangement is valid if the canonical authority, accountable owner, reviewer, and evidence path remain explicit.

Use hats to answer “who is accountable for this boundary?” rather than “how many people are staffed?” A delegated internal hat records responsibility; it does not replace tests, evidence, or gate approval.

Keep the implementing identity separate from the accepting reviewer for changes with material product, balance, privacy, safety, or release risk. A reviewer may block acceptance, but may not rewrite another lane's product intent without an explicit authority change.

## 5. Authority and materialization

Every registered lane has exactly one parent authority. The parent authority remains the source of truth until an independent sub-specification is justified and materialized.

The parent authority must be a single relative path, optionally followed by an anchor. Do not list alternatives separated by commas, arrays, or prose. If a path changes, update the registry and its traceability references in the same change.

The proposed specification path is a candidate location, not evidence that a file is required. It must be unique across all lanes so that a materializer can create one unambiguous document.

Materialize a dedicated specification only when at least one of the following is true:

1. the lane has an independent normative rule boundary;
2. a distinct owner must make decisions without changing the parent document's everyday cadence;
3. the lane has a separate acceptance gate or risk profile;
4. the lane has a separate schema, tool, experiment, or rollback contract;
5. the lane has enough scope that keeping it in the parent would make review ambiguous.

Before materialization, preview the mapping and verify that the target path is not already authoritative for another lane. Materialization must update the project-local registry atomically with the new path, owner, reviewers, status, and references.

Do not create a second “master” document to aggregate the same rules. Family documents can remain navigation views, while lane specifications own only the decisions assigned to their boundary.

## 6. Applicability and review

`Required` means the project has accepted evidence that the lane is in scope and the lane must have an owner, reviewer, authority, requirements, tests, and evidence before the relevant gate.

`Review` means the catalog suggests a capability that may be needed, but project evidence has not yet resolved it. A Review lane must receive an explicit project decision such as `Required`, `Deferred`, or `Not applicable` with rationale; it must not remain silently absent.

The catalog only supplies a default. A project-local register may change the decision after recording:

- the player or business outcome that activates or excludes the lane;
- dependencies and affected systems;
- the risk of leaving the lane unresolved;
- the accountable owner and reviewer;
- the authority path and proposed or materialized spec path;
- the decision record, date, and evidence.

When evidence is incomplete, use `Candidate` or `Provisional` content. Do not turn a default into an accepted project fact merely because a file exists.

For a lane that becomes `Not applicable`, retain the row with the rationale and any boundary that prevents accidental reactivation. For a lane that is `Deferred`, record the trigger that would reopen review.

## 7. Numerical governance as a horizontal center

Numerical design is a cross-family authority, not an eighth-and-a-half family. It connects combat, systems, economy, progression, rewards, content pacing, difficulty, operations, and player-experience curves.

Every parameter change should be traceable through:

`parameter family → parameter or formula → dependency/impact edge → target curve or guardrail → simulation or experiment → telemetry metric → regression test → version and rollback`.

Group parameters into owned families. Record units, precision, rounding, clamps, dependencies, guardrails, baselines, rollback values, effective version, and evidence. Keep target curves separate from observed metrics and label seed values as provisional.

Impact edges must name affected disciplines and systems, not only files. A parameter can have `Direct`, `Indirect`, or `None` numerical relationships with a lane; the project register may refine that relationship with a rationale.

Experience curves require a segment, observation window, denominator, target versus observed values, metrics, and guardrails. Economy flows identify sources, sinks, conversions, caps, frequency, and expected downstream effects. Reward/drop contracts record expected value, variance, pity or guarantee behavior, and seed policy.

Commercial conditions are conditional. If monetization applies, eligibility, price references, currency, entitlement flow, consent, exclusions, experiments, telemetry, and compliance evidence must be explicit. If it does not apply, keep the lane visible as not applicable rather than adding fictional values.

Simulation scenarios, telemetry events, datasets, and QA cases are contracts. They carry schema or formula hashes where appropriate, privacy and retention controls, drift checks, tolerances, rollback, and evidence references.

## 8. On-demand specifications and registers

Create prose specifications only for lanes whose independent boundary has been accepted. Use the shared discipline skeleton: purpose, applicability, owner, status, dependencies, outcomes, rules, data/interface contracts, failure and recovery, production workflow, acceptance, evidence, and change impact.

Use structured registers for repeatable or machine-validated information. The large-scale templates provide separate tables for:

- lane decomposition and feature/system ownership;
- parameter families and parameter-to-parameter impact edges;
- experience curves and economy flows;
- reward/drop rules and commercial conditions;
- tuning experiments and numeric version manifests;
- simulations, telemetry, datasets, and QA cases.

Keep one editable authority for each row. Generated CSV/JSON exports are consumers and validation artifacts; they are not a second editable source.

Every row should use stable IDs and references. Empty rows are acceptable at a structure gate, but content and delivery gates require meaningful rows for the scope declared by the project profile.

## 9. Acceptance and evidence

The large-scale structure gate passes only when the taxonomy, eight families, lane counts, IDs, authority paths, proposed paths, templates, and validation route are structurally valid. It does not prove that the product needs every lane or that any value is balanced.

Before content acceptance, verify that:

- every lane has one project applicability decision and rationale;
- every Required lane has an owner, reviewer, authority, requirement references, test references, and evidence references;
- every materialized spec matches its registry row and has no competing authority;
- every parameter family has an owner, schema, formula source, guardrails, baseline, rollback, and effective version;
- every impact edge reaches affected disciplines or systems and has regression coverage where risk warrants;
- experience curves distinguish target from observed values and cite telemetry or simulation evidence;
- simulations are reproducible from declared inputs, schema/formula hashes, and seeds;
- telemetry carries schema, metric, experiment, privacy, retention, version, and evidence fields;
- datasets have authority, schema, hash, drift handling, and rollback;
- QA cases name parameter sets or hashes, metrics, tolerances, and evidence.

Acceptance means the declared gate contract has evidence. It does not mean file presence, a passing structural validator, or a target curve has been observed.

## 10. Change and maintenance

Treat the catalog as a stable capability vocabulary. A change to an ID or proposed path is a migration, not a cosmetic rename; record impact and update all project-local references.

When a family boundary changes, re-check affected requirements, feature records, parameter families, curves, simulations, telemetry, datasets, and QA. Do not silently move rows between authorities.

Review conditional lanes at each scope, platform, commercial, and release decision. Keep deferred and excluded decisions visible so a later contributor can understand why a specification was not materialized.

When a lane is retired, preserve its decision and evidence history, redirect consumers to the replacement authority, and keep the old identifier reserved or explicitly deprecated according to the project's identifier policy.

The decomposition is healthy when it reduces ambiguity, makes change impact visible, and lets reviewers accept or block a bounded decision without reading unrelated domains.
