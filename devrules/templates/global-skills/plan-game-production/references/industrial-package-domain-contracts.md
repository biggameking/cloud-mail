---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Industrial package domain contracts

## Contents

1. Product PRD
2. Discipline specifications
3. Structured authoring data
4. Cross-discipline integrity

## 1. Product PRD

The industrial profile deepens the existing project brief; it does not create a competing master PRD. Cover:

- identity, document status, version, owner, reviewers, audience, change policy, and linked authorities;
- product thesis, target players, player promise, experience pillars, anti-pillars, non-goals, and failure signals;
- minute-to-minute actions and short/medium/long loops with observable state changes and decision pressure;
- system/resource/decision map, game states, success/failure/recovery, onboarding, session shape, and retention only when applicable;
- platform, input, accessibility, performance, save, privacy, localization, distribution, business, and operations constraints only when applicable;
- scope by milestone/release with included, excluded, deferred, and dependency status;
- ranked risks, smallest experiments, success/stop/deletion conditions, evidence plan, and stage-gate mapping;
- normative requirement IDs and links to discipline authorities, data registers, execution packages, tests, and evidence.

Keep market claims source-backed. Keep forecasts, positioning, and comparable-game analysis labelled as inference. Never invent budgets, dates, conversion rates, sales, retention, or headcount.

## 2. Discipline specifications

Use the same deep specification skeleton for each applicable discipline, then add its domain contract.

### Shared skeleton

- purpose, applicability, owner, status, version, dependencies, inputs, outputs, and authority boundaries;
- player outcomes and requirement references;
- normative rules, state model, data/interface contracts, edge cases, failure/recovery, and non-goals;
- production workflow, tool/export/import boundaries, performance or capacity budgets where accepted;
- acceptance, tests, telemetry/simulation where applicable, evidence paths, risks, and unresolved decisions;
- change impact and traceability.

### Product and system design

Define verbs, actors, resources, state transitions, decision cadence, feedback, failure, recovery, difficulty, meta-loop, content grammar, and interactions among systems. Write rules so two implementers would reach the same result.

### Combat or interaction

When applicable, define actors, targeting, range, timing, initiative, resolution order, damage/effect formulas, control, resource costs, interruption, status effects, AI boundaries, encounter composition, feedback, accessibility, exploits, and deterministic test cases.

### Balance, economy, progression, and authored data

Define the source-of-truth schema, units, formulas, constraints, currencies/resources, sources/sinks, rewards, costs, unlocks, pacing, difficulty, randomness, seeds, telemetry, simulation hypotheses, sensitivity tests, guardrails, and tuning workflow. Separate seed values from accepted values.

### Level, encounter, map, and content

Define spatial/content grammar, metrics, traversal, teaching beats, encounter templates, objectives, pacing, variation, content budgets, difficulty composition, accessibility, authoring tools, validation, and production acceptance. Never assume a level count.

### UI/UX, input, feedback, and accessibility

Define information architecture, flow/state diagrams, input map, focus/back behavior, responsive rules, empty/loading/error/blocked/recovery states, HUD priority, feedback timing, localization expansion, assistive options, remapping, contrast, text/audio alternatives, and usability tests.

### Art, animation, and VFX

Define style pillars, readability, camera/perspective, scale, palette/material/light, taxonomy, source and runtime formats, naming, dimensions/budgets, variants, boards/batches, cut/atlas rules, animation state contracts, VFX timing, provenance/license, import, in-context review, and replacement/rollback.

### Audio

Define event taxonomy, feedback purpose, priority, music/system states, transitions, concurrency, ducking, loudness, spatialization, variation, accessibility, localization/voice when applicable, source/runtime formats, provenance, integration, and in-context acceptance.

### Narrative and localization

When applicable, define narrative function, structure, state/branch model, character/world constraints, text/data schema, tooling, word/VO budgets when accepted, localization keys, variable/plural handling, cultural review, spoilers, accessibility, performance impact, and test coverage.

### Technical architecture

Define accepted engine/platform choices, module boundaries, data flow, runtime state, save/version/migration, determinism, networking only when applicable, content loading, performance/memory budgets, tooling, automation, build/configuration, logging, crash/analytics, security/privacy, backup, and rollback.

### QA, playtest, and evidence

Define risk taxonomy, test levels, severity/priority, environments, seeds, fixtures, reproducibility, regression suites, automation boundaries, playtest hypotheses, participant/privacy constraints, evidence identity, defect lifecycle, triage, and gate-blocking rules.

### Release, market, business, and live operations

Activate only accepted lanes. Define packaging, platforms/stores, certifications, accessibility/localization/legal/privacy checks, pricing/monetization only when applicable, marketing claims and sources, release runbook, support, monitoring, incident/rollback, update cadence, live content, and sunset policy. A non-commercial or offline project may mark these lanes `Not applicable` with rationale.

## 3. Structured authoring data

The industrial scaffold provides these authoring registers:

| Register | Minimum purpose |
| --- | --- |
| `product-goals.csv` | Stable pillars/outcomes with player-observable meaning, acceptance, tests, evidence, and source authority |
| `requirements.csv` | Stable normative requirements linked to product goals, data, UI, telemetry, tests, work, and evidence |
| `parameters.csv` | Values/formulas with units, bounds, source, rationale, sensitivity, and validation method |
| `content-register.csv` | Planned content and production state without invented quantities |
| `qa-cases.csv` | Risk-based tests with preconditions, steps, expected results, seed, automation, and evidence |
| `telemetry-events.csv` | Events, triggers, properties, privacy class, sampling, and validation when telemetry applies |
| `simulation-scenarios.csv` | Hypotheses, inputs, seed, iterations, guardrails, script/output, evidence state, and limitations |
| `dataset-registry.csv` | Authority, CSV/JSON/schema exports, generator, validation, and owner |
| `source-register.csv` | Research/data sources, locator, scope, fact-versus-inference, limitations, and access date |
| `gate-decisions.csv` | Stage decision IDs, decision record, evidence, owner, and date used by closed trace chains |
| `deliverable-register.csv` | Requested formats, sources, outputs, gate, status, generator, validation, hash, and evidence |

Rows may be empty at the structure gate. Content and delivery gates require meaningful rows for the scope declared by the profile.

## 4. Cross-discipline integrity

Before content acceptance, verify:

- every normative requirement has one source authority, an owner, acceptance, test references, and work-package references;
- every parameter and content ID is referenced or deliberately unused with rationale;
- UI, assets, audio, narrative, level/content, and technical data agree on states, identifiers, timing, dimensions, and failure behavior;
- simulations are reproducible from repository-local inputs/scripts and state what they cannot prove;
- QA cases trace to requirements and risk; evidence traces to the exact test/build/configuration/seed where relevant;
- every traceability row ends in a gate decision or an explicit `Planned`, `Blocked`, or `Excluded` state;
- generated exports and deliverables are reproducible from declared sources and never become a hidden editable authority.
