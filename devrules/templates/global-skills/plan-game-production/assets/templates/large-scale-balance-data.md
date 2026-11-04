---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Large-scale balance and numerical data

Project: `{{PROJECT_NAME}}`<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: `{{GENERATED_DATE}}`<br>
Data status: `{{DATA_STATUS}}`<br>
Numeric version: `{{NUMERIC_VERSION}}`

## Purpose and authority

This document describes the project-local numerical governance layer. It is a template for authored balance data, formulas, experiments, and evidence; it contains no accepted project values. The editable authority is `{{NUMERIC_AUTHORITY_PATH}}`. Generated exports are listed at `{{GENERATED_EXPORT_ROOT}}` and must not become a second source of truth.

The balance layer is horizontal. It routes parameter decisions across systems, combat, progression, content pacing, difficulty, operations, commercial conditions, and player-experience curves. A lane may own a formula or consume one, but every cross-lane effect is recorded in the impact matrix.

## Scope decision

- Applicable domains: `{{APPLICABLE_DOMAINS}}`
- Deferred domains: `{{DEFERRED_DOMAINS}}`
- Not applicable domains and rationale: `{{NOT_APPLICABLE_DOMAINS}}`
- Current gate: `{{CURRENT_GATE}}`
- Accepting reviewer: `{{ACCEPTING_REVIEWER}}`

## Source-of-truth contract

| Artifact | Editable source | Generated consumer | Schema/formula version | Hash | Owner | Validation | Rollback |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Parameters | `{{PARAMETERS_SOURCE}}` | `{{PARAMETERS_EXPORT}}` | `{{PARAMETERS_SCHEMA_VERSION}}` | `{{PARAMETERS_HASH}}` | `{{PARAMETERS_OWNER}}` | `{{PARAMETERS_VALIDATION}}` | `{{PARAMETERS_ROLLBACK}}` |
| Parameter families | `{{FAMILIES_SOURCE}}` | `{{FAMILIES_EXPORT}}` | `{{FAMILIES_SCHEMA_VERSION}}` | `{{FAMILIES_HASH}}` | `{{FAMILIES_OWNER}}` | `{{FAMILIES_VALIDATION}}` | `{{FAMILIES_ROLLBACK}}` |
| Impact matrix | `{{IMPACT_SOURCE}}` | `{{IMPACT_EXPORT}}` | `{{IMPACT_SCHEMA_VERSION}}` | `{{IMPACT_HASH}}` | `{{IMPACT_OWNER}}` | `{{IMPACT_VALIDATION}}` | `{{IMPACT_ROLLBACK}}` |
| Curves | `{{CURVES_SOURCE}}` | `{{CURVES_EXPORT}}` | `{{CURVES_SCHEMA_VERSION}}` | `{{CURVES_HASH}}` | `{{CURVES_OWNER}}` | `{{CURVES_VALIDATION}}` | `{{CURVES_ROLLBACK}}` |
| Economy flows | `{{ECONOMY_SOURCE}}` | `{{ECONOMY_EXPORT}}` | `{{ECONOMY_SCHEMA_VERSION}}` | `{{ECONOMY_HASH}}` | `{{ECONOMY_OWNER}}` | `{{ECONOMY_VALIDATION}}` | `{{ECONOMY_ROLLBACK}}` |
| Reward drops | `{{REWARDS_SOURCE}}` | `{{REWARDS_EXPORT}}` | `{{REWARDS_SCHEMA_VERSION}}` | `{{REWARDS_HASH}}` | `{{REWARDS_OWNER}}` | `{{REWARDS_VALIDATION}}` | `{{REWARDS_ROLLBACK}}` |

## Parameter contract

Every parameter row must carry:

- stable `ParameterID` and `ParameterFamilyID`;
- `ValueType`, `Value`, and `Unit`;
- `FormulaID` and a formula authority when derived;
- `Precision`, `Rounding`, and `Clamp` behavior;
- `DependsOn` references and parameter-impact edges;
- `Guardrail`, `Baseline`, and `Rollback` values or procedures;
- `EffectiveVersion` and `Evidence` references;
- source authority, rationale, owner, status, and validation method.

Minimum and maximum bounds are constraints, not proof that a value is safe. Defaults and baselines are provisional until evidence supports acceptance. Values derived from a formula must never be hand-edited in generated exports.

## Parameter family contract

Group parameters by one accountable domain and one coherent change cadence. Each family records units, formula authority, upstream and downstream families, affected disciplines and systems, telemetry, simulations, guardrails, rollback, version, and evidence.

| Family | Owner | Formula authority | Upstream | Downstream | Affected lanes/systems | Guardrails | Rollback | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `{{PARAMETER_FAMILY_ID}}` | `{{FAMILY_OWNER}}` | `{{FORMULA_AUTHORITY}}` | `{{UPSTREAM_FAMILIES}}` | `{{DOWNSTREAM_FAMILIES}}` | `{{AFFECTED_LANES_SYSTEMS}}` | `{{FAMILY_GUARDRAILS}}` | `{{FAMILY_ROLLBACK}}` | `{{FAMILY_EVIDENCE}}` |

## Parameter impact graph

Record both parameter-to-parameter and parameter-to-discipline/system effects. Every edge has a relation, direction, condition, expected player effect, sensitivity, risk level, compensating family, guardrail, simulation, telemetry, and regression test where applicable.

`{{FROM_PARAMETER}}` → `{{TO_PARAMETER}}` → `{{AFFECTED_DISCIPLINE_OR_SYSTEM}}`

Impact authority: `{{IMPACT_AUTHORITY}}`<br>
Graph schema version: `{{IMPACT_SCHEMA_VERSION}}`<br>
Graph hash: `{{IMPACT_SCHEMA_HASH}}`

## Experience curves

Experience curves express targets and observations separately. Each curve records `CurveType`, `PlayerSegment`, `Window`, `Denominator`, `HorizontalAxis`, `VerticalMetric`, `TargetShape`, `TargetRange`, `ObservedValue`, `ObservedEvidenceRefs`, `MilestoneRefs`, `ParameterFamilyRefs`, `ContentRefs`, `TelemetryMetricRefs`, `SimulationRefs`, `SuccessGuardrails`, and `FailureSignals`.

- Target owner: `{{CURVE_OWNER}}`
- Target versus observed policy: `{{TARGET_OBSERVED_POLICY}}`
- Observation source and denominator: `{{OBSERVATION_SOURCE}}`
- Version: `{{CURVE_VERSION}}`
- Failure escalation: `{{CURVE_FAILURE_ESCALATION}}`

Never label a target, seed, or simulation output as an observed player result without evidence.

## Economy flows

When an economy applies, register every resource source, sink, conversion, cap, trigger, frequency, amount formula, affected curve, telemetry, simulation, version, status, owner, and evidence. If no economy applies, record that decision in the scope section.

Sources: `{{ECONOMY_SOURCES}}`<br>
Sinks: `{{ECONOMY_SINKS}}`<br>
Conversions: `{{ECONOMY_CONVERSIONS}}`<br>
Caps and prerequisites: `{{ECONOMY_CAPS}}`<br>
Flow audit: `{{ECONOMY_AUDIT_EVIDENCE}}`

## Reward and drop rules

Reward tables must define context, eligibility, pools, weight and quantity formulas, expected value, variance, pity or guarantee behavior, seed policy, progression references, commercial references where relevant, telemetry, simulations, version, owner, status, and evidence.

- Expected-value method: `{{EV_METHOD}}`
- Variance method: `{{VARIANCE_METHOD}}`
- Pity/guarantee policy: `{{PITY_POLICY}}`
- Seed policy: `{{SEED_POLICY}}`
- Drop audit evidence: `{{DROP_AUDIT_EVIDENCE}}`

## Commercial conditions

Commercial rows are conditional. If applicable, record offer eligibility, price parameters, currency, entitlement or grant flow, region/platform/consent, exclusions and fairness rules, experiment references, telemetry, compliance evidence, version, status, owner, and notes. If not applicable, retain the decision and rationale without inventing offers or prices.

Applicability: `{{MONETIZATION_APPLICABILITY}}`<br>
Fairness authority: `{{FAIRNESS_AUTHORITY}}`<br>
Compliance evidence: `{{COMPLIANCE_EVIDENCE}}`

## Simulation and tuning

Every experiment names a hypothesis, baseline version, parameter-set hash, formula/schema version, seed, independent family, controlled families, scenarios, segments, metrics, guardrails, regression tolerance, stop conditions, rollback trigger, rollback values, scripts, inputs, outputs, telemetry, tests, owner, status, evidence, and limitations.

Baseline version: `{{BASELINE_VERSION}}`<br>
Parameter-set hash: `{{PARAMETER_SET_HASH}}`<br>
Formula/schema hash: `{{FORMULA_SCHEMA_HASH}}`<br>
Seed policy: `{{EXPERIMENT_SEED_POLICY}}`<br>
Tolerance: `{{EXPERIMENT_TOLERANCE}}`<br>
Rollback target: `{{EXPERIMENT_ROLLBACK_TARGET}}`

Change one independent parameter family at a time when practical. If more than one family changes, record the reason and identify confounding risk.

## Telemetry and privacy

Telemetry events carry schema/version/hash, metric references, experiment references, privacy class, consent requirement, sampling, retention policy, owner, status, validation, and audit evidence. Event properties must avoid collecting data outside the declared purpose and privacy boundary.

Schema version: `{{TELEMETRY_SCHEMA_VERSION}}`<br>
Metric authority: `{{METRIC_AUTHORITY}}`<br>
Experiment authority: `{{EXPERIMENT_AUTHORITY}}`<br>
Privacy review: `{{PRIVACY_REVIEW}}`<br>
Retention policy: `{{RETENTION_POLICY}}`<br>
Telemetry audit evidence: `{{TELEMETRY_AUDIT_EVIDENCE}}`

## Datasets, drift, and rollback

Each dataset has an authority path, schema path and hash, CSV/JSON exports when used, generator, validation command, dataset hash, drift metric and threshold, drift report, rollback target and procedure, owner, status, notes, and audit evidence.

Dataset authority: `{{DATASET_AUTHORITY}}`<br>
Dataset hash: `{{DATASET_HASH}}`<br>
Schema hash: `{{DATASET_SCHEMA_HASH}}`<br>
Drift metric/threshold: `{{DRIFT_METRIC_THRESHOLD}}`<br>
Rollback target/procedure: `{{DATASET_ROLLBACK}}`<br>
Dataset audit evidence: `{{DATASET_AUDIT_EVIDENCE}}`

## QA and acceptance

QA cases identify requirements, priority, test type, preconditions, steps, expected result, automation, platform, seed, parameter-set reference and hash, metric references, tolerance, rollback check, evidence, status, owner, and audit notes.

- Structure gate: `{{STRUCTURE_GATE}}`
- Numerical behavior gate: `{{NUMERICAL_GATE}}`
- Player-experience gate: `{{EXPERIENCE_GATE}}`
- Economy/commercial gate, if applicable: `{{ECONOMY_COMMERCIAL_GATE}}`
- Drift and rollback gate: `{{DRIFT_ROLLBACK_GATE}}`
- QA acceptance owner: `{{QA_ACCEPTANCE_OWNER}}`
- Evidence bundle: `{{QA_EVIDENCE_BUNDLE}}`

## Versioning and change control

| Version | Effective stage | Parent | Parameter hash | Dataset refs | Simulation refs | Telemetry refs | Drift report | Migration | Rollback target | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `{{VERSION_ID}}` | `{{EFFECTIVE_STAGE}}` | `{{PARENT_VERSION}}` | `{{VERSION_PARAMETER_HASH}}` | `{{VERSION_DATASETS}}` | `{{VERSION_SIMULATIONS}}` | `{{VERSION_TELEMETRY}}` | `{{VERSION_DRIFT_REPORT}}` | `{{VERSION_MIGRATION}}` | `{{VERSION_ROLLBACK}}` | `{{VERSION_DECISION}}` |

## Open decisions and evidence

| Decision ID | Scope | Question | Owner | Required evidence | Gate | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `{{DECISION_ID}}` | `{{DECISION_SCOPE}}` | `{{DECISION_QUESTION}}` | `{{DECISION_OWNER}}` | `{{DECISION_EVIDENCE}}` | `{{DECISION_GATE}}` | `{{DECISION_STATUS}}` |
